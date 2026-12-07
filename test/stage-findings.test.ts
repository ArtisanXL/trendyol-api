import { describe, expect, it } from "vitest";
import { TrendyolApiError, TrendyolClient, TrendyolTimeoutError } from "../src/index.ts";
import { createRecordingFetch } from "../src/testing.ts";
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
} from "./fixtures/live/stage-findings-2026-12-07.ts";
import { PNG_BYTES } from "./fixtures/order-writes.ts";

// Stage answers of 2026-12-07 (issues #37, #38, #39), replayed through the real methods. The library does
// not enforce any of these server rules (ADR-0003): each call below reaches the wire and the typed error
// carries the status and the parsed body.

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status });

function make(respond: Parameters<typeof createRecordingFetch>[0]) {
  const recorder = createRecordingFetch(respond);
  let clock = 0;
  const client = new TrendyolClient({
    sellerId: 12345,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    fetch: recorder.fetch,
    sleep: async (ms) => {
      clock += ms;
    },
    now: () => clock,
    random: () => 0,
  });
  return { client, ...recorder };
}

const LINK = "https://example.com/invoice.pdf";
const claimInput = {
  orderNumber: "ORD-1",
  claimItems: [{ barcode: "A-1", quantity: 1, reasonId: 401 }],
};

type Case = [string, (c: TrendyolClient) => Promise<unknown>, number, unknown];

const refusals: Case[] = [
  [
    "split: one group holds every line",
    (c) => c.orders.splitPackageByLines(7, [[1, 2]]),
    400,
    stageSplitSamePackage,
  ],
  [
    "split: line id repeated across groups",
    (c) => c.orders.splitPackageByLines(7, [[1], [1, 2]]),
    400,
    stageSplitRecurringLineIds,
  ],
  [
    "split: package not splittable",
    (c) => c.orders.splitPackageByLines(7, [[1], [2]]),
    400,
    stageSplitNotAvailable,
  ],
  [
    "split: unknown line id",
    (c) => c.orders.splitPackageByLines(7, [[9], [8]]),
    404,
    stageSplitUnknownLine,
  ],
  [
    "quantity split: quantity above the line",
    (c) =>
      c.orders.splitPackageByQuantity(7, { lineQuantities: [{ lineId: 1, quantities: [500] }] }),
    400,
    stageSplitSamePackage,
  ],
  [
    "quantity split: unknown line id",
    (c) => c.orders.splitPackageByQuantity(7, { lineQuantities: [{ lineId: 9, quantities: [1] }] }),
    400,
    stageSplitLineIdEmpty,
  ],
  [
    "labor costs: category not eligible",
    (c) => c.orders.updateLaborCosts(7, [{ orderLineId: 1, laborCostPerItem: 2 }]),
    400,
    stageLaborCostNotEligible,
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
  ],
  [
    "manual deliver: shipped under six hours ago",
    (c) => c.orders.manualDeliverByPackageId(7),
    400,
    stageManualDeliverTooEarly,
  ],
  [
    "manual deliver by tracking number: wrong status",
    (c) => c.orders.manualDeliverByTrackingNumber("7260000000000001"),
    400,
    stageManualDeliverStatus,
  ],
  [
    "cargo provider: TEX cannot carry the package",
    (c) => c.orders.changeCargoProvider(7, "TEXMP"),
    409,
    stageCargoProviderTex,
  ],
  [
    "invoice link: package already has a link",
    (c) => c.invoices.sendInvoiceLink({ shipmentPackageId: 7, invoiceLink: LINK }),
    409,
    stageInvoiceLinkExists,
  ],
  [
    "invoice link: link already used",
    (c) => c.invoices.sendInvoiceLink({ shipmentPackageId: 7, invoiceLink: LINK }),
    400,
    stageInvoiceLinkUsed,
  ],
  [
    "common label: package status not valid",
    (c) => c.orders.createCommonLabel("7260000000000001"),
    400,
    stageLabelPackageStatusNotValid,
  ],
  [
    "claim: shipmentCompanyId missing",
    (c) => c.claims.createClaim(claimInput),
    400,
    stageClaimShipmentCompanyInvalid,
  ],
  ["claim: unknown reason", (c) => c.claims.createClaim(claimInput), 404, stageClaimReasonNotFound],
  [
    "claim: line not claimable",
    (c) => c.claims.createClaim(claimInput),
    400,
    stageClaimNotClaimable,
  ],
  [
    "claim: quantity above the ordered one",
    (c) => c.claims.createClaim(claimInput),
    400,
    stageClaimQuantityExceeded,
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
  ],
  [
    "claim issue: reason 1651 without a description or file",
    (c) =>
      c.claims.createClaimIssue("c", {
        claimIssueReasonId: 1651,
        claimItemIds: ["i"],
        description: "",
      }),
    404,
    stageClaimRequestFailed,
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
  ],
  [
    "brand: storefront code AZ",
    (c) => c.products.createBrand({ name: "X", images: [PNG_BYTES] }, { storefrontCode: "AZ" }),
    400,
    stageBrandInvalidStorefront,
  ],
  [
    "update audits without a status",
    (c) => c.products.getUpdateAudits(5001),
    500,
    stageUpdateAuditsNoStatus,
  ],
];

describe("stage answers of 2026-12-07 replayed through the methods", () => {
  it.each(refusals)("%s", async (_name, call, status, body) => {
    const { client, requests } = make(() => json(body, status));
    const error = await call(client).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect((error as TrendyolApiError).status).toBe(status);
    expect((error as TrendyolApiError).body).toEqual(body);
    expect(requests).toHaveLength(1);
  });

  it("sends a duplicate line id across groups and a 1001-entry approve list unchanged", async () => {
    const { client, requests } = make(() => new Response(null, { status: 200 }));
    await client.orders.splitPackageByLines(7, [[1], [1, 2]]);
    await client.claims.approveClaimLineItems(
      "c",
      Array.from({ length: 1001 }, () => "i"),
    );
    expect(JSON.parse(requests[0]?.body as string).splitGroups).toHaveLength(2);
    expect(JSON.parse(requests[1]?.body as string).claimLineItemIdList).toHaveLength(1001);
  });

  it("sends reason 1651 without files and a title-only content update, as the docs allow", async () => {
    const { client, requests } = make(() => json({ batchRequestId: "b" }, 200));
    await client.claims.createClaimIssue("c", {
      claimIssueReasonId: 1651,
      claimItemIds: ["i"],
      description: "d",
    });
    await client.products.updateContentBulk([{ contentId: 5001, title: "New title" }]);
    expect(requests).toHaveLength(2);
  });

  it("createClaim resolves on 201 with a numeric tracking number", async () => {
    const { client } = make(() => json(stageCreatedClaim, 201));
    await expect(client.claims.createClaim(claimInput)).resolves.toEqual({
      ...stageCreatedClaim,
      cargoTrackingNumber: "7330000000",
    });
  });

  it("approveClaimLineItems keeps params strict although stage accepts any value", async () => {
    const { client, requests } = make(() => new Response(null, { status: 200 }));
    await expect(
      client.claims.approveClaimLineItems("c", ["i"], { a: 1 } as never),
    ).rejects.toThrow();
    expect(requests).toEqual([]);
  });

  it("getUpdateAudits parses the FAIL audit of a not-for-sale product", async () => {
    const { client, requests } = make(() => json(stageUpdateAuditFail, 200));
    const page = await client.products.getUpdateAudits(5001, { status: "FAIL" });
    expect(requests[0]?.url).toContain("status=FAIL");
    expect(page.content[0]?.updates[0]?.rejectReasons[0]).toMatchObject({
      type: "LISTING_NOT_SALEABLE",
      reason: "Product Not Found",
    });
  });

  it("reads a title-only content update failure and a stuck unlock batch from the batch result", async () => {
    const answers = [stageContentUpdateFailed, stageUnlockStuck];
    const { client } = make(() => json(answers.shift(), 200));
    const failed = await client.products.getBatchRequestResult("b");
    expect(failed.items[0]?.failureReasons[0]).toContain("Açıklama veya HTML açıklama");
    const stuck = await client.products.getBatchRequestResult("b");
    expect(stuck).toMatchObject({ status: "IN_PROGRESS", items: [] });
  });

  it("waitForBatch times out on a batch that stays IN_PROGRESS", async () => {
    const { client } = make(() => json(stageUnlockStuck, 200));
    await expect(
      client.products.waitForBatch("b", { intervalMs: 10, timeoutMs: 50 }),
    ).rejects.toBeInstanceOf(TrendyolTimeoutError);
  });
});
