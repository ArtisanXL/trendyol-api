import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";
import * as walker from "../src/forgiven-values.ts";
import {
  type ForgivenField,
  TrendyolClient,
  TrendyolConfigError,
  TrendyolMalformedResponseError,
} from "../src/index.ts";
import { createFakeTrendyol, type FakeTrendyol, jsonResponse } from "../src/testing.ts";

// The walker, wrapped in a spy so a test can see whether it ran at all.
vi.mock("../src/forgiven-values.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/forgiven-values.ts")>();
  return { ...actual, reportForgivenValues: vi.fn(actual.reportForgivenValues) };
});

// #100: `onForgivenField` reports where an answer lost data to the leniency rule, never the value itself.

const INVENTORY = "GET /product/sellers/{sellerId}/products/approved/inventory-and-price";
const INVENTORY_OPERATION = "GET product/sellers/{sellerId}/products/approved/inventory-and-price";
const APPROVED = "GET /product/sellers/{sellerId}/products/approved";
const TICKETS = "GET /tex/compensation/sellers/{sellerId}/tickets";
const BRANDS = "GET /product/brands";
const WEBHOOKS = "GET /webhook/sellers/{sellerId}/webhooks";
const BATCH = "GET /product/sellers/{sellerId}/products/batch-requests/{batchRequestId}";
const SPLIT = "POST /order/sellers/{sellerId}/shipment-packages/{packageId}/split";
const WAREHOUSE = "PUT /order/sellers/{sellerId}/shipment-packages/{packageId}/warehouse";
const SELLER_ADDRESSES = "GET /sellers/{sellerId}/addresses";
const STREAM = "GET /order/sellers/{sellerId}/orders/stream";

let fake: FakeTrendyol;
let reports: ForgivenField[];
let client: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol({ sellerId: 123456 });
  reports = [];
  client = new TrendyolClient({
    ...fake.clientOptions(),
    rateLimit: false,
    onForgivenField: (field) => reports.push(field),
  });
});

afterEach(() => fake.assertDone());

const variant = (extra: Record<string, unknown> = {}) => ({
  barcode: "B-1",
  stockCode: "S-1",
  quantity: 3,
  salePrice: 10,
  listPrice: 12,
  ...extra,
});

const item = (contentId: number, extra: Record<string, unknown> = {}) => ({
  contentId,
  productMainId: `M-${contentId}`,
  variants: [variant()],
  ...extra,
});

const page = (content: unknown[], extra: Record<string, unknown> = {}) => ({
  content,
  page: 0,
  size: 50,
  totalPages: 1,
  totalElements: content.length,
  ...extra,
});

const readInventory = () => client.products.getApprovedInventoryAndPrice({ page: 0, size: 50 });

describe("onForgivenField", () => {
  it("reports a wrong-typed forgiving value once, with its operation, wire path, reason and count", async () => {
    fake.script(
      INVENTORY,
      jsonResponse(page([item(1, { variants: [variant({ quantity: "many" })] })])),
    );

    const result = await readInventory();

    expect(result.content[0]?.variants[0]?.quantity).toBeUndefined();
    expect(reports).toEqual([
      {
        operation: INVENTORY_OPERATION,
        path: "content[].variants[].quantity",
        reason: "wrong-type",
        count: 1,
      },
    ]);
  });

  it("reports the same bad field on N items of one answer once, with count N and no index", async () => {
    const bad = { variants: [variant({ salePrice: "cheap" }), variant({ salePrice: "free" })] };
    fake.script(INVENTORY, jsonResponse(page([item(1, bad), item(2, bad), item(3)])));

    await readInventory();

    expect(reports).toEqual([
      {
        operation: INVENTORY_OPERATION,
        path: "content[].variants[].salePrice",
        reason: "wrong-type",
        count: 4,
      },
    ]);
  });

  it("reports a collapsed nested object once and nothing from inside it", async () => {
    const content = {
      contentId: 1,
      productMainId: "M-1",
      variants: [
        { barcode: "B-1", price: "12.5 TL", stock: { quantity: "lots" } },
        { barcode: "B-2", price: { salePrice: "x" }, stock: 7 },
      ],
    };
    fake.script(APPROVED, jsonResponse(page([content])));

    await client.products.getApproved({ page: 0, size: 50 });

    expect(reports.map(({ path, reason, count }) => ({ path, reason, count }))).toEqual([
      { path: "content[].variants[].price", reason: "dropped-object", count: 1 },
      { path: "content[].variants[].stock.quantity", reason: "wrong-type", count: 1 },
      { path: "content[].variants[].price.salePrice", reason: "wrong-type", count: 1 },
      { path: "content[].variants[].stock", reason: "dropped-object", count: 1 },
    ]);
  });

  it("reports a nested object with a broken identity field as dropped", async () => {
    fake.script(
      SELLER_ADDRESSES,
      jsonResponse({
        supplierAddresses: [],
        defaultShipmentAddress: { id: "x", isDefault: "yes" },
      }),
    );

    await client.seller.getAddresses();

    expect(reports.map(({ path, reason }) => [path, reason])).toEqual([
      ["defaultShipmentAddress", "dropped-object"],
    ]);
  });

  it("reports the inventory read's dropped variants at content[].variants[]", async () => {
    const variants = [variant(), variant({ barcode: "" }), { quantity: 1 }, "oops", null];
    fake.script(INVENTORY, jsonResponse(page([item(1, { variants })])));

    const result = await readInventory();

    // `skippedVariants` keeps counting the null entry; a null is not a forgiven value.
    expect(result.content[0]?.skippedVariants).toBe(4);
    expect(reports).toEqual([
      {
        operation: INVENTORY_OPERATION,
        path: "content[].variants[]",
        reason: "dropped-entry",
        count: 3,
      },
    ]);
  });

  it("reports entries dropped from a string list with their number, and a non-array list as wrong-type", async () => {
    fake.script(
      WEBHOOKS,
      jsonResponse([
        { id: 1, subscribedStatuses: ["Created", 7, { s: 1 }, null] },
        { id: 2, subscribedStatuses: ["Picking", false] },
        { id: 3, subscribedStatuses: "Created" },
      ]),
    );

    const webhooks = await client.webhooks.list();

    expect(webhooks.map((webhook) => webhook.subscribedStatuses)).toEqual([
      ["Created"],
      ["Picking"],
      [],
    ]);
    expect(reports.map(({ path, reason, count }) => ({ path, reason, count }))).toEqual([
      { path: "[].subscribedStatuses[]", reason: "dropped-entry", count: 3 },
      { path: "[].subscribedStatuses", reason: "wrong-type", count: 1 },
    ]);
  });

  it("reports a non-array forgiving list of records as wrong-type", async () => {
    fake.script(INVENTORY, jsonResponse(page([item(1, { variants: { barcode: "B-1" } })])));

    await readInventory();

    expect(reports.map(({ path, reason }) => [path, reason])).toEqual([
      ["content[].variants", "wrong-type"],
    ]);
  });

  it("does not report absent fields, null, numeric strings, empty ids or opaque values", async () => {
    const quiet = {
      contentId: 1,
      productMainId: "M-1",
      title: null,
      brand: null,
      variants: [
        {
          barcode: "B-1",
          vatRate: "18",
          price: { salePrice: "12.5", listPrice: null },
          stock: null,
          attributes: null,
        },
      ],
    };
    fake.script(APPROVED, jsonResponse(page([quiet])));
    fake.script(
      TICKETS,
      jsonResponse({ data: [{ orderNumber: "", deliveryNumber: 12, totalItemsAmount: "99.90" }] }),
    );

    await client.products.getApproved({ page: 0, size: 50 });
    await client.claims.getCompensationTickets({}, { page: 0, size: 50 });

    expect(reports).toEqual([]);
  });

  it("reports the wire key of a field the client renames", async () => {
    fake.script(TICKETS, jsonResponse({ data: [{ totalItemsAmount: "12,5" }], totalCount: "one" }));
    fake.script(BRANDS, jsonResponse({ brands: [{ id: 1, name: 5 }] }));

    const tickets = await client.claims.getCompensationTickets({}, { page: 0, size: 50 });
    await client.catalog.getBrands({ page: 0, size: 1000 });

    expect(tickets.content[0]?.totalItemsAmount).toBeUndefined();
    expect(reports.map(({ operation, path }) => [operation, path])).toEqual([
      ["GET tex/compensation/sellers/{sellerId}/tickets", "data[].totalItemsAmount"],
      ["GET tex/compensation/sellers/{sellerId}/tickets", "totalCount"],
      ["GET product/brands", "brands[].name"],
    ]);
  });

  it("reports nothing for an answer that throws TrendyolMalformedResponseError", async () => {
    fake.script(INVENTORY, jsonResponse(page([item(1, { contentId: "x", title: 5 })])));

    await expect(readInventory()).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
    expect(reports).toEqual([]);
  });

  it("returns the read result and keeps the error behaviour when the callback throws", async () => {
    const throwing = new TrendyolClient({
      ...fake.clientOptions(),
      rateLimit: false,
      onForgivenField: () => {
        throw new Error("callback bug");
      },
    });
    const rejecting = new TrendyolClient({
      ...fake.clientOptions(),
      rateLimit: false,
      onForgivenField: async () => {
        throw new Error("async callback bug");
      },
    });
    const bad = page([item(1, { variants: [variant({ quantity: "many" })] })]);
    fake.script(INVENTORY, jsonResponse(bad), jsonResponse(bad), jsonResponse({ content: 5 }));

    const first = await throwing.products.getApprovedInventoryAndPrice({ page: 0, size: 50 });
    const second = await rejecting.products.getApprovedInventoryAndPrice({ page: 0, size: 50 });

    expect(first.content[0]?.contentId).toBe(1);
    expect(second.content[0]?.variants[0]?.quantity).toBeUndefined();
    await expect(
      throwing.products.getApprovedInventoryAndPrice({ page: 0, size: 50 }),
    ).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
  });

  it("names the operation by its template, never by the seller id, a record id or a query value", async () => {
    fake.script(BATCH, jsonResponse({ batchRequestId: "batch-77", itemCount: "two" }));

    await client.products.getBatchRequestResult("batch-77");

    expect(reports).toHaveLength(1);
    const [report] = reports;
    expect(Object.keys(report ?? {}).sort()).toEqual(["count", "operation", "path", "reason"]);
    expect(report?.operation).toBe(
      "GET product/sellers/{sellerId}/products/batch-requests/{batchRequestId}",
    );
    expect(JSON.stringify(report)).not.toMatch(/123456|batch-77|two/);
  });

  it("reports every page of a paged walk separately, with the same operation", async () => {
    const bad = (contentId: number) => item(contentId, { variants: [variant({ quantity: "x" })] });
    fake.script(
      INVENTORY,
      jsonResponse(page([bad(1)], { totalPages: 2 })),
      jsonResponse(page([bad(2), bad(3)], { page: 1, totalPages: 2 })),
    );

    for await (const _ of client.products.iterateApprovedInventoryAndPrice({ size: 50 })) {
      // Walk every page.
    }

    expect(reports.map(({ operation, count }) => [operation, count])).toEqual([
      [INVENTORY_OPERATION, 1],
      [INVENTORY_OPERATION, 2],
    ]);
  });

  it("reports every stream page separately, with the same operation", async () => {
    const now = Date.now();
    const pkg = (id: number) => ({
      shipmentPackageId: id,
      orderNumber: `O-${id}`,
      lines: [{ lineId: id, lineUnitPrice: "a lot" }],
    });
    fake.script(
      STREAM,
      jsonResponse({ content: [pkg(1)], hasMore: true, nextCursor: "c1" }),
      jsonResponse({ content: [pkg(2), pkg(3)], hasMore: false }),
    );

    for await (const _ of client.orders.iteratePackagesStream({
      lastModifiedStartDate: now - 86_400_000,
      lastModifiedEndDate: now,
    })) {
      // Walk every page.
    }

    expect(reports.map(({ operation, path, count }) => [operation, path, count])).toEqual([
      ["GET order/sellers/{sellerId}/orders/stream", "content[].lines[].lineUnitPrice", 1],
      ["GET order/sellers/{sellerId}/orders/stream", "content[].lines[].lineUnitPrice", 2],
    ]);
  });

  it("reports on every batch-completion poll", async () => {
    const polled = (status: string) =>
      jsonResponse({ batchRequestId: "b-1", status, itemCount: 1, items: [{ status: 3 }] });
    fake.script(BATCH, polled("IN_PROGRESS"), polled("COMPLETED"));

    await client.products.waitForBatch("b-1", { intervalMs: 1000 });

    expect(reports.map(({ path }) => path)).toEqual(["items[].status", "items[].status"]);
  });

  it("never reports for raw(parse) answers, bodiless calls or raw client.request calls", async () => {
    fake.script(SPLIT, jsonResponse({ shipmentPackageIds: "nonsense", extra: 5 }));
    fake.script(WAREHOUSE, jsonResponse({ warehouse: "x" }));
    fake.script(
      INVENTORY,
      jsonResponse(page([item(1, { variants: [variant({ quantity: "x" })] })])),
    );

    await client.orders.splitPackageByLines(777, [[11, 12]]);
    await client.orders.updateWarehouse(777, 5);
    await client.get(`/product/sellers/${client.sellerId}/products/approved/inventory-and-price`);

    expect(reports).toEqual([]);
  });

  it("reports nothing, and never throws, when the walker cannot plan a schema", () => {
    const callback = vi.fn();
    const unknown = z.object({ a: z.union([z.string(), z.number()]) });

    expect(() => walker.reportForgivenValues(unknown, { a: 1 }, "op", callback)).not.toThrow();
    expect(callback).not.toHaveBeenCalled();
  });

  it("never walks an answer when no callback is set", async () => {
    const quiet = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
    const bad = page([item(1, { variants: [variant({ quantity: "x" })] })]);
    fake.script(INVENTORY, jsonResponse(bad), jsonResponse(bad));
    vi.mocked(walker.reportForgivenValues).mockClear();

    await quiet.products.getApprovedInventoryAndPrice({ page: 0, size: 50 });
    expect(walker.reportForgivenValues).not.toHaveBeenCalled();

    await readInventory();
    expect(walker.reportForgivenValues).toHaveBeenCalledTimes(1);
  });

  it("refuses a callback that is not a function", () => {
    expect(
      () =>
        new TrendyolClient({
          ...fake.clientOptions(),
          onForgivenField: "log" as unknown as () => void,
        }),
    ).toThrow(TrendyolConfigError);
  });
});
