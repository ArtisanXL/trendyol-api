import { afterEach, describe, expect, it } from "vitest";
import { DAY_MS, TrendyolApiError, TrendyolClient } from "../src/index.ts";
import { cargoInvoiceItemPages } from "../src/testing/captures/cargo-invoices.ts";
import { claimWindows } from "../src/testing/captures/claims.ts";
import { financeWindows } from "../src/testing/captures/finance.ts";
import { orderStreamWindows } from "../src/testing/captures/orders-stream.ts";
import {
  stageCargoProviderTex,
  stageDigitalBusinessUnit,
  stageLabelPackageStatusNotValid,
  stageLaborCostNotEligible,
  stageManualDeliverStatus,
  stageManualDeliverTooEarly,
  stageSplitLineIdEmpty,
  stageSplitNotAvailable,
  stageSplitRecurringLineIds,
  stageSplitSamePackage,
  stageSplitUnknownLine,
} from "../src/testing/captures/stage-errors.ts";
import { createFakeTrendyol, type FakeTrendyol, type Reply, stageError } from "../src/testing.ts";

// Sanitized captures of real responses (scripts/capture-fixtures.mjs), served by the fake Trendyol. They
// prove the schemas accept what Trendyol really sends, including nulls, undocumented fields and unlisted
// statuses.

/** A fake whose clock starts at `start` (a day after the captured window, inside the lookback limits). */
function connect(start?: number) {
  const fake = createFakeTrendyol(start === undefined ? {} : { clock: { start } });
  const client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
  return { fake, client };
}

const rows = (pages: { content?: unknown[] | null | undefined }[]) =>
  pages.reduce((n, p) => n + (p.content?.length ?? 0), 0);

describe("captured order stream", () => {
  const windows = orderStreamWindows;

  it("parses every captured page and keeps every package", async () => {
    let packages = 0;
    for (const { params, pages } of windows) {
      const { fake, client } = connect(Number(params.lastModifiedEndDate) + DAY_MS);
      const query = {
        lastModifiedStartDate: Number(params.lastModifiedStartDate),
        lastModifiedEndDate: Number(params.lastModifiedEndDate),
      };
      let count = 0;
      for await (const { page } of client.orders.iteratePackagesStream(query)) {
        count += page.content.length;
        for (const pkg of page.content) {
          expect(pkg.lines.length).toBeGreaterThan(0);
          expect(pkg.status).toEqual(expect.any(String));
        }
      }
      expect(count).toBe(rows(pages));
      packages += count;
      fake.assertDone();
    }
    expect(packages).toBeGreaterThan(0);
  });
});

describe("captured claims", () => {
  it("parses every captured page, including empty ones with null content", async () => {
    const windows = claimWindows;
    let claims = 0;
    for (const { params } of windows) {
      const { fake, client } = connect(Number(params.endDate) + DAY_MS);
      for await (const { page } of client.claims.iterateClaims({
        startDate: Number(params.startDate),
        endDate: Number(params.endDate),
      })) {
        claims += page.content.length;
      }
      fake.assertDone();
    }
    expect(claims).toBe(windows.reduce((n, w) => n + rows(w.pages), 0));
  });
});

describe("captured finance", () => {
  const byType = financeWindows;

  it.each(Object.keys(byType))("parses every captured %s page", async (type) => {
    const settlement = type === "Sale" || type === "Return";
    let total = 0;
    for (const { params } of byType[type] ?? []) {
      const { fake, client } = connect(Number(params.endDate) + DAY_MS);
      const query = {
        transactionType: type,
        startDate: Number(params.startDate),
        endDate: Number(params.endDate),
        size: Number(params.size),
      };
      const iterate = settlement
        ? client.finance.iterateSettlements(query as never, { size: query.size })
        : client.finance.iterateOtherFinancials(query as never, { size: query.size });
      for await (const { page } of iterate) total += page.content.length;
      fake.assertDone();
    }
    expect(total).toBe((byType[type] ?? []).reduce((n, w) => n + rows(w.pages), 0));
  });
});

describe("captured cargo invoices", () => {
  it("parses every captured invoice", async () => {
    const { fake, client } = connect();
    for (const { parentId, pages } of cargoInvoiceItemPages) {
      let count = 0;
      for await (const { page } of client.finance.iterateCargoInvoiceItems(String(parentId))) {
        count += page.content.length;
      }
      expect(count).toBe(rows(pages));
    }
    fake.assertDone();
  });
});

// Stage answers of 2026-12-07 (issues #37, #38, #39), replayed through the real methods. The library does
// not enforce any of these server rules (ADR-0003): the calls in the table and the createClaim loop reach the
// wire, and the typed error carries the status and the parsed body. The strict-`params` test is the one
// case that is refused locally, before any request.

const PACKAGE = "/order/sellers/{sellerId}/shipment-packages/{packageId}";
const SPLIT = `POST ${PACKAGE}/split`;
const MULTI_SPLIT = `POST ${PACKAGE}/multi-split`;
const QUANTITY_SPLIT = `POST ${PACKAGE}/quantity-split`;
const LABOR_COSTS = `PUT ${PACKAGE}/labor-costs`;
const ALTERNATIVE_DELIVERY = `PUT ${PACKAGE}/alternative-delivery`;
const MANUAL_DELIVER = `PUT ${PACKAGE}/manual-deliver`;
const MANUAL_DELIVER_TRACKING =
  "PUT /order/sellers/{sellerId}/manual-deliver/{cargoTrackingNumber}";
const CARGO_PROVIDER = `PUT ${PACKAGE}/cargo-providers`;
const CREATE_LABEL = "POST /sellers/{sellerId}/common-label/{cargoTrackingNumber}";

const fakes: FakeTrendyol[] = [];

function make() {
  const fake = createFakeTrendyol({ sellerId: 12345 });
  fakes.push(fake);
  const client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
  return { fake, client, requests: fake.requests };
}

/** A fake whose `routes` always answer `reply`. */
function answering(routes: string | readonly string[], reply: Reply) {
  const made = make();
  for (const route of typeof routes === "string" ? [routes] : routes) {
    made.fake.route(route, () => reply);
  }
  return made;
}

const SELLER_INVOICES = "https://apigw.trendyol.com/integration/sellers/12345";

type Case = [
  name: string,
  call: (c: TrendyolClient) => Promise<unknown>,
  status: number,
  body: unknown,
  method: string,
  url: string,
  route: string,
];

const ORDERS = "https://apigw.trendyol.com/integration/order/sellers/12345";
const PKG = `${ORDERS}/shipment-packages/7`;

const refusals: Case[] = [
  [
    "split: one group holds every line",
    (c) => c.orders.splitPackageByLines(7, [[1, 2]]),
    400,
    stageSplitSamePackage,
    "POST",
    `${PKG}/split`,
    SPLIT,
  ],
  [
    "split: line id repeated across groups",
    (c) => c.orders.splitPackageByLines(7, [[1], [1, 2]]),
    400,
    stageSplitRecurringLineIds,
    "POST",
    `${PKG}/multi-split`,
    MULTI_SPLIT,
  ],
  [
    "split: package not splittable",
    (c) => c.orders.splitPackageByLines(7, [[1], [2]]),
    400,
    stageSplitNotAvailable,
    "POST",
    `${PKG}/multi-split`,
    MULTI_SPLIT,
  ],
  [
    "split: unknown line id on multi-split",
    (c) => c.orders.splitPackageByLines(7, [[9], [8]]),
    404,
    stageSplitUnknownLine,
    "POST",
    `${PKG}/multi-split`,
    MULTI_SPLIT,
  ],
  [
    "quantity split: quantity above the line",
    (c) =>
      c.orders.splitPackageByQuantity(7, { lineQuantities: [{ lineId: 1, quantities: [500] }] }),
    400,
    stageSplitSamePackage,
    "POST",
    `${PKG}/quantity-split`,
    QUANTITY_SPLIT,
  ],
  [
    "quantity split: unknown line id",
    (c) => c.orders.splitPackageByQuantity(7, { lineQuantities: [{ lineId: 9, quantities: [1] }] }),
    400,
    stageSplitLineIdEmpty,
    "POST",
    `${PKG}/quantity-split`,
    QUANTITY_SPLIT,
  ],
  [
    "labor costs: category not eligible",
    (c) => c.orders.updateLaborCosts(7, [{ orderLineId: 1, laborCostPerItem: 2 }]),
    400,
    stageLaborCostNotEligible,
    "PUT",
    `${PKG}/labor-costs`,
    LABOR_COSTS,
  ],
  [
    "alternative delivery: digitalCode on a physical package",
    (c) =>
      c.orders.processAlternativeDelivery(7, {
        isPhoneNumber: true,
        trackingInfo: "5551112233",
        digitalCode: "CODE123456",
      }),
    400,
    stageDigitalBusinessUnit,
    "PUT",
    `${PKG}/alternative-delivery`,
    ALTERNATIVE_DELIVERY,
  ],
  [
    "manual deliver: shipped under six hours ago",
    (c) => c.orders.manualDeliverByPackageId(7),
    400,
    stageManualDeliverTooEarly,
    "PUT",
    `${PKG}/manual-deliver`,
    MANUAL_DELIVER,
  ],
  [
    "manual deliver by tracking number: wrong status",
    (c) => c.orders.manualDeliverByTrackingNumber("7260000000000001"),
    400,
    stageManualDeliverStatus,
    "PUT",
    `${ORDERS}/manual-deliver/7260000000000001`,
    MANUAL_DELIVER_TRACKING,
  ],
  [
    "cargo provider: TEX cannot carry the package",
    (c) => c.orders.changeCargoProvider(7, "TEXMP"),
    409,
    stageCargoProviderTex,
    "PUT",
    `${PKG}/cargo-providers`,
    CARGO_PROVIDER,
  ],
  [
    "common label: package status not valid",
    (c) => c.orders.createCommonLabel("7260000000000001"),
    400,
    stageLabelPackageStatusNotValid,
    "POST",
    `${SELLER_INVOICES}/common-label/7260000000000001`,
    CREATE_LABEL,
  ],
];

describe("stage answers of 2026-12-07 replayed through the methods", () => {
  afterEach(() => {
    for (const fake of fakes.splice(0)) fake.assertDone();
  });

  it.each(refusals)("%s", async (_name, call, status, body, method, url, route) => {
    const { client, requests } = answering(route, stageError(body, { status }));
    const error = await call(client).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect((error as TrendyolApiError).status).toBe(status);
    expect((error as TrendyolApiError).body).toEqual(body);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe(method);
    expect(requests[0]?.url.href).toBe(url);
  });
});
