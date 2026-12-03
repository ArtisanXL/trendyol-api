import { describe, expect, it } from "vitest";
import {
  TrendyolApiError,
  TrendyolClient,
  TrendyolMalformedResponseError,
  TrendyolRequestError,
  TrendyolTimeoutError,
} from "../src/index.ts";
import { createRecordingFetch } from "../src/testing.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function make(
  respond?: Parameters<typeof createRecordingFetch>[0],
  options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {},
) {
  const recorder = createRecordingFetch(respond);
  const sleeps: number[] = [];
  let clock = 0;
  const client = new TrendyolClient({
    sellerId: 12345,
    apiKey: "key",
    apiSecret: "secret",
    fetch: recorder.fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    now: () => clock,
    random: () => 0,
    ...options,
  });
  return { client, sleeps, ...recorder };
}

describe("products.updatePriceAndInventory", () => {
  it("posts the items to the inventory prefix and returns the batch id", async () => {
    const { client, requests } = make(() => json({ batchRequestId: "batch-1" }));
    const items = [{ barcode: "A-1", quantity: 5, salePrice: 90, listPrice: 100 }];
    await expect(client.products.updatePriceAndInventory(items)).resolves.toEqual({
      batchRequestId: "batch-1",
    });
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: "https://apigw.trendyol.com/integration/inventory/sellers/12345/products/price-and-inventory",
      body: JSON.stringify({ items }),
    });
  });

  it("sends only the documented fields", async () => {
    const { client, requests } = make(() => json({ batchRequestId: "b" }));
    await client.products.updatePriceAndInventory([
      { barcode: "A", quantity: 1, extra: "x" } as never,
    ]);
    expect(requests[0]?.body).toBe('{"items":[{"barcode":"A","quantity":1}]}');
  });

  it("rejects invalid input before sending anything", async () => {
    const { client, requests } = make();
    const bad: unknown[] = [
      "A",
      Array.from({ length: 1001 }, (_, i) => ({ barcode: `B${i}`, quantity: 1 })),
      [{ barcode: "", quantity: 1 }],
      [{ barcode: "A", quantity: 1.5 }],
      [{ barcode: "A", quantity: 20_001 }],
      [{ barcode: "A", salePrice: Number.NaN }],
      [{ barcode: "A", listPrice: "10" }],
      [{ barcode: "A", listPrice: 80, salePrice: 90 }],
    ];
    for (const items of bad) {
      await expect(client.products.updatePriceAndInventory(items as never)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(0);
  });

  it("sends an empty list as is, like Trendyol accepts it", async () => {
    const { client, requests } = make(() => json({ batchRequestId: "b" }));
    await client.products.updatePriceAndInventory([]);
    expect(requests[0]?.body).toBe('{"items":[]}');
  });

  it("accepts the boundaries: 1000 items, equal prices, stock 0 and 20000", async () => {
    const { client } = make(() => json({ batchRequestId: "b" }));
    const items = Array.from({ length: 1000 }, (_, i) => ({
      barcode: `B${i}`,
      quantity: i % 2 ? 0 : 20_000,
      listPrice: 10,
      salePrice: 10,
    }));
    await expect(client.products.updatePriceAndInventory(items)).resolves.toBeDefined();
  });

  it("is paced by the inventory-price-write group", async () => {
    const { client, sleeps } = make(() => json({ batchRequestId: "b" }), {
      pacing: { groups: { "inventory-price-write": { limit: 1 } } },
    });
    await client.products.updatePriceAndInventory([{ barcode: "A", quantity: 1 }]);
    await client.products.updatePriceAndInventory([{ barcode: "A", quantity: 2 }]);
    expect(sleeps).toEqual([60_000]);
  });

  it("throws on a body without a batch id, and does not retry a 5xx", async () => {
    const empty = make(() => json({}));
    await expect(
      empty.client.products.updatePriceAndInventory([{ barcode: "A", quantity: 1 }]),
    ).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
    const down = make(() => json({}, 500));
    await expect(
      down.client.products.updatePriceAndInventory([{ barcode: "A", quantity: 1 }]),
    ).rejects.toBeInstanceOf(TrendyolApiError);
    expect(down.requests).toHaveLength(1);
  });
});

const batch = (over: Record<string, unknown> = {}) => ({
  batchRequestId: "batch-1",
  status: "COMPLETED",
  creationDate: 1_700_000_000_000,
  lastModification: 1_700_000_001_000,
  sourceType: "API",
  itemCount: 2,
  failedItemCount: 1,
  batchRequestType: "ProductInventoryUpdate",
  items: [
    { requestItem: { barcode: "A", quantity: 1 }, status: "SUCCESS", failureReasons: [] },
    {
      requestItem: { barcode: "B", quantity: 1 },
      status: "FAILED",
      failureReasons: ["Barcode not found"],
    },
  ],
  ...over,
});

describe("products.getBatchRequestResult", () => {
  it("reads one batch and returns failed items as data", async () => {
    const { client, requests } = make(() => json(batch()));
    const result = await client.products.getBatchRequestResult("batch-1");
    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url).toBe(
      "https://apigw.trendyol.com/integration/product/sellers/12345/products/batch-requests/batch-1",
    );
    expect(result).toMatchObject({ status: "COMPLETED", itemCount: 2, failedItemCount: 1 });
    expect(result.items[1]).toMatchObject({
      status: "FAILED",
      failureReasons: ["Barcode not found"],
    });
  });

  it("parses leniently: null and absent fields, unknown enum values", async () => {
    const { client } = make(() =>
      json({ batchRequestId: "b", status: "SOMETHING_NEW", items: null, failureReasons: 1 }),
    );
    const result = await client.products.getBatchRequestResult("b");
    expect(result).toMatchObject({ batchRequestId: "b", status: "SOMETHING_NEW", items: [] });
  });

  it("rejects ids that are not a safe path segment, and malformed bodies", async () => {
    const { client, requests } = make(() => json([]));
    for (const id of ["", "..", "."]) {
      await expect(client.products.getBatchRequestResult(id)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(0);
    await expect(client.products.getBatchRequestResult("a/b")).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
    expect(requests[0]?.url.endsWith("/batch-requests/a%2Fb")).toBe(true);
  });
});

describe("products.waitForBatch", () => {
  it("polls until the top-level status is COMPLETED", async () => {
    const { client, requests, sleeps } = make((_r, i) =>
      json(batch({ status: i < 2 ? "IN_PROGRESS" : "COMPLETED" })),
    );
    const result = await client.products.waitForBatch("batch-1", { intervalMs: 500 });
    expect(result.status).toBe("COMPLETED");
    expect(requests).toHaveLength(3);
    expect(sleeps).toEqual([500, 500]);
  });

  it("treats a batch with no top-level status as done once every item has a final status (seen on stage)", async () => {
    const { status: _status, ...noStatus } = batch();
    const { client, requests } = make(() => json(noStatus));
    const result = await client.products.waitForBatch("batch-1");
    expect(result.status).toBeUndefined();
    expect(requests).toHaveLength(1);
  });

  it("keeps polling a status-less batch whose items are missing or still running", async () => {
    const { status: _status, ...base } = batch();
    const pending = [
      { ...base, items: [] },
      { ...base, items: [{ status: "IN_PROGRESS", failureReasons: [] }, base.items[0]] },
    ];
    const { client, requests } = make((_r, i) => json(pending[i] ?? base));
    await client.products.waitForBatch("batch-1", { intervalMs: 10 });
    expect(requests).toHaveLength(3);
  });

  it("resolves a completed batch with failed items without throwing", async () => {
    const { client } = make(() => json(batch()));
    const result = await client.products.waitForBatch("batch-1");
    expect(result.failedItemCount).toBe(1);
  });

  it("throws a timeout error once timeoutMs has passed", async () => {
    const { client, requests } = make(() => json(batch({ status: "IN_PROGRESS" })));
    await expect(
      client.products.waitForBatch("b", { intervalMs: 400, timeoutMs: 1000 }),
    ).rejects.toBeInstanceOf(TrendyolTimeoutError);
    expect(requests.length).toBeLessThanOrEqual(4);
  });

  it("stops when the signal aborts and validates its options", async () => {
    const controller = new AbortController();
    const { client, requests } = make(() => {
      controller.abort();
      return json(batch({ status: "IN_PROGRESS" }));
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

describe("products.getBuyboxInformation", () => {
  it("posts the barcodes and returns the buybox entries", async () => {
    const { client, requests } = make(() =>
      json({
        buyboxInfo: [
          { barcode: "A", buyboxOrder: 1, buyboxPrice: 99.9, hasMultipleSeller: true },
          { barcode: "B", buyboxOrder: null, buyboxPrice: null },
        ],
      }),
    );
    const result = await client.products.getBuyboxInformation(["A", "B"]);
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: "https://apigw.trendyol.com/integration/product/sellers/12345/products/buybox-information",
      body: '{"barcodes":["A","B"]}',
    });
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

  it("allows 0 or 10 barcodes and rejects 11 or blank ones before sending", async () => {
    const { client, requests } = make(() => json({ buyboxInfo: [] }));
    const ten = Array.from({ length: 10 }, (_, i) => `B${i}`);
    await expect(client.products.getBuyboxInformation(ten)).resolves.toEqual([]);
    await expect(client.products.getBuyboxInformation([])).resolves.toEqual([]);
    for (const barcodes of [[...ten, "X"], [""], "A"]) {
      await expect(client.products.getBuyboxInformation(barcodes as never)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(2);
  });

  it("treats a missing buyboxInfo as empty and a non-object body as malformed", async () => {
    const a = make(() => json({}));
    await expect(a.client.products.getBuyboxInformation(["A"])).resolves.toEqual([]);
    const b = make(() => json("nope"));
    await expect(b.client.products.getBuyboxInformation(["A"])).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });
});
