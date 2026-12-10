import { afterEach, describe, expect, it } from "vitest";
import {
  TrendyolApiError,
  TrendyolClient,
  TrendyolMalformedResponseError,
  TrendyolRequestError,
  TrendyolTimeoutError,
} from "../src/index.ts";
import {
  batchResultCaptures,
  buyboxCaptures,
  createFakeTrendyol,
  type FakeTrendyol,
  hang,
  jsonResponse,
  status,
} from "../src/testing.ts";
import {
  batchAccepted,
  batchResult,
  batchResultPending,
  batchResultWithoutStatus,
  buyboxResponse,
  limitError,
} from "./fixtures/product-writes.ts";

const PRICE_AND_INVENTORY = "POST /inventory/sellers/{sellerId}/products/price-and-inventory";
const BATCH_RESULT = "GET /product/sellers/{sellerId}/products/batch-requests/{batchRequestId}";
const BUYBOX = "POST /product/sellers/{sellerId}/products/buybox-information";

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

function make(options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {}) {
  const fake = createFakeTrendyol({ sellerId: 12345 });
  fakes.push(fake);
  const client = new TrendyolClient({ ...fake.clientOptions(), ...options });
  return { fake, client, requests: fake.requests };
}

/** Virtual time between successive requests. */
const gaps = (fake: FakeTrendyol) =>
  fake.requests.slice(1).map((request, i) => request.at - (fake.requests[i]?.at ?? 0));

describe("products.updatePriceAndInventory", () => {
  it("posts the items to the inventory prefix and returns the batch id", async () => {
    const { fake, client, requests } = make();
    fake.route(PRICE_AND_INVENTORY, () => jsonResponse(batchAccepted));
    const items = [{ barcode: "A-1", quantity: 5, salePrice: 90, listPrice: 100 }];
    await expect(client.products.updatePriceAndInventory(items)).resolves.toEqual({
      batchRequestId: "batch-1",
    });
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.href).toBe(
      "https://apigw.trendyol.com/integration/inventory/sellers/12345/products/price-and-inventory",
    );
    expect(JSON.stringify(requests[0]?.body)).toBe(JSON.stringify({ items }));
  });

  it("sends only the documented fields", async () => {
    const { fake, client, requests } = make();
    fake.route(PRICE_AND_INVENTORY, () => jsonResponse({ batchRequestId: "b" }));
    await client.products.updatePriceAndInventory([
      { barcode: "A", quantity: 1, extra: "x" } as never,
    ]);
    expect(JSON.stringify(requests[0]?.body)).toBe('{"items":[{"barcode":"A","quantity":1}]}');
  });

  it("rejects invalid input before sending anything", async () => {
    const { client, requests } = make();
    const bad: unknown[] = [
      "A",
      [{ barcode: "", quantity: 1 }],
      [{ barcode: "A", quantity: 1.5 }],
      [{ barcode: "A", quantity: 20_001 }],
      [{ barcode: "A", salePrice: Number.NaN }],
      [{ barcode: "A", listPrice: "10" }],
    ];
    for (const items of bad) {
      await expect(client.products.updatePriceAndInventory(items as never)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(0);
  });

  it("sends a listPrice below salePrice as is: Trendyol documents no such limit (#43)", async () => {
    const { fake, client, requests } = make();
    fake.route(PRICE_AND_INVENTORY, () => jsonResponse({ batchRequestId: "b" }));
    await client.products.updatePriceAndInventory([{ barcode: "A", listPrice: 80, salePrice: 90 }]);
    expect(JSON.stringify(requests[0]?.body)).toBe(
      '{"items":[{"barcode":"A","salePrice":90,"listPrice":80}]}',
    );
  });

  it("sends an empty list as is, like Trendyol accepts it", async () => {
    const { fake, client, requests } = make();
    fake.route(PRICE_AND_INVENTORY, () => jsonResponse({ batchRequestId: "b" }));
    await client.products.updatePriceAndInventory([]);
    expect(JSON.stringify(requests[0]?.body)).toBe('{"items":[]}');
  });

  it("accepts 1000 items, equal prices, stock 0 and 20000, and rejects 1001", async () => {
    const { fake, client, requests } = make();
    fake.route(PRICE_AND_INVENTORY, () => jsonResponse({ batchRequestId: "b" }));
    const make1 = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        barcode: `B${i}`,
        quantity: i % 2 ? 0 : 20_000,
        listPrice: 10,
        salePrice: 10,
      }));
    await expect(client.products.updatePriceAndInventory(make1(1000))).resolves.toBeDefined();
    const error = (await client.products
      .updatePriceAndInventory(make1(1001))
      .catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(TrendyolRequestError);
    expect(error.message).toBe("`items` must hold at most 1000 entries");
    expect(requests).toHaveLength(1);
  });

  it("is paced by the inventory-price-write group", async () => {
    const { fake, client } = make({
      pacing: { groups: { "inventory-price-write": { limit: 1 } } },
    });
    fake.route(PRICE_AND_INVENTORY, () => jsonResponse({ batchRequestId: "b" }));
    await client.products.updatePriceAndInventory([{ barcode: "A", quantity: 1 }]);
    await client.products.updatePriceAndInventory([{ barcode: "A", quantity: 2 }]);
    expect(gaps(fake)).toEqual([60_000]);
  });

  it("throws on a body without a batch id, and does not retry a 5xx", async () => {
    const empty = make();
    empty.fake.route(PRICE_AND_INVENTORY, () => jsonResponse({}));
    await expect(
      empty.client.products.updatePriceAndInventory([{ barcode: "A", quantity: 1 }]),
    ).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
    const down = make();
    down.fake.route(PRICE_AND_INVENTORY, () => status(500, limitError));
    await expect(
      down.client.products.updatePriceAndInventory([{ barcode: "A", quantity: 1 }]),
    ).rejects.toBeInstanceOf(TrendyolApiError);
    expect(down.requests).toHaveLength(1);
  });
});

describe("products.getBatchRequestResult", () => {
  it("reads one batch and returns failed items as data", async () => {
    const { fake, client, requests } = make();
    fake.route(BATCH_RESULT, () => jsonResponse(batchResult()));
    const result = await client.products.getBatchRequestResult("batch-1");
    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url.href).toBe(
      "https://apigw.trendyol.com/integration/product/sellers/12345/products/batch-requests/batch-1",
    );
    expect(result).toMatchObject({ status: "COMPLETED", itemCount: 2, failedItemCount: 1 });
    expect(result.items[1]).toMatchObject({
      status: "FAILED",
      failureReasons: ["Barcode not found"],
    });
  });

  it("parses leniently: null and absent fields, unknown enum values", async () => {
    const { fake, client } = make();
    fake.route(BATCH_RESULT, () =>
      jsonResponse({
        batchRequestId: "b",
        status: "SOMETHING_NEW",
        items: null,
        failureReasons: 1,
      }),
    );
    const result = await client.products.getBatchRequestResult("b");
    expect(result).toMatchObject({ batchRequestId: "b", status: "SOMETHING_NEW", items: [] });
  });

  it("rejects ids that are not a safe path segment and encodes the rest", async () => {
    const { fake, client, requests } = make();
    fake.route(BATCH_RESULT, () => jsonResponse([]));
    for (const id of ["", "..", "."]) {
      await expect(client.products.getBatchRequestResult(id)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(0);
    // The `[]` body is not a valid result; only the encoded request matters here.
    await client.products.getBatchRequestResult("a/b").catch(() => undefined);
    expect(requests[0]?.url.href.endsWith("/batch-requests/a%2Fb")).toBe(true);
  });
});

describe("products.waitForBatch", () => {
  it("polls until the top-level status is COMPLETED", async () => {
    const { fake, client, requests } = make();
    fake.route(BATCH_RESULT, [
      jsonResponse(batchResult({ status: "IN_PROGRESS" })),
      jsonResponse(batchResult({ status: "IN_PROGRESS" })),
      jsonResponse(batchResult({ status: "COMPLETED" })),
    ]);
    const result = await client.products.waitForBatch("batch-1", { intervalMs: 500 });
    expect(result.status).toBe("COMPLETED");
    expect(requests).toHaveLength(3);
    expect(gaps(fake)).toEqual([500, 500]);
  });

  it("treats a batch with no top-level status as done once every item has a final status (seen on stage)", async () => {
    const { fake, client, requests } = make();
    fake.route(BATCH_RESULT, () => jsonResponse(batchResultWithoutStatus()));
    const result = await client.products.waitForBatch("batch-1");
    expect(result.status).toBeUndefined();
    expect(requests).toHaveLength(1);
  });

  it("keeps polling a status-less batch whose items are missing or still running", async () => {
    const base = batchResultWithoutStatus();
    const { fake, client, requests } = make();
    fake.route(BATCH_RESULT, [
      jsonResponse(batchResultPending),
      jsonResponse({ ...base, items: [] }),
      jsonResponse({
        ...base,
        items: [{ status: "IN_PROGRESS", failureReasons: [] }, base.items[0]],
      }),
      jsonResponse(base),
    ]);
    await client.products.waitForBatch("batch-1", { intervalMs: 10 });
    expect(requests).toHaveLength(4);
  });

  it("resolves a completed batch with failed items without throwing", async () => {
    const { fake, client } = make();
    fake.route(BATCH_RESULT, () => jsonResponse(batchResult()));
    const result = await client.products.waitForBatch("batch-1");
    expect(result.failedItemCount).toBe(1);
  });

  it("throws a timeout error once timeoutMs has passed", async () => {
    const { fake, client, requests } = make();
    fake.route(BATCH_RESULT, () => jsonResponse(batchResult({ status: "IN_PROGRESS" })));
    await expect(
      client.products.waitForBatch("b", { intervalMs: 400, timeoutMs: 1000 }),
    ).rejects.toBeInstanceOf(TrendyolTimeoutError);
    expect(requests.length).toBeLessThanOrEqual(4);
  });

  it("stops when the signal aborts and validates its options", async () => {
    const controller = new AbortController();
    const { fake, client, requests } = make();
    fake.route(BATCH_RESULT, () => {
      controller.abort();
      return jsonResponse(batchResult({ status: "IN_PROGRESS" }));
    });
    await expect(
      client.products.waitForBatch("b", { signal: controller.signal }),
    ).rejects.toBeDefined();
    expect(requests).toHaveLength(1);
    for (const options of [{ intervalMs: 0 }, { timeoutMs: 0 }, { intervalMs: Number.NaN }]) {
      await expect(client.products.waitForBatch("b", options)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
  });
});

describe("lost responses (kind decides outcomeUnknown)", () => {
  /** Every request on `route` hangs until the client's own timeout aborts it. */
  const timingOut = (route: string) => {
    const { fake, client } = make({ timeoutMs: 5 });
    fake.route(route, () => hang());
    return client;
  };

  it("does not flag a timed-out getBuyboxInformation: a POST that only reads", async () => {
    const client = timingOut(BUYBOX);
    const error = await client.products.getBuyboxInformation(["A"]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolTimeoutError);
    expect((error as TrendyolTimeoutError).outcomeUnknown).toBe(false);
  });

  it("flags a timed-out write", async () => {
    const client = timingOut(PRICE_AND_INVENTORY);
    const error = await client.products
      .updatePriceAndInventory([{ barcode: "A", quantity: 1 }])
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolTimeoutError);
    expect((error as TrendyolTimeoutError).outcomeUnknown).toBe(true);
  });
});

describe("products.getBuyboxInformation", () => {
  it("posts the barcodes and returns the buybox entries", async () => {
    const { fake, client, requests } = make();
    fake.route(BUYBOX, () => jsonResponse(buyboxResponse));
    const result = await client.products.getBuyboxInformation(["A", "B"]);
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.href).toBe(
      "https://apigw.trendyol.com/integration/product/sellers/12345/products/buybox-information",
    );
    expect(JSON.stringify(requests[0]?.body)).toBe('{"barcodes":["A","B"]}');
    expect(result).toEqual([
      { barcode: "A", buyboxOrder: 1, buyboxPrice: 99.9, hasMultipleSeller: true },
      {
        barcode: "B",
        buyboxOrder: undefined,
        buyboxPrice: undefined,
        hasMultipleSeller: undefined,
      },
    ]);
  });

  it("accepts 10 barcodes, rejects 11 and blank ones before sending", async () => {
    const { fake, client, requests } = make();
    fake.route(BUYBOX, () => jsonResponse({ buyboxInfo: [] }));
    const ten = Array.from({ length: 10 }, (_, i) => `B${i}`);
    await expect(client.products.getBuyboxInformation(ten)).resolves.toEqual([]);
    await expect(client.products.getBuyboxInformation([])).resolves.toEqual([]);
    const error = (await client.products
      .getBuyboxInformation([...ten, "B10"])
      .catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(TrendyolRequestError);
    expect(error.message).toBe("`barcodes` must hold at most 10 entries");
    for (const barcodes of [[""], "A"]) {
      await expect(client.products.getBuyboxInformation(barcodes as never)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(2);
    expect((requests[0]?.body as { barcodes: string[] } | undefined)?.barcodes).toHaveLength(10);
  });

  it("treats a missing buyboxInfo as empty", async () => {
    const { fake, client } = make();
    fake.route(BUYBOX, () => jsonResponse({}));
    await expect(client.products.getBuyboxInformation(["A"])).resolves.toEqual([]);
  });
});

describe("against sanitized stage captures", () => {
  // The fake serves the captured polls of a batch in order, so the in-between states (empty or partial
  // `items`) are real.
  function must<T>(value: T | undefined): T {
    if (value === undefined) throw new Error("capture not found");
    return value;
  }

  it("parses every captured poll leniently", async () => {
    for (const { parentId, pages } of batchResultCaptures) {
      const { client } = make();
      for (const _page of pages) {
        const result = await client.products.getBatchRequestResult(String(parentId));
        expect(result.batchRequestId).toBe(parentId);
        expect(Array.isArray(result.items)).toBe(true);
      }
    }
  });

  it("waits through the partial states of a captured batch and ends on the full result", async () => {
    const batch = must(
      batchResultCaptures.find((c) => c.pages.some((p) => (p.itemCount ?? 0) === 3)),
    );
    const { client, requests } = make();
    const result = await client.products.waitForBatch(String(batch.parentId), { intervalMs: 1 });
    expect(requests).toHaveLength(batch.pages.length);
    expect(result.status).toBeUndefined();
    expect(result.itemCount).toBe(3);
    expect(result.failedItemCount).toBe(1);
    expect(result.items).toHaveLength(3);
    expect(result.items.filter((i) => i.status === "FAILED")).toHaveLength(1);
    // Result items are matched by barcode: the failed one is not last.
    const failed = result.items.find((i) => i.status === "FAILED");
    expect(failed?.requestItem?.barcode).toBe("BC-0003");
  });

  it("finishes the captured single-item batch and never earlier than its last poll", async () => {
    const batch = must(
      batchResultCaptures.find(
        (c) => c.pages.every((p) => (p.itemCount ?? 1) <= 1) && c.pages.length > 1,
      ),
    );
    const { client, requests } = make();
    const result = await client.products.waitForBatch(String(batch.parentId), { intervalMs: 1 });
    expect(result.items).toHaveLength(1);
    expect(requests).toHaveLength(batch.pages.length);
  });

  it("returns an unknown batch id as an empty result, as stage does", async () => {
    const unknown = must(batchResultCaptures.find((c) => c.pages.length === 1));
    const { client } = make();
    const result = await client.products.getBatchRequestResult(String(unknown.parentId));
    expect(result.items).toEqual([]);
    expect(result.status).toBeUndefined();
  });

  it("reads the captured buybox answer", async () => {
    const capture = buyboxCaptures[0];
    const { fake, client } = make();
    fake.route(BUYBOX, () => jsonResponse(capture?.pages[0]));
    const result = await client.products.getBuyboxInformation(["BC-0001", "BC-0002"]);
    expect(result.map((r) => r.barcode)).toEqual(["BC-0001", "BC-0002"]);
    expect(result.every((r) => typeof r.buyboxPrice === "number")).toBe(true);
  });
});
