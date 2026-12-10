import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ENDPOINT_PACING,
  GROUP_WINDOW_MS,
  ORDER_STREAM_MIN_INTERVAL_MS,
  PACING_GROUPS,
  type PacingGroup,
  STAGE_BASE_URL,
  TrendyolClient,
  type TrendyolClientOptions,
  TrendyolRateLimitError,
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
import { createItem } from "./fixtures/product-create-writes.ts";
import { createTestOrderInput, statusInput } from "./fixtures/stage.ts";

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
  ["getQuestions", (c) => c.questions.getQuestions({}, { page: 0, size: 10 })],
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
  ["getApproved", (c) => c.products.getApproved({ page: 0, size: 10 })],
  ["getUnapproved", (c) => c.products.getUnapproved({ page: 0, size: 10 })],
  [
    "getApprovedInventoryAndPrice",
    (c) => c.products.getApprovedInventoryAndPrice({ page: 0, size: 10 }),
  ],
  ["getBrands", (c) => c.catalog.getBrands({ page: 0, size: 10 })],
  ["getBrandsByName", (c) => c.catalog.getBrandsByName("Nike")],
  ["getCategoryTree", (c) => c.catalog.getCategoryTree()],
  ["getCategoryAttributes", (c) => c.catalog.getCategoryAttributes(411)],
  [
    "getCategoryAttributeValues",
    (c) => c.catalog.getCategoryAttributeValues(411, 47, { page: 0, size: 10 }),
  ],
  ["getCargoProviders", (c) => c.catalog.getCargoProviders()],
  [
    "getSettlements",
    (c) =>
      c.finance.getSettlements(
        { transactionType: "Sale", paymentOrderId: 1 },
        { page: 0, size: 500 },
      ),
  ],
  [
    "getOtherFinancials",
    (c) =>
      c.finance.getOtherFinancials(
        { transactionType: "Stoppage", paymentOrderId: 1 },
        { page: 0, size: 500 },
      ),
  ],
  ["getPaymentOrders", (c) => c.finance.getPaymentOrders({ page: 0, size: 10 })],
  ["getCargoInvoiceItems", (c) => c.finance.getCargoInvoiceItems(55, { page: 0, size: 10 })],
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
  "getQuestions",
  "getQuestionById",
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
