import { afterEach, describe, expect, it } from "vitest";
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
} from "../src/testing/captures/product-create-writes.ts";
import {
  createFakeTrendyol,
  type FakeTrendyol,
  hang,
  jsonResponse,
  networkError,
  type Reply,
  rateLimited,
  stageError,
  status,
} from "../src/testing.ts";
import { auditPage, createItem } from "./fixtures/product-create-writes.ts";
import { batchAccepted } from "./fixtures/product-writes.ts";

const PRODUCTS = "/product/sellers/{sellerId}";
const CREATE = `POST ${PRODUCTS}/v2/products`;
const UNAPPROVED = `POST ${PRODUCTS}/products/unapproved-bulk-update`;
const CONTENT = `POST ${PRODUCTS}/products/content-bulk-update`;
const VARIANT = `POST ${PRODUCTS}/products/variant-bulk-update`;
const DELIVERY = `POST ${PRODUCTS}/products/delivery-info-bulk-update`;
const BATCH_RESULT = `GET ${PRODUCTS}/products/batch-requests/{batchRequestId}`;
const UPDATE_AUDITS = `GET ${PRODUCTS}/products/{contentId}/update-audits`;
const PRICE_AND_INVENTORY = "POST /inventory/sellers/{sellerId}/products/price-and-inventory";
const BUYBOX = `POST ${PRODUCTS}/products/buybox-information`;
const BATCH_WRITES = [CREATE, UNAPPROVED, CONTENT, VARIANT, DELIVERY];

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

/** A fake whose `routes` always answer `reply`. */
function answering(
  routes: string | readonly string[],
  reply: Reply,
  options?: Parameters<typeof make>[0],
) {
  const made = make(options);
  for (const route of typeof routes === "string" ? [routes] : routes) {
    made.fake.route(route, () => reply);
  }
  return made;
}

/** Virtual time between successive requests. */
const gaps = (fake: FakeTrendyol) =>
  fake.requests.slice(1).map((request, i) => request.at - (fake.requests[i]?.at ?? 0));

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
  const route = `POST ${PRODUCTS}/${path}`;
  const call = (client: TrendyolClient, items: unknown, options?: object) =>
    (client.products[method] as (items: unknown, options?: object) => Promise<unknown>).call(
      client.products,
      items,
      options,
    );

  it("posts the items and returns the batch id", async () => {
    const { client, requests } = answering(route, jsonResponse(batchAccepted));
    await expect(call(client, [item])).resolves.toEqual({ batchRequestId: "batch-1" });
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.href).toBe(`${base}/${path}`);
    expect(JSON.stringify(requests[0]?.body)).toBe(JSON.stringify({ items: [item] }));
  });

  it("merges `extra` into the item, typed fields win a clash, unknown keys outside `extra` are dropped", async () => {
    const { client, requests } = answering(route, jsonResponse(batchAccepted));
    const clash = Object.fromEntries(Object.keys(item).map((key) => [key, "from-extra"]));
    await call(client, [
      { ...item, extra: { origin: "TR", ...clash } },
      { ...item, stray: 1 },
    ]);
    const sent = (requests[0]?.body as { items: unknown[] } | undefined)?.items ?? [];
    expect(sent[0]).toEqual({ origin: "TR", ...item });
    expect(sent[1]).toEqual(item);
  });

  it("is not retried on 5xx and marks network failures and timeouts as outcomeUnknown", async () => {
    for (const code of [500, 502, 504]) {
      const { client, requests } = answering(route, status(code, {}));
      await expect(call(client, [item])).rejects.toBeInstanceOf(TrendyolApiError);
      expect(requests).toHaveLength(1);
    }
    const network = answering(route, networkError("socket hang up"));
    const error = await call(network.client, [item]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolNetworkError);
    expect(error).toMatchObject({ outcomeUnknown: true });
    expect(network.requests).toHaveLength(1);

    const timeout = answering(route, hang(), { timeoutMs: 5 });
    const timeoutError = await call(timeout.client, [item]).catch((e: unknown) => e);
    expect(timeoutError).toMatchObject({ outcomeUnknown: true });
    expect(timeout.requests).toHaveLength(1);
  });

  it("retries 429 with an identical body, and not with retry: false", async () => {
    const retried = make();
    retried.fake.script(route, rateLimited(), jsonResponse(batchAccepted));
    await call(retried.client, [item]);
    expect(retried.requests).toHaveLength(2);
    expect(JSON.stringify(retried.requests[1]?.body)).toBe(
      JSON.stringify(retried.requests[0]?.body),
    );

    const off = answering(route, rateLimited());
    await expect(call(off.client, [item], { retry: false })).rejects.toBeInstanceOf(
      TrendyolRateLimitError,
    );
    expect(off.requests).toHaveLength(1);
  });

  it("is paced by the product-write group", async () => {
    const { fake, client } = answering(route, jsonResponse(batchAccepted), {
      pacing: { groups: { "product-write": { limit: 1 } } },
    });
    await call(client, [item]);
    await call(client, [item]);
    expect(gaps(fake)).toEqual([60_000]);
  });

  it("accepts exactly 1000 items and refuses 1001 before sending", async () => {
    const { client, requests } = answering(route, jsonResponse(batchAccepted));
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
    const { client } = answering(route, jsonResponse({}));
    await expect(call(client, [item])).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
  });

  it("surfaces a 400 with Trendyol's error body", async () => {
    const { client } = answering(route, stageError(stageBusinessError));
    const error = await call(client, [item]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect(error).toMatchObject({ status: 400 });
  });
});

describe("documented hard limits", () => {
  it("checks barcode and title lengths on create and unapproved update", async () => {
    const { client, requests } = answering(CREATE, jsonResponse(batchAccepted));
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
    const { client, requests } = answering(CONTENT, jsonResponse(batchAccepted));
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
    const { client, requests } = answering(UNAPPROVED, jsonResponse(batchAccepted));
    await client.products.updateUnapprovedProducts([
      {
        barcode: "A",
        lotNumber: null,
        locationBasedDelivery: null,
        ...({ title: undefined } as object),
      },
    ]);
    expect(JSON.stringify(requests[0]?.body)).toBe(
      '{"items":[{"barcode":"A","locationBasedDelivery":null,"lotNumber":null}]}',
    );
  });
});

describe("write errors seen on stage", () => {
  it("surfaces the 500 of a body without attributes as an API error", async () => {
    const { client } = answering(CREATE, stageError(stageMissingAttributesError, { status: 500 }));
    await expect(client.products.createProducts([createItem])).rejects.toMatchObject({
      status: 500,
    });
  });

  it("surfaces the 400 for more than 8 images", async () => {
    const { client } = answering(CONTENT, stageError(stageImageLimitError));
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
    const { client } = answering(BATCH_RESULT, jsonResponse(capture));
    const result = await client.products.getBatchRequestResult("b");
    expect(result).toMatchObject({ batchRequestType: type, failedItemCount: failed });
    expect(result.items).toHaveLength(result.itemCount ?? -1);
    expect(result.items.filter((i) => i.status === "FAILED")).toHaveLength(failed);
    for (const item of result.items) expect(typeof item.requestItem).toBe("object");
  });

  it("keeps polling while a COMPLETED batch still lists no items", async () => {
    const { fake, client, requests } = make();
    fake.route(
      BATCH_RESULT,
      [
        stageCreateInProgress,
        stageCreateCompletedWithoutItems,
        stageCreateCompletedWithoutItems,
        stageCreateDone,
      ].map((answer) => jsonResponse(answer)),
    );
    const result = await client.products.waitForBatch("b", { intervalMs: 10, timeoutMs: 1000 });
    expect(requests).toHaveLength(4);
    expect(result.items).toHaveLength(1);
  });
});

describe("products.getUpdateAudits", () => {
  it("reads one page with the documented query and headers", async () => {
    const { client, requests } = answering(UPDATE_AUDITS, jsonResponse(auditPage));
    const page = await client.products.getUpdateAudits(5001, {
      page: 1,
      size: 10,
      status: "FAIL",
      storefrontCode: "TR",
      acceptLanguage: "tr",
    });
    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url.href).toBe(
      `${base}/products/5001/update-audits?page=1&size=10&status=FAIL`,
    );
    expect(requests[0]?.headers).toMatchObject({ storefrontcode: "TR", "accept-language": "tr" });
    expect(page.content[0]?.updates).toHaveLength(2);
    expect(page.content[0]?.updates[1]?.rejectReasons[0]).toMatchObject({ type: "IMAGE" });
  });

  it("sends no optional query or header when none is given", async () => {
    const { client, requests } = answering(UPDATE_AUDITS, jsonResponse(auditPage));
    await client.products.getUpdateAudits(5001);
    expect(requests[0]?.url.href).toBe(`${base}/products/5001/update-audits`);
    expect(requests[0]?.headers).not.toHaveProperty("storefrontcode");
  });

  it("parses the stage capture: ISO dates, 1-based page, unknown fields dropped", async () => {
    const { client } = answering(UPDATE_AUDITS, jsonResponse(stageUpdateAudits));
    const page = await client.products.getUpdateAudits(5001);
    expect(page).toMatchObject({ page: 1, totalPage: 1 });
    const update = page.content[0]?.updates[0];
    expect(update).toMatchObject({ type: "TITLE", status: "FAIL" });
    expect(update?.completedDate).toBe("2024-12-05T16:05:42.485293495Z");
    expect(update).not.toHaveProperty("changedTitle");
    expect(page.content[0]?.contentId).toBe("5001");
  });

  it("parses an empty page and null lists leniently", async () => {
    const { client } = answering(UPDATE_AUDITS, jsonResponse(stageUpdateAuditsEmpty));
    await expect(client.products.getUpdateAudits(5001)).resolves.toMatchObject({ content: [] });
    const lenient = answering(
      UPDATE_AUDITS,
      jsonResponse({
        content: [{ barcode: null, updates: [{ type: "NEW_KIND", rejectReasons: null }] }],
      }),
    );
    const page = await lenient.client.products.getUpdateAudits(5001);
    expect(page.content[0]?.updates[0]).toMatchObject({ type: "NEW_KIND", rejectReasons: [] });
  });

  it("validates ids and paging before sending", async () => {
    const { client, requests } = make();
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
  });
});

describe("retry option and pacing of the stock/price and buybox writes", () => {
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
    const { client, requests } = answering([PRICE_AND_INVENTORY, BUYBOX], rateLimited());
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
    const { client, requests } = answering(BATCH_WRITES, jsonResponse(batchAccepted));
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
    const { client } = answering(BATCH_WRITES, jsonResponse(batchAccepted));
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
    const { client, requests } = answering(BATCH_WRITES, jsonResponse(batchAccepted));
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
    const { client, requests } = answering(BATCH_WRITES, jsonResponse(batchAccepted));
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
    const { client } = answering(BATCH_WRITES, jsonResponse(batchAccepted));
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
    jsonResponse({ batchRequestId: "b", status: "COMPLETED", itemCount, items });
  const item = { requestItem: {}, status: "SUCCESS", failureReasons: [] };

  it("returns the last result after 5 polls with an unchanged item count", async () => {
    const { client, requests } = answering(BATCH_RESULT, completed([item], 3));
    const result = await client.products.waitForBatch("b", { intervalMs: 10, timeoutMs: 10_000 });
    expect(requests).toHaveLength(6);
    expect(result.items).toHaveLength(1);
    expect(result.itemCount).toBe(3);
  });

  it("restarts the count while items keep arriving", async () => {
    const lengths = [0, 1, 1, 1, 1, 1, 2, 3];
    const { fake, client, requests } = make();
    fake.route(
      BATCH_RESULT,
      lengths.map((length) => completed(new Array(length).fill(item), 3)),
    );
    const result = await client.products.waitForBatch("b", { intervalMs: 10, timeoutMs: 10_000 });
    expect(result.items).toHaveLength(3);
    expect(requests).toHaveLength(8);
  });

  it("is done at once with itemCount 0 or without itemCount", async () => {
    for (const itemCount of [0, undefined]) {
      const { client, requests } = answering(BATCH_RESULT, completed([], itemCount));
      await client.products.waitForBatch("b", { intervalMs: 10 });
      expect(requests).toHaveLength(1);
    }
  });

  it("still times out while the batch is IN_PROGRESS", async () => {
    const { client } = answering(
      BATCH_RESULT,
      jsonResponse({ batchRequestId: "b", status: "IN_PROGRESS", items: [] }),
    );
    await expect(
      client.products.waitForBatch("b", { intervalMs: 10, timeoutMs: 50 }),
    ).rejects.toBeInstanceOf(TrendyolTimeoutError);
  });
});
