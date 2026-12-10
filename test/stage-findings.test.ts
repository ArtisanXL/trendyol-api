import { afterEach, describe, expect, it } from "vitest";
import { TrendyolApiError, TrendyolClient, TrendyolTimeoutError } from "../src/index.ts";
import {
  stageBrandInvalidStorefront,
  stageCargoProviderTex,
  stageClaimNotClaimable,
  stageClaimQuantityExceeded,
  stageClaimReasonNotFound,
  stageClaimRequestFailed,
  stageClaimShipmentCompanyInvalid,
  stageContentUpdateFailed,
  stageCreatedClaim,
  stageDigitalBusinessUnit,
  stageInvoiceLinkExists,
  stageInvoiceLinkUsed,
  stageLabelPackageStatusNotValid,
  stageLaborCostNotEligible,
  stageManualDeliverStatus,
  stageManualDeliverTooEarly,
  stageSplitLineIdEmpty,
  stageSplitNotAvailable,
  stageSplitRecurringLineIds,
  stageSplitSamePackage,
  stageSplitUnknownLine,
  stageUnlockStuck,
  stageUpdateAuditFail,
  stageUpdateAuditsNoStatus,
} from "../src/testing/captures/stage-errors.ts";
import {
  createFakeTrendyol,
  type FakeTrendyol,
  jsonResponse,
  type Reply,
  stageError,
  status,
} from "../src/testing.ts";
import { PNG_BYTES } from "./fixtures/orders.writes.ts";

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
const INVOICE_LINK = "POST /sellers/{sellerId}/seller-invoice-links";
const CREATE_LABEL = "POST /sellers/{sellerId}/common-label/{cargoTrackingNumber}";
const CLAIM_ISSUE = "POST /order/sellers/{sellerId}/claims/{claimId}/issue";
const APPROVE = "PUT /order/sellers/{sellerId}/claims/{claimId}/items/approve";
const CREATE_CLAIM = "POST /order/sellers/{sellerId}/claims/create";
const BRANDS = "POST /product/sellers/{sellerId}/brands";
const UPDATE_AUDITS = "GET /product/sellers/{sellerId}/products/{contentId}/update-audits";
const CONTENT = "POST /product/sellers/{sellerId}/products/content-bulk-update";
const BATCH_RESULT = "GET /product/sellers/{sellerId}/products/batch-requests/{batchRequestId}";

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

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

const PRODUCTS = "https://apigw.trendyol.com/integration/product/sellers/12345";
const SELLER_INVOICES = "https://apigw.trendyol.com/integration/sellers/12345";
const CLAIMS_CREATE = "https://apigw.trendyol.com/integration/order/sellers/12345/claims/create";
const LINK = "https://example.com/invoice.pdf";
const claimInput = {
  orderNumber: "ORD-1",
  claimItems: [{ barcode: "A-1", quantity: 1, reasonId: 401 }],
};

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
const CLAIMS = `${ORDERS}/claims`;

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
    "invoice link: package already has a link",
    (c) => c.invoices.sendInvoiceLink({ shipmentPackageId: 7, invoiceLink: LINK }),
    409,
    stageInvoiceLinkExists,
    "POST",
    `${SELLER_INVOICES}/seller-invoice-links`,
    INVOICE_LINK,
  ],
  [
    "invoice link: link already used",
    (c) => c.invoices.sendInvoiceLink({ shipmentPackageId: 7, invoiceLink: LINK }),
    400,
    stageInvoiceLinkUsed,
    "POST",
    `${SELLER_INVOICES}/seller-invoice-links`,
    INVOICE_LINK,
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
  [
    "claim issue: reason 1651 is always refused",
    (c) =>
      c.claims.createClaimIssue("c", {
        claimIssueReasonId: 1651,
        claimItemIds: ["i"],
        description: "d",
      }),
    400,
    stageClaimRequestFailed,
    "POST",
    `${CLAIMS}/c/issue`,
    CLAIM_ISSUE,
  ],
  [
    "claim issue: unknown reason is a 404",
    (c) =>
      c.claims.createClaimIssue("c", {
        claimIssueReasonId: 9999,
        claimItemIds: ["i"],
        description: "d",
      }),
    404,
    stageClaimRequestFailed,
    "POST",
    `${CLAIMS}/c/issue`,
    CLAIM_ISSUE,
  ],
  [
    "approve: 1001 entries are not capped locally",
    (c) =>
      c.claims.approveClaimLineItems(
        "c",
        Array.from({ length: 1001 }, () => "i"),
      ),
    500,
    stageClaimRequestFailed,
    "PUT",
    `${CLAIMS}/c/items/approve`,
    APPROVE,
  ],
  [
    "brand: storefront code AZ",
    (c) => c.products.createBrand({ name: "X", images: [PNG_BYTES] }, { storefrontCode: "AZ" }),
    400,
    stageBrandInvalidStorefront,
    "POST",
    `${PRODUCTS}/brands`,
    BRANDS,
  ],
  [
    "update audits without a status",
    (c) => c.products.getUpdateAudits(5001),
    500,
    stageUpdateAuditsNoStatus,
    "GET",
    `${PRODUCTS}/products/5001/update-audits`,
    UPDATE_AUDITS,
  ],
];

const createClaimRefusals: [status: number, body: unknown][] = [
  [400, stageClaimShipmentCompanyInvalid],
  [404, stageClaimReasonNotFound],
  [400, stageClaimNotClaimable],
  [400, stageClaimQuantityExceeded],
];

describe("stage answers of 2026-12-07 replayed through the methods", () => {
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

  it("getUpdateAudits sends no status filter unless asked", async () => {
    const { client, requests } = answering(
      UPDATE_AUDITS,
      stageError(stageUpdateAuditsNoStatus, { status: 500 }),
    );
    await client.products.getUpdateAudits(5001).catch(() => undefined);
    expect(requests[0]?.url.searchParams.has("status")).toBe(false);
  });

  it("createClaim maps every refusal to a typed error with the status and body", async () => {
    for (const [status, body] of createClaimRefusals) {
      const { client, requests } = answering(CREATE_CLAIM, stageError(body, { status }));
      const error = await client.claims.createClaim(claimInput).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TrendyolApiError);
      expect((error as TrendyolApiError).status).toBe(status);
      expect((error as TrendyolApiError).body).toEqual(body);
      expect(requests[0]?.method).toBe("POST");
      expect(requests[0]?.url.href).toBe(CLAIMS_CREATE);
    }
  });

  it("sends a duplicate line id across groups and a 1001-entry approve list unchanged", async () => {
    const { client, requests } = answering([MULTI_SPLIT, APPROVE], status(200));
    await client.orders.splitPackageByLines(7, [[1], [1, 2]]);
    await client.claims.approveClaimLineItems(
      "c",
      Array.from({ length: 1001 }, () => "i"),
    );
    expect((requests[0]?.body as { splitGroups: unknown[] } | undefined)?.splitGroups).toHaveLength(
      2,
    );
    expect(
      (requests[1]?.body as { claimLineItemIdList: unknown[] } | undefined)?.claimLineItemIdList,
    ).toHaveLength(1001);
  });

  it("sends reason 1651 without files and a title-only content update, as the docs allow", async () => {
    const { client, requests } = answering(
      [CLAIM_ISSUE, CONTENT],
      jsonResponse({ batchRequestId: "b" }),
    );
    await client.claims.createClaimIssue("c", {
      claimIssueReasonId: 1651,
      claimItemIds: ["i"],
      description: "d",
    });
    await client.products.updateContentBulk([{ contentId: 5001, title: "New title" }]);
    expect(requests).toHaveLength(2);
  });

  it("createClaim resolves on 201 with a numeric tracking number", async () => {
    const { client } = answering(CREATE_CLAIM, jsonResponse(stageCreatedClaim, { status: 201 }));
    await expect(client.claims.createClaim(claimInput)).resolves.toEqual({
      ...stageCreatedClaim,
      cargoTrackingNumber: "7330000000",
    });
  });

  it("approveClaimLineItems keeps params strict although stage accepts any value", async () => {
    const { client, requests } = answering(APPROVE, status(200));
    await expect(
      client.claims.approveClaimLineItems("c", ["i"], { a: 1 } as never),
    ).rejects.toThrow();
    expect(requests).toEqual([]);
  });

  it("getUpdateAudits parses the FAIL audit of a not-for-sale product", async () => {
    const { client, requests } = answering(UPDATE_AUDITS, jsonResponse(stageUpdateAuditFail));
    const page = await client.products.getUpdateAudits(5001, { status: "FAIL" });
    expect(requests[0]?.url.href).toContain("status=FAIL");
    expect(page.content[0]?.updates[0]?.rejectReasons[0]).toMatchObject({
      type: "LISTING_NOT_SALEABLE",
      reason: "Product Not Found",
    });
  });

  it("reads a title-only content update failure and a stuck unlock batch from the batch result", async () => {
    const { fake, client } = make();
    fake.route(BATCH_RESULT, [
      jsonResponse(stageContentUpdateFailed),
      jsonResponse(stageUnlockStuck),
    ]);
    const failed = await client.products.getBatchRequestResult("b");
    expect(failed.items[0]?.failureReasons[0]).toContain("Açıklama veya HTML açıklama");
    const stuck = await client.products.getBatchRequestResult("b");
    expect(stuck).toMatchObject({ status: "IN_PROGRESS", items: [] });
  });

  it("waitForBatch times out on a batch that stays IN_PROGRESS", async () => {
    const { client } = answering(BATCH_RESULT, jsonResponse(stageUnlockStuck));
    await expect(
      client.products.waitForBatch("b", { intervalMs: 10, timeoutMs: 50 }),
    ).rejects.toBeInstanceOf(TrendyolTimeoutError);
  });
});
