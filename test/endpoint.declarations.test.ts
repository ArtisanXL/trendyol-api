import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CallOptions } from "../src/endpoint.ts";
import {
  ENDPOINT_PACING,
  GROUP_WINDOW_MS,
  type IterateOptions,
  ORDER_STREAM_MIN_INTERVAL_MS,
  PACING_GROUPS,
  type PacingGroup,
  type PageRequest,
  STAGE_BASE_URL,
  TrendyolClient,
  type TrendyolClientOptions,
  TrendyolMalformedResponseError,
  TrendyolRateLimitError,
  TrendyolRequestError,
  type WriteOptions,
} from "../src/index.ts";
import { StageApi } from "../src/stage.ts";
import {
  createFakeTrendyol,
  type FakeTrendyol,
  jsonResponse,
  networkError,
  rateLimited,
} from "../src/testing.ts";
import { createItem } from "./fixtures/products.create.ts";
import { createTestOrderInput, statusInput } from "./fixtures/stage.ts";

const DAY_MS = 86_400_000;
const PDF = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const LINES = [{ lineId: 11, quantity: 2 }];
const WEBHOOK = {
  url: "https://hooks.example.invalid/trendyol",
  authenticationType: "API_KEY",
  apiKey: "fake-api-key-0001",
} as const;

type Call = (client: TrendyolClient, stage: StageApi, options?: WriteOptions) => Promise<unknown>;

/**
 * Every call the client paces (or deliberately leaves on the per-endpoint default). The first entry is the
 * operation name in docs/endpoints.md; one library method can cover several documented operations.
 */
const CALLS: readonly (readonly [string, Call])[] = [
  ["createProducts", (c, _s, o) => c.products.createProducts([{ ...createItem }], o)],
  [
    "updateUnapprovedProducts",
    (c, _s, o) => c.products.updateUnapprovedProducts([{ barcode: "A" }], o),
  ],
  ["updateContentBulk", (c, _s, o) => c.products.updateContentBulk([{ contentId: 1 }], o)],
  [
    "updateVariantBulk",
    (c, _s, o) => c.products.updateVariantBulk([{ barcode: "A", stockCode: "S" }], o),
  ],
  [
    "updateDeliveryInfoBulk",
    (c, _s, o) =>
      c.products.updateDeliveryInfoBulk(
        [{ barcode: "A", deliveryOptions: { deliveryDuration: 3 } }],
        o,
      ),
  ],
  ["deleteProducts", (c, _s, o) => c.products.deleteProducts([{ barcode: "A" }], o)],
  [
    "archiveProducts",
    (c, _s, o) => c.products.archiveProducts([{ barcode: "A", archived: true }], o),
  ],
  ["unlockProducts", (c, _s, o) => c.products.unlockProducts([{ barcode: "A" }], o)],
  ["createBrand", (c, _s, o) => c.products.createBrand({ name: "X", images: [PNG] }, o)],
  ["getBuyboxInformation", (c, _s, o) => c.products.getBuyboxInformation(["A"], o)],
  [
    "updatePriceAndInventory",
    (c, _s, o) => c.products.updatePriceAndInventory([{ barcode: "A", quantity: 1 }], o),
  ],
  ["getBatchRequestResult", (c) => c.products.getBatchRequestResult("b")],
  ["getUpdateAudits", (c) => c.products.getUpdateAudits(5001)],
  [
    "updatePackageStatus",
    (c, _s, o) => c.orders.updatePackageStatus(777, { status: "Picking", lines: LINES }, o),
  ],
  [
    "cancelOrderPackageItem",
    (c, _s, o) => c.orders.cancelOrderPackageItem(777, { lines: LINES, reasonId: 500 }, o),
  ],
  ["updateBoxInfo", (c, _s, o) => c.orders.updateBoxInfo(777, { deci: 2.5, boxQuantity: 3 }, o)],
  ["changeCargoProvider", (c, _s, o) => c.orders.changeCargoProvider(777, "ARASMP", o)],
  ["updateWarehouse", (c, _s, o) => c.orders.updateWarehouse(777, 42, o)],
  [
    "updateLaborCosts",
    (c, _s, o) => c.orders.updateLaborCosts(777, [{ orderLineId: 5, laborCostPerItem: 1.25 }], o),
  ],
  ["createCommonLabel", (c, _s, o) => c.orders.createCommonLabel("7260000000000001", {}, o)],
  ["getCommonLabel", (c, _s, o) => c.orders.getCommonLabel(7260000000000001, o)],
  ["splitShipmentPackage", (c, _s, o) => c.orders.splitPackageByLines(777, [[11, 12]], o)],
  [
    "multiSplitShipmentPackage",
    (c, _s, o) => c.orders.splitPackageByLines(777, [[11], [12, 13]], o),
  ],
  [
    "splitShipmentPackageByQuantity",
    (c, _s, o) => c.orders.splitPackageByQuantity(777, { packages: [{ lines: LINES }] }, o),
  ],
  [
    "splitMultiPackagesByQuantity",
    (c, _s, o) =>
      c.orders.splitPackageByQuantity(
        777,
        { lineQuantities: [{ lineId: 11, quantities: [1, 1] }] },
        o,
      ),
  ],
  ["deliveredByService", (c, _s, o) => c.orders.deliveredByService(777, o)],
  [
    "processAlternativeDelivery",
    (c, _s, o) =>
      c.orders.processAlternativeDelivery(
        777,
        { isPhoneNumber: true, trackingInfo: "5550000000" },
        o,
      ),
  ],
  ["manualDeliverByPackageId", (c, _s, o) => c.orders.manualDeliverByPackageId(777, o)],
  ["manualDeliverByTrackingNumber", (c, _s, o) => c.orders.manualDeliverByTrackingNumber(1, o)],
  ["manualReturnByPackageId", (c, _s, o) => c.orders.manualReturnByPackageId(777, o)],
  ["manualReturnByTrackingNumber", (c, _s, o) => c.orders.manualReturnByTrackingNumber(1, o)],
  [
    "createClaim",
    (c, _s, o) =>
      c.claims.createClaim(
        { orderNumber: "ORD-1", claimItems: [{ barcode: "A-1", quantity: 1, reasonId: 401 }] },
        o,
      ),
  ],
  ["approveClaimLineItems", (c, _s, o) => c.claims.approveClaimLineItems("c-1", ["i-1"], {}, o)],
  [
    "createClaimIssue",
    (c, _s, o) =>
      c.claims.createClaimIssue(
        "c-1",
        { claimIssueReasonId: 1651, claimItemIds: ["i-1"], description: "Sample" },
        o,
      ),
  ],
  [
    "sendInvoiceLink",
    (c, _s, o) =>
      c.invoices.sendInvoiceLink(
        { shipmentPackageId: 777, invoiceLink: "https://example.com/inv/1.pdf" },
        o,
      ),
  ],
  [
    "deleteInvoiceLink",
    (c, _s, o) => c.invoices.deleteInvoiceLink({ shipmentPackageId: 777, customerId: 99 }, o),
  ],
  [
    "uploadInvoiceFile",
    (c, _s, o) => c.invoices.uploadInvoiceFile({ shipmentPackageId: 777, file: PDF }, o),
  ],
  ["getQuestions", (c, _s, o) => c.questions.getQuestions({}, { page: 0, size: 10 }, o)],
  ["getQuestionById", (c) => c.questions.getQuestionById(1002)],
  ["answerQuestion", (c, _s, o) => c.questions.answerQuestion(1, "x".repeat(10), o)],
  ["listWebhooks", (c, _s, o) => c.webhooks.list(o)],
  ["createWebhook", (c, _s, o) => c.webhooks.create(WEBHOOK, o)],
  [
    "updateWebhook",
    (c, _s, o) =>
      c.webhooks.update(
        "11111111-1111-4111-8111-111111111111",
        { ...WEBHOOK, subscribedStatuses: [] },
        o,
      ),
  ],
  ["deleteWebhook", (c, _s, o) => c.webhooks.delete("11111111-1111-4111-8111-111111111111", o)],
  ["activateWebhook", (c, _s, o) => c.webhooks.activate("11111111-1111-4111-8111-111111111111", o)],
  [
    "deactivateWebhook",
    (c, _s, o) => c.webhooks.deactivate("11111111-1111-4111-8111-111111111111", o),
  ],
  ["getBase", (c) => c.products.getBase("B-1")],
  ["getApproved", (c, _s, o) => c.products.getApproved({ page: 0, size: 10 }, o)],
  ["getUnapproved", (c, _s, o) => c.products.getUnapproved({ page: 0, size: 10 }, o)],
  [
    "getApprovedInventoryAndPrice",
    (c, _s, o) => c.products.getApprovedInventoryAndPrice({ page: 0, size: 10 }, o),
  ],
  ["getBrands", (c, _s, o) => c.catalog.getBrands({ page: 0, size: 10 }, o)],
  ["getBrandsByName", (c) => c.catalog.getBrandsByName("Nike")],
  ["getCategoryTree", (c) => c.catalog.getCategoryTree()],
  ["getCategoryAttributes", (c) => c.catalog.getCategoryAttributes(411)],
  [
    "getCategoryAttributeValues",
    (c, _s, o) => c.catalog.getCategoryAttributeValues(411, 47, { page: 0, size: 10 }, o),
  ],
  ["getCargoProviders", (c) => c.catalog.getCargoProviders()],
  [
    "getSettlements",
    (c, _s, o) =>
      c.finance.getSettlements(
        { transactionType: "Sale", paymentOrderId: 1 },
        { page: 0, size: 500 },
        o,
      ),
  ],
  [
    "getOtherFinancials",
    (c, _s, o) =>
      c.finance.getOtherFinancials(
        { transactionType: "Stoppage", paymentOrderId: 1 },
        { page: 0, size: 500 },
        o,
      ),
  ],
  ["getPaymentOrders", (c, _s, o) => c.finance.getPaymentOrders({ page: 0, size: 10 }, o)],
  [
    "getCargoInvoiceItems",
    (c, _s, o) => c.finance.getCargoInvoiceItems(55, { page: 0, size: 10 }, o),
  ],
  ["getClaims", (c, _s, o) => c.claims.getClaims({}, { page: 0, size: 10 }, o)],
  [
    "getCompensationTickets",
    (c, _s, o) => c.claims.getCompensationTickets({}, { page: 0, size: 10 }, o),
  ],
  [
    "getPackagesStream",
    (c, _s, o) =>
      c.orders.getPackagesStream(
        { lastModifiedStartDate: c.now() - DAY_MS, lastModifiedEndDate: c.now() },
        o,
      ),
  ],
  ["createTestOrder", (_c, s, o) => s.createTestOrder(createTestOrderInput() as never, o)],
  ["updateTestOrderStatus", (_c, s, o) => s.updateTestOrderStatus(1, statusInput, o)],
  ["updateTestClaimToWaitingInAction", (_c, s, o) => s.moveTestClaimToWaitingInAction(1, o)],
];

/** Operations whose docs table has no group column; the group paragraph documents them instead. */
// The webhook and stage tables in docs/endpoints.md have no Group column, so their expectations are
// hardcoded here (the group paragraph documents them); the test below asserts the rows still exist.
const WEBHOOK_OPS = new Set([
  "listWebhooks",
  "createWebhook",
  "updateWebhook",
  "deleteWebhook",
  "activateWebhook",
  "deactivateWebhook",
]);
const STAGE_OPS = new Set([
  "createTestOrder",
  "updateTestOrderStatus",
  "updateTestClaimToWaitingInAction",
]);
/**
 * Calls Trendyol documents no group for: they keep the per-endpoint window on purpose, so the docs table
 * has no row to read the expectation from.
 */
const DEFAULT_WINDOW_OPS = new Set([
  "getBase",
  "getApproved",
  "getUnapproved",
  "getApprovedInventoryAndPrice",
  "getBrands",
  "getBrandsByName",
  "getCategoryTree",
  "getCategoryAttributes",
  "getCategoryAttributeValues",
  "getCargoProviders",
  "getSettlements",
  "getOtherFinancials",
  "getPaymentOrders",
  "getCargoInvoiceItems",
  "getClaims",
  "getCompensationTickets",
  "getPackagesStream",
]);
/** Group column of every docs/endpoints.md table row that has one: operation name -> raw cell. */
function docGroups(): Map<string, string> {
  const rows = new Map<string, string>();
  const lines = readFileSync(new URL("../docs/endpoints.md", import.meta.url), "utf8").split("\n");
  let groupColumn = -1;
  for (const line of lines) {
    if (!line.startsWith("|")) {
      groupColumn = -1;
      continue;
    }
    const cells = line.split("|").map((cell) => cell.trim());
    if (cells[1] === "Operation") {
      groupColumn = cells.indexOf("Group");
      continue;
    }
    const op = /^`(\w+)`/.exec(cells[1] ?? "")?.[1];
    if (op && groupColumn > 0 && cells[groupColumn]) rows.set(op, cells[groupColumn] as string);
  }
  return rows;
}

function expectedFromDoc(cell: string): string {
  if (cell.startsWith("unlisted")) return ENDPOINT_PACING;
  const group = /^`([a-z-]+)`/.exec(cell)?.[1];
  if (!group) throw new Error(`cannot read a group from docs cell: ${cell}`);
  return group;
}

const docs = docGroups();

/**
 * A fake whose probed routes all answer 200 `{}`, so no call depends on a capture covering its arguments and
 * `assertDone()` can hold every test to "matched a known route". Only the wire is read here, not the body.
 */
function probeFake(): FakeTrendyol {
  const fake = createFakeTrendyol({ baseUrl: STAGE_BASE_URL });
  for (const expected of Object.values(DECLARATIONS)) {
    fake.route(expected.replace(/ (read|write)$/, ""), () => jsonResponse({}));
  }
  return fake;
}

type Connection = { client: TrendyolClient; stage: StageApi };

function connect(fake: FakeTrendyol, options: Partial<TrendyolClientOptions>): Connection {
  const client = new TrendyolClient({ ...fake.clientOptions(), ...options });
  return { client, stage: new StageApi(client) };
}

/** Runs `call` and returns what it threw, if anything: only what goes over the wire matters here. */
function settle(
  call: Call,
  { client, stage }: Connection,
  options?: WriteOptions,
): Promise<unknown> {
  return call(client, stage, options).then(
    () => undefined,
    (error: unknown) => error,
  );
}

const GROUPS = Object.keys(PACING_GROUPS) as PacingGroup[];
/**
 * Windows of the probe client: every window allows one request and has its own length, longer than the
 * order stream's minimum interval, so the gap between two calls names the window that held one back.
 */
const ENDPOINT_WINDOW_MS = ORDER_STREAM_MIN_INTERVAL_MS + 1_000;
const GROUP_WINDOWS = new Map(
  GROUPS.map((group, index) => [group, ENDPOINT_WINDOW_MS + (index + 1) * 1_000] as const),
);
const WINDOW_NAMES = new Map<number, string>([
  [ENDPOINT_WINDOW_MS, ENDPOINT_PACING],
  ...[...GROUP_WINDOWS].map(([group, windowMs]) => [windowMs, group] as const),
]);

/** Virtual time between the requests of two back-to-back calls, with the groups in `off` switched off. */
async function gapOf(call: Call, off: ReadonlySet<PacingGroup>): Promise<number> {
  const fake = probeFake();
  const groups = Object.fromEntries(
    GROUPS.map((group) => [
      group,
      off.has(group) ? false : { limit: 1, windowMs: GROUP_WINDOWS.get(group) as number },
    ]),
  );
  const connection = connect(fake, {
    rateLimit: { limit: 1, windowMs: ENDPOINT_WINDOW_MS },
    pacing: { groups },
  });
  await settle(call, connection);
  await settle(call, connection);
  const [first, second] = fake.requests;
  expect(fake.requests, "one request per call").toHaveLength(2);
  fake.assertDone();
  return (second?.at as number) - (first?.at as number);
}

/**
 * Every window a call passes, read from request timing alone. The gap names the window that held the second
 * call back; switching that group off reveals the next one, until nothing holds the call back.
 */
async function pacingsOf(call: Call): Promise<string[]> {
  const off = new Set<PacingGroup>();
  const names: string[] = [];
  for (;;) {
    const gap = await gapOf(call, off);
    if (gap === 0) return names;
    const name = WINDOW_NAMES.get(gap);
    if (name === undefined) throw new Error(`no window is ${gap} ms long`);
    names.push(name);
    // The per-endpoint window applies only to a call without a group, so nothing hides behind it.
    if (name === ENDPOINT_PACING) return names;
    off.add(name as PacingGroup);
  }
}

/** Route templates of the requests one plain run of `call` sends through `connection` to `fake`. */
async function routesOf(call: Call, connection: Connection, fake: FakeTrendyol): Promise<string[]> {
  const before = fake.requests.length;
  await settle(call, connection);
  return fake.requests.slice(before).map((request) => String(request.route));
}

/**
 * `METHOD /path/template kind` of the requests a call sends. The route comes from the fake's own table, the
 * kind from a lost response: only a write leaves its outcome unknown.
 */
async function wireShapeOf(call: Call): Promise<string[]> {
  const fake = probeFake();
  const connection = connect(fake, { rateLimit: false });
  const routes = await routesOf(call, connection, fake);
  const [route] = routes;
  if (routes.length !== 1 || route === undefined) return routes;
  fake.script(route, networkError());
  const error = await settle(call, connection);
  const outcomeUnknown = (error as { outcomeUnknown?: unknown } | undefined)?.outcomeUnknown;
  if (typeof outcomeUnknown !== "boolean") throw new Error(`no outcomeUnknown on ${String(error)}`);
  expect(fake.requests.map((request) => request.route)).toEqual([route, route]);
  fake.assertDone();
  return [`${route} ${outcomeUnknown ? "write" : "read"}`];
}

/**
 * Method, path template and kind of every call, written out so a declaration cannot change silently.
 * `getCommonLabel` is a GET that is a read; the splits are writes on four paths.
 */
const P = "/order/sellers/{sellerId}/shipment-packages/{packageId}";
const PR = "/product/sellers/{sellerId}";
const FIN = "/finance/che/sellers/{sellerId}";
const WH = "/webhook/sellers/{sellerId}/webhooks";
const L = "/sellers/{sellerId}/common-label/{cargoTrackingNumber}";
const DECLARATIONS: Record<string, string> = {
  // products
  createProducts: `POST ${PR}/v2/products write`,
  updateUnapprovedProducts: `POST ${PR}/products/unapproved-bulk-update write`,
  updateContentBulk: `POST ${PR}/products/content-bulk-update write`,
  updateVariantBulk: `POST ${PR}/products/variant-bulk-update write`,
  updateDeliveryInfoBulk: `POST ${PR}/products/delivery-info-bulk-update write`,
  deleteProducts: `DELETE ${PR}/products write`,
  archiveProducts: `PUT ${PR}/products/archive-state write`,
  unlockProducts: `PUT ${PR}/products/unlock write`,
  createBrand: `POST ${PR}/brands write`,
  // A POST that only reads: kind is read, so a lost response never sets outcomeUnknown.
  getBuyboxInformation: `POST ${PR}/products/buybox-information read`,
  updatePriceAndInventory: "POST /inventory/sellers/{sellerId}/products/price-and-inventory write",
  getBatchRequestResult: `GET ${PR}/products/batch-requests/{batchRequestId} read`,
  getUpdateAudits: `GET ${PR}/products/{contentId}/update-audits read`,
  getBase: `GET ${PR}/product/{barcode} read`,
  getApproved: `GET ${PR}/products/approved read`,
  getUnapproved: `GET ${PR}/products/unapproved read`,
  getApprovedInventoryAndPrice: `GET ${PR}/products/approved/inventory-and-price read`,
  // catalog
  getBrands: "GET /product/brands read",
  getBrandsByName: "GET /product/brands/by-name read",
  getCategoryTree: "GET /product/product-categories read",
  getCategoryAttributes: "GET /product/categories/{categoryId}/attributes read",
  getCategoryAttributeValues:
    "GET /product/categories/{categoryId}/attributes/{attributeId}/values read",
  getCargoProviders: "GET /product/lookup/cargo-providers read",
  // finance
  getSettlements: `GET ${FIN}/settlements read`,
  getOtherFinancials: `GET ${FIN}/otherfinancials read`,
  getPaymentOrders: `GET ${FIN}/payment-order read`,
  getCargoInvoiceItems: `GET ${FIN}/cargo-invoice/{invoiceId}/items read`,
  // paged reads of claims and the order stream
  getClaims: "GET /order/sellers/{sellerId}/claims read",
  getCompensationTickets: "GET /tex/compensation/sellers/{sellerId}/tickets read",
  getPackagesStream: "GET /order/sellers/{sellerId}/orders/stream read",
  // webhooks
  listWebhooks: `GET ${WH} read`,
  createWebhook: `POST ${WH} write`,
  updateWebhook: `PUT ${WH}/{id} write`,
  deleteWebhook: `DELETE ${WH}/{id} write`,
  activateWebhook: `PUT ${WH}/{id}/activate write`,
  deactivateWebhook: `PUT ${WH}/{id}/deactivate write`,
  // orders, claims, invoices, questions, stage
  updatePackageStatus: `PUT ${P} write`,
  cancelOrderPackageItem: `PUT ${P}/items/unsupplied write`,
  updateBoxInfo: `PUT ${P}/box-info write`,
  changeCargoProvider: `PUT ${P}/cargo-providers write`,
  updateWarehouse: `PUT ${P}/warehouse write`,
  updateLaborCosts: `PUT ${P}/labor-costs write`,
  createCommonLabel: `POST ${L} write`,
  getCommonLabel: `GET ${L} read`,
  splitShipmentPackage: `POST ${P}/split write`,
  multiSplitShipmentPackage: `POST ${P}/multi-split write`,
  splitShipmentPackageByQuantity: `POST ${P}/split-packages write`,
  splitMultiPackagesByQuantity: `POST ${P}/quantity-split write`,
  deliveredByService: `PUT ${P}/delivered-by-service write`,
  processAlternativeDelivery: `PUT ${P}/alternative-delivery write`,
  manualDeliverByPackageId: `PUT ${P}/manual-deliver write`,
  manualReturnByPackageId: `PUT ${P}/manual-return write`,
  manualDeliverByTrackingNumber:
    "PUT /order/sellers/{sellerId}/manual-deliver/{cargoTrackingNumber} write",
  manualReturnByTrackingNumber:
    "PUT /order/sellers/{sellerId}/manual-return/{cargoTrackingNumber} write",
  createClaim: "POST /order/sellers/{sellerId}/claims/create write",
  approveClaimLineItems: "PUT /order/sellers/{sellerId}/claims/{claimId}/items/approve write",
  createClaimIssue: "POST /order/sellers/{sellerId}/claims/{claimId}/issue write",
  sendInvoiceLink: "POST /sellers/{sellerId}/seller-invoice-links write",
  deleteInvoiceLink: "POST /sellers/{sellerId}/seller-invoice-links/delete write",
  uploadInvoiceFile: "POST /sellers/{sellerId}/seller-invoice-file write",
  getQuestions: "GET /qna/sellers/{sellerId}/questions/filter read",
  getQuestionById: "GET /qna/sellers/{sellerId}/questions/{id} read",
  answerQuestion: "POST /qna/sellers/{sellerId}/questions/{id}/answers write",
  createTestOrder: "POST /test/order/orders/core write",
  updateTestOrderStatus:
    "PUT /test/order/sellers/{sellerId}/shipment-packages/{packageId}/status write",
  updateTestClaimToWaitingInAction:
    "PUT /test/order/sellers/{sellerId}/claims/waiting-in-action write",
};

describe("method, path template and kind on the wire", () => {
  it("covers every call", () => {
    expect(Object.keys(DECLARATIONS).sort()).toEqual(CALLS.map(([name]) => name).sort());
  });

  it.each(Object.entries(DECLARATIONS))("%s", async (op, expected) => {
    const call = CALLS.find(([name]) => name === op)?.[1];
    if (!call) throw new Error(`no CALLS entry for ${op}`);
    expect(await wireShapeOf(call)).toEqual([expected]);
  });
});

/**
 * Calls whose method takes no options, written out on purpose: a call missing from this list lands in the
 * options table below, so a new call fails there until it forwards its options or is listed here. Every
 * other call passes its options to the request, and the executor owns what they do (ADR-0010), so one table
 * pins the forwarding instead of a retry test per method.
 */
const NO_OPTIONS = new Set([
  "getBatchRequestResult",
  "getUpdateAudits",
  "getQuestionById",
  "getBase",
  "getBrandsByName",
  "getCategoryTree",
  "getCategoryAttributes",
  "getCargoProviders",
]);
/** `webhooks.list` takes only a `signal`. */
const SIGNAL_ONLY = new Set(["listWebhooks"]);
const WITH_OPTIONS = CALLS.filter(([op]) => !NO_OPTIONS.has(op));

describe("options reach the request", () => {
  it("names only known calls as taking no options", () => {
    const names = new Set(CALLS.map(([name]) => name));
    for (const op of [...NO_OPTIONS, ...SIGNAL_ONLY]) expect(names, op).toContain(op);
  });

  it.each(WITH_OPTIONS.filter(([op]) => !SIGNAL_ONLY.has(op)))(
    "%s: retry: false stops at the first 429",
    async (_op, call) => {
      const fake = probeFake();
      const connection = connect(fake, { rateLimit: false });
      const [route, ...more] = await routesOf(call, connection, fake);
      expect(more, "one request per call").toEqual([]);
      fake.script(String(route), rateLimited());
      const error = await settle(call, connection, { retry: false });
      expect(error).toBeInstanceOf(TrendyolRateLimitError);
      expect(fake.requests.slice(1), "requests after the plain run").toHaveLength(1);
      fake.assertDone();
    },
  );

  it.each(WITH_OPTIONS)("%s: an aborted signal sends nothing", async (_op, call) => {
    const fake = probeFake();
    const controller = new AbortController();
    const reason = new Error("caller gave up");
    controller.abort(reason);
    const error = await settle(call, connect(fake, { rateLimit: false }), {
      signal: controller.signal,
    });
    expect(error).toBe(reason);
    expect(fake.requests).toHaveLength(0);
    fake.assertDone();
  });
});

describe("pacing group of every paced method", () => {
  it("reads the group table from docs/endpoints.md", () => {
    expect(docs.get("createProducts")).toBe("`product-write`");
    expect(docs.get("createClaim")).toBe("unlisted");
  });

  it("still lists every webhook and stage operation in the docs, without a group column", () => {
    const text = readFileSync(new URL("../docs/endpoints.md", import.meta.url), "utf8");
    // `listWebhooks` is our own method: the docs document five webhook operations, not a list.
    for (const op of [...WEBHOOK_OPS, ...STAGE_OPS].filter((name) => name !== "listWebhooks")) {
      expect(text, op).toMatch(new RegExp(`^\\| \`${op}\``, "m"));
      expect(docs.has(op), `${op} gained a Group column: derive it from the docs instead`).toBe(
        false,
      );
    }
  });

  it("names only known groups in the docs, and the docs use every table group but webhooks", () => {
    const used = new Set([...docs.values()].map(expectedFromDoc));
    for (const group of used) {
      if (group !== ENDPOINT_PACING) expect(Object.keys(PACING_GROUPS)).toContain(group);
    }
    for (const group of Object.keys(PACING_GROUPS)) {
      if (group !== "webhooks") expect(used).toContain(group);
    }
  });

  it.each(CALLS)("%s", async (op, call) => {
    const expected = WEBHOOK_OPS.has(op)
      ? "webhooks"
      : STAGE_OPS.has(op) || DEFAULT_WINDOW_OPS.has(op)
        ? ENDPOINT_PACING
        : (() => {
            const cell = docs.get(op);
            if (cell === undefined) throw new Error(`docs/endpoints.md has no group row for ${op}`);
            return expectedFromDoc(cell);
          })();
    expect(await pacingsOf(call)).toEqual([expected]);
  });

  it("gives every probe window its own length, longer than the order stream's minimum interval", () => {
    expect(WINDOW_NAMES.size).toBe(GROUPS.length + 1);
    for (const windowMs of WINDOW_NAMES.keys()) {
      expect(windowMs).toBeGreaterThan(ORDER_STREAM_MIN_INTERVAL_MS);
    }
  });

  it("keeps webhooks untiered at 50 per 10 seconds", () => {
    expect(new Set(Object.values(PACING_GROUPS.webhooks))).toEqual(new Set([50]));
    expect(GROUP_WINDOW_MS.webhooks).toBe(10_000);
  });
});

/** The paging rules a paged read must show on the wire, written out so a declaration cannot drift silently. */
interface WireRules {
  maxSize: number;
  allowedSizes?: readonly number[];
  defaultSize: number;
  pageTokens: boolean;
  echoesSize: boolean;
}

type PageCall = (
  client: TrendyolClient,
  request: PageRequest,
  options?: CallOptions,
) => Promise<unknown>;
type IterateCall = (client: TrendyolClient, options: IterateOptions) => AsyncGenerator<unknown>;

interface PagedOp {
  route: string;
  rules: WireRules;
  get: PageCall;
  iterate: IterateCall;
  /** The list key of the page body, and one item the page schema accepts. */
  list: "content" | "brands" | "data";
  item: unknown;
}

const NO_TOKENS = { pageTokens: false, echoesSize: true } as const;
const product = (route: string, item: unknown) => ({
  route: `GET ${PR}/products/${route}`,
  rules: { maxSize: 100, defaultSize: 100, pageTokens: true, echoesSize: true },
  list: "content" as const,
  item,
});
const FINANCE_RULES = {
  maxSize: 1000,
  allowedSizes: [500, 1000],
  defaultSize: 500,
  ...NO_TOKENS,
};
const SALE = { transactionType: "Sale", paymentOrderId: 1 } as const;
const STOPPAGE = { transactionType: "Stoppage", paymentOrderId: 1 } as const;
const VARIANTS = { contentId: 1, productMainId: "m", variants: [] };

const PAGED_OPS: Record<string, PagedOp> = {
  getApproved: {
    ...product("approved", {
      ...VARIANTS,
      title: "t",
      brand: { id: 1, name: "b" },
      category: { id: 1, name: "c" },
      images: [],
    }),
    get: (c, r, o) => c.products.getApproved(r, o),
    iterate: (c, o) => c.products.iterateApproved(o),
  },
  getUnapproved: {
    ...product("unapproved", {}),
    get: (c, r, o) => c.products.getUnapproved(r, o),
    iterate: (c, o) => c.products.iterateUnapproved(o),
  },
  getApprovedInventoryAndPrice: {
    ...product("approved/inventory-and-price", VARIANTS),
    get: (c, r, o) => c.products.getApprovedInventoryAndPrice(r, o),
    iterate: (c, o) => c.products.iterateApprovedInventoryAndPrice(o),
  },
  getBrands: {
    route: "GET /product/brands",
    rules: { maxSize: 2000, defaultSize: 1000, pageTokens: false, echoesSize: false },
    get: (c, r, o) => c.catalog.getBrands(r, o),
    iterate: (c, o) => c.catalog.iterateBrands(o),
    list: "brands",
    item: { id: 1, name: "b" },
  },
  getCategoryAttributeValues: {
    route: "GET /product/categories/{categoryId}/attributes/{attributeId}/values",
    rules: { maxSize: 1000, defaultSize: 1000, ...NO_TOKENS },
    get: (c, r, o) => c.catalog.getCategoryAttributeValues(411, 47, r, o),
    iterate: (c, o) => c.catalog.iterateCategoryAttributeValues(411, 47, o),
    list: "content",
    item: { attributeValueId: 1, attributeValue: "v" },
  },
  getSettlements: {
    route: `GET ${FIN}/settlements`,
    rules: FINANCE_RULES,
    get: (c, r, o) => c.finance.getSettlements(SALE, r, o),
    iterate: (c, o) => c.finance.iterateSettlements(SALE, o),
    list: "content",
    item: { id: "1", transactionType: "Sale" },
  },
  getOtherFinancials: {
    route: `GET ${FIN}/otherfinancials`,
    rules: FINANCE_RULES,
    get: (c, r, o) => c.finance.getOtherFinancials(STOPPAGE, r, o),
    iterate: (c, o) => c.finance.iterateOtherFinancials(STOPPAGE, o),
    list: "content",
    item: { id: "1", transactionType: "Stoppage" },
  },
  getPaymentOrders: {
    route: `GET ${FIN}/payment-order`,
    rules: { maxSize: 10, defaultSize: 10, ...NO_TOKENS },
    get: (c, r, o) => c.finance.getPaymentOrders(r, o),
    iterate: (c, o) => c.finance.iteratePaymentOrders(o),
    list: "content",
    item: { id: 1 },
  },
  getCargoInvoiceItems: {
    route: `GET ${FIN}/cargo-invoice/{invoiceId}/items`,
    rules: { maxSize: 1000, defaultSize: 500, pageTokens: false, echoesSize: false },
    get: (c, r, o) => c.finance.getCargoInvoiceItems(55, r, o),
    iterate: (c, o) => c.finance.iterateCargoInvoiceItems(55, o),
    list: "content",
    item: {},
  },
  getClaims: {
    route: "GET /order/sellers/{sellerId}/claims",
    rules: { maxSize: 200, defaultSize: 200, pageTokens: false, echoesSize: false },
    get: (c, r, o) => c.claims.getClaims({}, r, o),
    iterate: (c, o) => c.claims.iterateClaims({}, o),
    list: "content",
    item: { claimId: "c" },
  },
  getCompensationTickets: {
    route: "GET /tex/compensation/sellers/{sellerId}/tickets",
    rules: { maxSize: 200, defaultSize: 200, pageTokens: false, echoesSize: false },
    get: (c, r, o) => c.claims.getCompensationTickets({}, r, o),
    iterate: (c, o) => c.claims.iterateCompensationTickets({}, o),
    list: "data",
    item: {},
  },
  getQuestions: {
    route: "GET /qna/sellers/{sellerId}/questions/filter",
    rules: { maxSize: 200, defaultSize: 200, ...NO_TOKENS },
    get: (c, r, o) => c.questions.getQuestions({}, r, o),
    iterate: (c, o) => c.questions.iterateQuestions({}, o),
    list: "content",
    item: { id: 1 },
  },
};

/** A page body of `op` with `count` items and the envelope fields (ignored where the schema has none). */
function pageOf(op: PagedOp, count: number, envelope: { totalPages?: number; size?: number } = {}) {
  return { ...envelope, [op.list]: Array.from({ length: count }, () => op.item) };
}

/** A client on a fake whose route for `op` answers every request with `body`. */
function pagedFake(route: string, body: unknown) {
  const fake = createFakeTrendyol();
  fake.route(route, () => jsonResponse(body));
  const client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
  return { fake, client };
}

describe("paging rules of every paged read on the wire", () => {
  it("covers every paged read in the call table", () => {
    const names = new Set(CALLS.map(([name]) => name));
    for (const op of Object.keys(PAGED_OPS)) expect(names, op).toContain(op);
    expect(Object.keys(PAGED_OPS)).toHaveLength(12);
  });

  it.each(Object.entries(PAGED_OPS))("%s", async (_name, op) => {
    const { rules } = op;
    const { fake, client } = pagedFake(op.route, pageOf(op, 0));
    const sent = () => fake.requests.at(-1)?.query;
    const refused = async (request: PageRequest) => {
      const before = fake.requests.length;
      await expect(op.get(client, request)).rejects.toBeInstanceOf(TrendyolRequestError);
      expect(fake.requests, JSON.stringify(request)).toHaveLength(before);
    };

    // The largest size is sent; one more is refused before any request.
    await op.get(client, { page: 0, size: rules.maxSize });
    expect(sent()?.size).toBe(String(rules.maxSize));
    await refused({ page: 0, size: rules.maxSize + 1 });

    // Sizes outside the allowed ones are refused where the endpoint has them.
    const below = (rules.allowedSizes?.[0] ?? 2) - 1;
    if (rules.allowedSizes) {
      await refused({ page: 0, size: below });
    } else {
      await op.get(client, { page: 0, size: below });
      expect(sent()?.size).toBe(String(below));
    }

    // A deep page needs a token iff the endpoint uses page tokens, and a token is sent iff it does.
    const deep = { page: Math.ceil(10_000 / rules.maxSize), size: rules.maxSize };
    if (rules.pageTokens) {
      await refused(deep);
      await op.get(client, { ...deep, nextPageToken: "tok" });
      expect(sent()?.nextPageToken).toBe("tok");
    } else {
      await op.get(client, deep);
      expect(sent()).not.toHaveProperty("nextPageToken");
      expect(sent()?.page).toBe(String(deep.page));
      await refused({ ...deep, nextPageToken: "tok" });
    }

    // The first request of an iteration carries the default size.
    const before = fake.requests.length;
    await collect(op.iterate(client, {}));
    expect(fake.requests.slice(before).map((request) => request.query.size)).toEqual([
      String(rules.defaultSize),
    ]);
    fake.assertDone();
  });

  it.each(Object.entries(PAGED_OPS))(
    "%s: a short page reporting a smaller size fails iff the endpoint echoes size",
    async (_name, op) => {
      const size = op.rules.defaultSize;
      const { fake, client } = pagedFake(op.route, pageOf(op, 0, { size: size - 1 }));

      const iteration = collect(op.iterate(client, {}));

      if (op.rules.echoesSize) {
        await expect(iteration).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
      } else {
        await expect(iteration).resolves.toHaveLength(1);
      }
      fake.assertDone();
    },
  );
});

const STREAM_ITEM = { shipmentPackageId: 1, orderNumber: "o" };

/** Every iteration, with a fake answering its first page with one that promises more. */
const ITERATIONS: readonly (readonly [
  string,
  {
    route: string;
    body: unknown;
    iterate: (client: TrendyolClient, signal: AbortSignal) => AsyncGenerator<unknown>;
  },
])[] = [
  ...Object.values(PAGED_OPS).map((op) => {
    const size = op.rules.allowedSizes?.[0] ?? 1;
    const name = String(op.iterate).match(/\.(iterate\w+)\(/)?.[1] ?? op.route;
    return [
      name,
      {
        route: op.route,
        body: pageOf(op, size, { totalPages: 2, size }),
        iterate: (client: TrendyolClient, signal: AbortSignal) =>
          op.iterate(client, { size, signal }),
      },
    ] as const;
  }),
  [
    "iteratePackagesStream",
    {
      route: "GET /order/sellers/{sellerId}/orders/stream",
      body: { content: [STREAM_ITEM], hasMore: true, nextCursor: "next-1" },
      iterate: (client, signal) =>
        client.orders.iteratePackagesStream(
          { lastModifiedStartDate: client.now() - DAY_MS, lastModifiedEndDate: client.now() },
          { signal },
        ),
    },
  ],
];

describe("an abort in the middle of an iteration", () => {
  it("covers every iteration method", () => {
    expect(ITERATIONS.map(([name]) => name).sort()).toEqual(
      [
        "iterateApproved",
        "iterateUnapproved",
        "iterateApprovedInventoryAndPrice",
        "iterateBrands",
        "iterateCategoryAttributeValues",
        "iterateSettlements",
        "iterateOtherFinancials",
        "iteratePaymentOrders",
        "iterateCargoInvoiceItems",
        "iterateClaims",
        "iterateCompensationTickets",
        "iterateQuestions",
        "iteratePackagesStream",
      ].sort(),
    );
  });

  it.each(ITERATIONS)(
    "%s fetches nothing after the abort",
    async (_name, { route, body, iterate }) => {
      const { fake, client } = pagedFake(route, body);
      const controller = new AbortController();
      const reason = new Error("caller gave up");
      const iterator = iterate(client, controller.signal);

      const first = await iterator.next();
      controller.abort(reason);

      expect(first.done).toBe(false);
      await expect(iterator.next()).rejects.toBe(reason);
      expect(fake.requests).toHaveLength(1);
      fake.assertDone();
    },
  );
});

describe("an input error before an aborted signal", () => {
  it("iteratePackagesStream reports a bad query, not the abort", async () => {
    const { fake, client } = pagedFake("GET /order/sellers/{sellerId}/orders/stream", {});
    const controller = new AbortController();
    controller.abort(new Error("caller gave up"));

    const iteration = client.orders.iteratePackagesStream(
      { lastModifiedStartDate: client.now(), lastModifiedEndDate: client.now() - DAY_MS },
      { signal: controller.signal },
    );

    await expect(iteration.next()).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(fake.requests).toHaveLength(0);
  });
});

async function collect<T>(generator: AsyncGenerator<T>): Promise<T[]> {
  const results: T[] = [];
  for await (const result of generator) results.push(result);
  return results;
}
