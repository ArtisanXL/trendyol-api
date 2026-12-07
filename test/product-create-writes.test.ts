import { describe, expect, it } from "vitest";
import {
  PRODUCT_BARCODE_MAX_LENGTH,
  PRODUCT_IMAGES_MAX,
  PRODUCT_TITLE_MAX_LENGTH,
  PRODUCT_WRITE_MAX_ITEMS,
  TrendyolApiError,
  TrendyolClient,
  TrendyolMalformedResponseError,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRequestError,
  TrendyolTimeoutError,
} from "../src/index.ts";
import { createRecordingFetch } from "../src/testing.ts";
import {
  stageBusinessError,
  stageContentUpdateDone,
  stageCreateCompletedWithoutItems,
  stageCreateDone,
  stageCreateInProgress,
  stageCreateOneFailed,
  stageDeliveryUpdateDone,
  stageImageLimitError,
  stageMissingAttributesError,
  stageUnapprovedUpdateDone,
  stageUnapprovedUpdateFailed,
  stageUpdateAudits,
  stageUpdateAuditsEmpty,
  stageVariantUpdateDone,
} from "./fixtures/live/product-create-writes.ts";
import { auditPage, createItem } from "./fixtures/product-create-writes.ts";
import { batchAccepted } from "./fixtures/product-writes.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function make(
  respond?: Parameters<typeof createRecordingFetch>[0],
  options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {},
) {
  const recorder = createRecordingFetch(respond);
  let clock = 0;
  const sleeps: number[] = [];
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

const base = "https://apigw.trendyol.com/integration/product/sellers/12345";

const writes = [
  ["createProducts", "v2/products", { ...createItem }],
  ["updateUnapprovedProducts", "products/unapproved-bulk-update", { barcode: "BC-1", title: "T" }],
  ["updateContentBulk", "products/content-bulk-update", { contentId: 5001, title: "T" }],
  ["updateVariantBulk", "products/variant-bulk-update", { barcode: "BC-1", stockCode: "S" }],
  [
    "updateDeliveryInfoBulk",
    "products/delivery-info-bulk-update",
    { barcode: "BC-1", deliveryOptions: { deliveryDuration: 3 } },
  ],
] as const;

describe.each(writes)("products.%s", (method, path, item) => {
  const call = (client: TrendyolClient, items: unknown, options?: object) =>
    (client.products[method] as (items: unknown, options?: object) => Promise<unknown>).call(
      client.products,
      items,
      options,
    );

  it("posts the items and returns the batch id", async () => {
    const { client, requests } = make(() => json(batchAccepted));
    await expect(call(client, [item])).resolves.toEqual({ batchRequestId: "batch-1" });
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: `${base}/${path}`,
      body: JSON.stringify({ items: [item] }),
    });
  });

  it("merges `extra` into the item, typed fields win a clash, unknown keys outside `extra` are dropped", async () => {
    const { client, requests } = make(() => json(batchAccepted));
    const clash = Object.fromEntries(Object.keys(item).map((key) => [key, "from-extra"]));
    await call(client, [
      { ...item, extra: { origin: "TR", ...clash } },
      { ...item, stray: 1 },
    ]);
    const sent = JSON.parse(String(requests[0]?.body)).items;
    expect(sent[0]).toEqual({ origin: "TR", ...item });
    expect(sent[1]).toEqual(item);
  });

  it("is not retried on 5xx and marks network failures and timeouts as outcomeUnknown", async () => {
    for (const status of [500, 502, 504]) {
      const { client, requests } = make(() => json({}, status));
      await expect(call(client, [item])).rejects.toBeInstanceOf(TrendyolApiError);
      expect(requests).toHaveLength(1);
    }
    const network = make(() => {
      throw new TypeError("socket hang up");
    });
    const error = await call(network.client, [item]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolNetworkError);
    expect(error).toMatchObject({ outcomeUnknown: true });
    expect(network.requests).toHaveLength(1);

    const timeout = make(() => {
      throw new DOMException("timed out", "TimeoutError");
    });
    const timeoutError = await call(timeout.client, [item]).catch((e: unknown) => e);
    expect(timeoutError).toMatchObject({ outcomeUnknown: true });
    expect(timeout.requests).toHaveLength(1);
  });

  it("retries 429 with an identical body, and not with retry: false", async () => {
    const limited = () => new Response("{}", { status: 429 });
    const retried = make((_r, i) => (i === 0 ? limited() : json(batchAccepted)));
    await call(retried.client, [item]);
    expect(retried.requests).toHaveLength(2);
    expect(retried.requests[1]?.body).toBe(retried.requests[0]?.body);

    const off = make(limited);
    await expect(call(off.client, [item], { retry: false })).rejects.toBeInstanceOf(
      TrendyolRateLimitError,
    );
    expect(off.requests).toHaveLength(1);
  });

  it("is paced by the product-write group", async () => {
    const { client, sleeps } = make(() => json(batchAccepted), {
      pacing: { groups: { "product-write": { limit: 1 } } },
    });
    await call(client, [item]);
    await call(client, [item]);
    expect(sleeps).toEqual([60_000]);
  });

  it("accepts exactly 1000 items and refuses 1001 before sending", async () => {
    const { client, requests } = make(() => json(batchAccepted));
    await call(
      client,
      Array.from({ length: PRODUCT_WRITE_MAX_ITEMS }, () => item),
    );
    expect(requests).toHaveLength(1);
    await expect(
      call(
        client,
        Array.from({ length: PRODUCT_WRITE_MAX_ITEMS + 1 }, () => item),
      ),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(1);
  });

  it("rejects malformed input before sending", async () => {
    const { client, requests } = make();
    const bad: unknown[] = ["x", [null], [[]], [{ ...item, extra: "x" }]];
    for (const items of bad) {
      await expect(call(client, items)).rejects.toBeInstanceOf(TrendyolRequestError);
    }
    expect(requests).toHaveLength(0);
  });

  // The seam test covers "schema rejects the body"; this pins that each batch declaration wires the
  // strict batch-id schema (an answer without a batch id is not a success).
  it("throws a malformed-response error when the answer has no batch id", async () => {
    const { client } = make(() => json({}));
    await expect(call(client, [item])).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
  });

  it("surfaces a 400 with Trendyol's error body", async () => {
    const { client } = make(() => json(stageBusinessError, 400));
    const error = await call(client, [item]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect(error).toMatchObject({ status: 400 });
  });
});

describe("documented hard limits", () => {
  it("checks barcode and title lengths on create and unapproved update", async () => {
    const { client, requests } = make(() => json(batchAccepted));
    const longBarcode = "B".repeat(PRODUCT_BARCODE_MAX_LENGTH + 1);
    const longTitle = "T".repeat(PRODUCT_TITLE_MAX_LENGTH + 1);
    for (const method of ["createProducts", "updateUnapprovedProducts"] as const) {
      await expect(
        client.products[method]([{ ...createItem, barcode: longBarcode }]),
      ).rejects.toBeInstanceOf(TrendyolRequestError);
      await expect(
        client.products[method]([{ ...createItem, title: longTitle }]),
      ).rejects.toBeInstanceOf(TrendyolRequestError);
    }
    expect(requests).toHaveLength(0);
    await client.products.createProducts([
      {
        ...createItem,
        barcode: "B".repeat(PRODUCT_BARCODE_MAX_LENGTH),
        title: "T".repeat(PRODUCT_TITLE_MAX_LENGTH),
      },
    ]);
    expect(requests).toHaveLength(1);
  });

  it("checks the image count on create, unapproved update and content update", async () => {
    const { client, requests } = make(() => json(batchAccepted));
    const images = (n: number) => Array.from({ length: n }, (_, i) => ({ url: `https://x/${i}` }));
    await expect(
      client.products.createProducts([{ ...createItem, images: images(PRODUCT_IMAGES_MAX + 1) }]),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(
      client.products.updateUnapprovedProducts([
        { barcode: "A", images: images(PRODUCT_IMAGES_MAX + 1) },
      ]),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(
      client.products.updateContentBulk([{ contentId: 1, images: images(PRODUCT_IMAGES_MAX + 1) }]),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(0);
    await client.products.updateContentBulk([{ contentId: 1, images: images(PRODUCT_IMAGES_MAX) }]);
    expect(requests).toHaveLength(1);
  });

  it("requires a barcode, or a positive whole contentId", async () => {
    const { client, requests } = make();
    await expect(client.products.updateVariantBulk([{ barcode: "" }])).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    await expect(
      client.products.updateDeliveryInfoBulk([{ deliveryOptions: {} } as never]),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    for (const contentId of [0, 1.5, "7", undefined]) {
      await expect(
        client.products.updateContentBulk([{ contentId } as never]),
      ).rejects.toBeInstanceOf(TrendyolRequestError);
    }
    expect(requests).toHaveLength(0);
  });
});

describe("unapproved update null semantics", () => {
  it("sends null to delete a stored value and omits undefined fields", async () => {
    const { client, requests } = make(() => json(batchAccepted));
    await client.products.updateUnapprovedProducts([
      {
        barcode: "A",
        lotNumber: null,
        locationBasedDelivery: null,
        ...({ title: undefined } as object),
      },
    ]);
    expect(requests[0]?.body).toBe(
      '{"items":[{"barcode":"A","locationBasedDelivery":null,"lotNumber":null}]}',
    );
  });
});

describe("write errors seen on stage", () => {
  it("surfaces the 500 of a body without attributes as an API error", async () => {
    const { client } = make(() => json(stageMissingAttributesError, 500));
    await expect(client.products.createProducts([createItem])).rejects.toMatchObject({
      status: 500,
    });
  });

  it("surfaces the 400 for more than 8 images", async () => {
    const { client } = make(() => json(stageImageLimitError, 400));
    await expect(client.products.updateContentBulk([{ contentId: 1 }])).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe("batch results of the new writes (stage captures)", () => {
  const cases = [
    ["create", stageCreateDone, "ProductV2OnBoarding", 0],
    ["create with a failed item", stageCreateOneFailed, "ProductV2OnBoarding", 1],
    ["unapproved update", stageUnapprovedUpdateDone, "ProductUpdate", 0],
    ["rejected unapproved update", stageUnapprovedUpdateFailed, "ProductUpdate", 1],
    ["content update", stageContentUpdateDone, "ApprovedProductContentUpdate", 0],
    ["variant update", stageVariantUpdateDone, "ApprovedProductVariantUpdate", 0],
    ["delivery update", stageDeliveryUpdateDone, "ProductDeliveryOptionUpdate", 0],
  ] as const;

  it.each(cases)("parses the %s batch", async (_name, capture, type, failed) => {
    const { client } = make(() => json(capture));
    const result = await client.products.getBatchRequestResult("b");
    expect(result).toMatchObject({ batchRequestType: type, failedItemCount: failed });
    expect(result.items).toHaveLength(result.itemCount ?? -1);
    expect(result.items.filter((i) => i.status === "FAILED")).toHaveLength(failed);
    for (const item of result.items) expect(typeof item.requestItem).toBe("object");
  });

  it("keeps polling while a COMPLETED batch still lists no items", async () => {
    const answers = [
      stageCreateInProgress,
      stageCreateCompletedWithoutItems,
      stageCreateCompletedWithoutItems,
      stageCreateDone,
    ];
    const { client, requests } = make(() => json(answers.shift()));
    const result = await client.products.waitForBatch("b", { intervalMs: 10, timeoutMs: 1000 });
    expect(requests).toHaveLength(4);
    expect(result.items).toHaveLength(1);
  });
});

describe("products.getUpdateAudits", () => {
  it("reads one page with the documented query and headers", async () => {
    const { client, requests } = make(() => json(auditPage));
    const page = await client.products.getUpdateAudits(5001, {
      page: 1,
      size: 10,
      status: "FAIL",
      storefrontCode: "TR",
      acceptLanguage: "tr",
    });
    expect(requests[0]).toMatchObject({
      method: "GET",
      url: `${base}/products/5001/update-audits?page=1&size=10&status=FAIL`,
    });
    expect(requests[0]?.headers).toMatchObject({ storefrontcode: "TR", "accept-language": "tr" });
    expect(page.content[0]?.updates).toHaveLength(2);
    expect(page.content[0]?.updates[1]?.rejectReasons[0]).toMatchObject({ type: "IMAGE" });
  });

  it("sends no optional query or header when none is given", async () => {
    const { client, requests } = make(() => json(auditPage));
    await client.products.getUpdateAudits(5001);
    expect(requests[0]?.url).toBe(`${base}/products/5001/update-audits`);
    expect(requests[0]?.headers).not.toHaveProperty("storefrontcode");
  });

  it("parses the stage capture: ISO dates, 1-based page, unknown fields dropped", async () => {
    const { client } = make(() => json(stageUpdateAudits));
    const page = await client.products.getUpdateAudits(5001);
    expect(page).toMatchObject({ page: 1, totalPage: 1 });
    const update = page.content[0]?.updates[0];
    expect(update).toMatchObject({ type: "TITLE", status: "FAIL" });
    expect(update?.completedDate).toBe("2024-12-05T16:05:42.485293495Z");
    expect(update).not.toHaveProperty("changedTitle");
    expect(page.content[0]?.contentId).toBe("5001");
  });

  it("parses an empty page and null lists leniently", async () => {
    const { client } = make(() => json(stageUpdateAuditsEmpty));
    await expect(client.products.getUpdateAudits(5001)).resolves.toMatchObject({ content: [] });
    const lenient = make(() =>
      json({ content: [{ barcode: null, updates: [{ type: "NEW_KIND", rejectReasons: null }] }] }),
    );
    const page = await lenient.client.products.getUpdateAudits(5001);
    expect(page.content[0]?.updates[0]).toMatchObject({ type: "NEW_KIND", rejectReasons: [] });
  });

  it("validates ids and paging before sending, and rejects a body that is not an object", async () => {
    const { client, requests } = make(() => json("nope"));
    for (const id of [0, -1, 1.5, "../x"]) {
      await expect(client.products.getUpdateAudits(id as never)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    await expect(client.products.getUpdateAudits(1, { page: -1 })).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    await expect(client.products.getUpdateAudits(1, { size: 1.5 })).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
    await expect(client.products.getUpdateAudits(1)).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });
});

describe("retry option and pacing of the stock/price and buybox writes", () => {
  const limited = () => new Response("{}", { status: 429 });
  const calls = [
    [
      "updatePriceAndInventory",
      (c: TrendyolClient, o: object) =>
        c.products.updatePriceAndInventory([{ barcode: "A", quantity: 1 }], o),
    ],
    [
      "getBuyboxInformation",
      (c: TrendyolClient, o: object) => c.products.getBuyboxInformation(["A"], o),
    ],
  ] as const;

  it.each(calls)("%s accepts retry: false", async (_name, run) => {
    const { client, requests } = make(limited);
    await expect(run(client, { retry: false })).rejects.toBeInstanceOf(TrendyolRateLimitError);
    expect(requests).toHaveLength(1);
  });
});

describe("limits of the other text fields and of merged `extra`", () => {
  const limits = [
    ["productMainId", 40],
    ["stockCode", 100],
    ["description", 30_000],
    ["lotNumber", 100],
  ] as const;

  it.each(limits)("%s is capped on create and unapproved update", async (key, max) => {
    const { client, requests } = make(() => json(batchAccepted));
    for (const method of ["createProducts", "updateUnapprovedProducts"] as const) {
      await expect(
        client.products[method]([{ ...createItem, [key]: "x".repeat(max + 1) }]),
      ).rejects.toBeInstanceOf(TrendyolRequestError);
      await expect(
        client.products[method]([{ ...createItem, [key]: "x".repeat(max) }]),
      ).resolves.toBeDefined();
    }
    expect(requests).toHaveLength(2);
  });

  it("caps stockCode and lotNumber on variant update and description on content update", async () => {
    const { client } = make(() => json(batchAccepted));
    await expect(
      client.products.updateVariantBulk([{ barcode: "A", stockCode: "x".repeat(101) }]),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(
      client.products.updateVariantBulk([{ barcode: "A", lotNumber: "x".repeat(101) }]),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(
      client.products.updateContentBulk([{ contentId: 1, description: "x".repeat(30_001) }]),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
  });

  it("cannot be bypassed through `extra`", async () => {
    const { client, requests } = make(() => json(batchAccepted));
    const rejected: [() => Promise<unknown>][] = [
      [
        () =>
          client.products.createProducts([
            { ...createItem, title: undefined, extra: { title: "x".repeat(101) } } as never,
          ]),
      ],
      [
        () =>
          client.products.updateUnapprovedProducts([
            { barcode: "A", extra: { images: new Array(9).fill({ url: "u" }) } },
          ]),
      ],
      [() => client.products.updateVariantBulk([{ extra: { barcode: "B".repeat(41) } } as never])],
      [() => client.products.updateContentBulk([{ extra: { contentId: 0 } } as never])],
      [() => client.products.updateDeliveryInfoBulk([{ extra: { barcode: "" } } as never])],
    ];
    for (const [run] of rejected) await expect(run()).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(0);
  });

  it("rejects a null or missing barcode and non-array images, attributes and extra", async () => {
    const { client, requests } = make(() => json(batchAccepted));
    const bad: unknown[] = [
      { ...createItem, barcode: null },
      { ...createItem, barcode: undefined },
      { ...createItem, images: "x" },
      { ...createItem, images: {} },
      { ...createItem, attributes: "x" },
      { ...createItem, extra: [] },
      { ...createItem, extra: null },
    ];
    for (const item of bad) {
      await expect(client.products.createProducts([item as never])).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    await expect(
      client.products.updateContentBulk([{ contentId: 1, images: "x" } as never]),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(0);
  });

  it("names the failing item index and never a value", async () => {
    const { client } = make(() => json(batchAccepted));
    const secret = "S".repeat(101);
    const error = await client.products
      .createProducts([createItem, { ...createItem, title: secret }])
      .catch((e: unknown) => e as Error);
    expect(error).toBeInstanceOf(TrendyolRequestError);
    expect((error as Error).message).toContain("items[1]");
    expect((error as Error).message).not.toContain(secret);
  });
});

describe("waitForBatch with a COMPLETED batch that lists too few items", () => {
  const completed = (items: unknown[], itemCount: number | undefined) =>
    json({ batchRequestId: "b", status: "COMPLETED", itemCount, items });
  const item = { requestItem: {}, status: "SUCCESS", failureReasons: [] };

  it("returns the last result after 5 polls with an unchanged item count", async () => {
    const { client, requests } = make(() => completed([item], 3));
    const result = await client.products.waitForBatch("b", { intervalMs: 10, timeoutMs: 10_000 });
    expect(requests).toHaveLength(6);
    expect(result.items).toHaveLength(1);
    expect(result.itemCount).toBe(3);
  });

  it("restarts the count while items keep arriving", async () => {
    const lengths = [0, 1, 1, 1, 1, 1, 2, 3];
    const { client, requests } = make((_r, i) =>
      completed(new Array(lengths[i] ?? 3).fill(item), 3),
    );
    const result = await client.products.waitForBatch("b", { intervalMs: 10, timeoutMs: 10_000 });
    expect(result.items).toHaveLength(3);
    expect(requests).toHaveLength(8);
  });

  it("is done at once with itemCount 0 or without itemCount", async () => {
    for (const itemCount of [0, undefined]) {
      const { client, requests } = make(() => completed([], itemCount));
      await client.products.waitForBatch("b", { intervalMs: 10 });
      expect(requests).toHaveLength(1);
    }
  });

  it("still times out while the batch is IN_PROGRESS", async () => {
    const { client } = make(() => json({ batchRequestId: "b", status: "IN_PROGRESS", items: [] }));
    await expect(
      client.products.waitForBatch("b", { intervalMs: 10, timeoutMs: 50 }),
    ).rejects.toBeInstanceOf(TrendyolTimeoutError);
  });
});
