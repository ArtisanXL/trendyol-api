import { describe, expect, it } from "vitest";
import {
  TrendyolApiError,
  TrendyolClient,
  TrendyolMalformedResponseError,
  TrendyolRequestError,
  TrendyolTimeoutError,
} from "../src/index.ts";
import { batchResultCaptures, buyboxCaptures, createRecordingFetch } from "../src/testing.ts";
import {
  batchAccepted,
  batchResult,
  batchResultPending,
  batchResultWithoutStatus,
  buyboxResponse,
  limitError,
} from "./fixtures/product-writes.ts";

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
    const { client, requests } = make(() => json(batchAccepted));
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
    const { client, requests } = make(() => json({ batchRequestId: "b" }));
    await client.products.updatePriceAndInventory([{ barcode: "A", listPrice: 80, salePrice: 90 }]);
    expect(requests[0]?.body).toBe('{"items":[{"barcode":"A","salePrice":90,"listPrice":80}]}');
  });

  it("sends an empty list as is, like Trendyol accepts it", async () => {
    const { client, requests } = make(() => json({ batchRequestId: "b" }));
    await client.products.updatePriceAndInventory([]);
    expect(requests[0]?.body).toBe('{"items":[]}');
  });

  it("accepts 1000 items, equal prices, stock 0 and 20000, and rejects 1001", async () => {
    const { client, requests } = make(() => json({ batchRequestId: "b" }));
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
    const down = make(() => json(limitError, 500));
    await expect(
      down.client.products.updatePriceAndInventory([{ barcode: "A", quantity: 1 }]),
    ).rejects.toBeInstanceOf(TrendyolApiError);
    expect(down.requests).toHaveLength(1);
  });
});

describe("products.getBatchRequestResult", () => {
  it("reads one batch and returns failed items as data", async () => {
    const { client, requests } = make(() => json(batchResult()));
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
      json(batchResult({ status: i < 2 ? "IN_PROGRESS" : "COMPLETED" })),
    );
    const result = await client.products.waitForBatch("batch-1", { intervalMs: 500 });
    expect(result.status).toBe("COMPLETED");
    expect(requests).toHaveLength(3);
    expect(sleeps).toEqual([500, 500]);
  });

  it("treats a batch with no top-level status as done once every item has a final status (seen on stage)", async () => {
    const { client, requests } = make(() => json(batchResultWithoutStatus()));
    const result = await client.products.waitForBatch("batch-1");
    expect(result.status).toBeUndefined();
    expect(requests).toHaveLength(1);
  });

  it("keeps polling a status-less batch whose items are missing or still running", async () => {
    const base = batchResultWithoutStatus();
    const pending = [
      batchResultPending,
      { ...base, items: [] },
      { ...base, items: [{ status: "IN_PROGRESS", failureReasons: [] }, base.items[0]] },
    ];
    const { client, requests } = make((_r, i) => json(pending[i] ?? base));
    await client.products.waitForBatch("batch-1", { intervalMs: 10 });
    expect(requests).toHaveLength(4);
  });

  it("resolves a completed batch with failed items without throwing", async () => {
    const { client } = make(() => json(batchResult()));
    const result = await client.products.waitForBatch("batch-1");
    expect(result.failedItemCount).toBe(1);
  });

  it("throws a timeout error once timeoutMs has passed", async () => {
    const { client, requests } = make(() => json(batchResult({ status: "IN_PROGRESS" })));
    await expect(
      client.products.waitForBatch("b", { intervalMs: 400, timeoutMs: 1000 }),
    ).rejects.toBeInstanceOf(TrendyolTimeoutError);
    expect(requests.length).toBeLessThanOrEqual(4);
  });

  it("stops when the signal aborts and validates its options", async () => {
    const controller = new AbortController();
    const { client, requests } = make(() => {
      controller.abort();
      return json(batchResult({ status: "IN_PROGRESS" }));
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
  /** Never answers; rejects once the client's own timeout aborts the request. */
  const hang = ((_input: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    })) as typeof globalThis.fetch;
  const timingOut = () => make(undefined, { fetch: hang, timeoutMs: 5 }).client;

  it("does not flag a timed-out getBuyboxInformation: a POST that only reads", async () => {
    const client = timingOut();
    const error = await client.products.getBuyboxInformation(["A"]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolTimeoutError);
    expect((error as TrendyolTimeoutError).outcomeUnknown).toBe(false);
  });

  it("flags a timed-out write", async () => {
    const client = timingOut();
    const error = await client.products
      .updatePriceAndInventory([{ barcode: "A", quantity: 1 }])
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolTimeoutError);
    expect((error as TrendyolTimeoutError).outcomeUnknown).toBe(true);
  });
});

describe("products.getBuyboxInformation", () => {
  it("posts the barcodes and returns the buybox entries", async () => {
    const { client, requests } = make(() => json(buyboxResponse));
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

  it("accepts 10 barcodes, rejects 11 and blank ones before sending", async () => {
    const { client, requests } = make(() => json({ buyboxInfo: [] }));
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
    expect(JSON.parse(String(requests[0]?.body)).barcodes).toHaveLength(10);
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

describe("against sanitized stage captures", () => {
  // Replays every poll of a captured batch, so the in-between states (empty or partial `items`) are real.
  function must<T>(value: T | undefined): T {
    if (value === undefined) throw new Error("capture not found");
    return value;
  }

  function replay(polls: readonly unknown[]) {
    return make((_request, index) => json(polls[Math.min(index, polls.length - 1)]));
  }

  it("parses every captured poll leniently", async () => {
    for (const { parentId, pages } of batchResultCaptures) {
      const { client } = replay(pages);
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
    const { client, requests } = replay(batch.pages);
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
    const { client, requests } = replay(batch.pages);
    const result = await client.products.waitForBatch(String(batch.parentId), { intervalMs: 1 });
    expect(result.items).toHaveLength(1);
    expect(requests).toHaveLength(batch.pages.length);
  });

  it("returns an unknown batch id as an empty result, as stage does", async () => {
    const unknown = must(batchResultCaptures.find((c) => c.pages.length === 1));
    const { client } = replay(unknown.pages);
    const result = await client.products.getBatchRequestResult(String(unknown.parentId));
    expect(result.items).toEqual([]);
    expect(result.status).toBeUndefined();
  });

  it("reads the captured buybox answer", async () => {
    const capture = buyboxCaptures[0];
    const { client } = make(() => json(capture?.pages[0]));
    const result = await client.products.getBuyboxInformation(["BC-0001", "BC-0002"]);
    expect(result.map((r) => r.barcode)).toEqual(["BC-0001", "BC-0002"]);
    expect(result.every((r) => typeof r.buyboxPrice === "number")).toBe(true);
  });
});
