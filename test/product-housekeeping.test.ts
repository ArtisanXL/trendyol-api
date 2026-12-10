import { describe, expect, it } from "vitest";
import {
  ARCHIVE_PRODUCTS_MAX_ITEMS,
  BRAND_IMAGES_MAX,
  DELETE_PRODUCTS_MAX_ITEMS,
  TrendyolApiError,
  TrendyolClient,
  TrendyolMalformedResponseError,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRequestError,
  UNLOCK_PRODUCTS_MAX_ITEMS,
} from "../src/index.ts";
import {
  stageArchiveDone,
  stageArchivedNotBoolean,
  stageArchiveMissingProduct,
  stageBrandCreated,
  stageBrandExists,
  stageBrandNoExtension,
  stageBrandNotAnImage,
  stageDeleteDone,
  stageDeleteRefused,
  stageDeleteRepeated,
  stageEmptyItems,
  stageUnlockNotLocked,
} from "../src/testing/captures/product-housekeeping.ts";
import { createRecordingFetch } from "../src/testing.ts";
import { batchAccepted } from "./fixtures/product-writes.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const limited = () => new Response("{}", { status: 429 });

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
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

const batchWrites = [
  ["deleteProducts", "DELETE", "products", { barcode: "BC-1" }, DELETE_PRODUCTS_MAX_ITEMS],
  [
    "archiveProducts",
    "PUT",
    "products/archive-state",
    { barcode: "BC-1", archived: true },
    ARCHIVE_PRODUCTS_MAX_ITEMS,
  ],
  ["unlockProducts", "PUT", "products/unlock", { barcode: "BC-1" }, UNLOCK_PRODUCTS_MAX_ITEMS],
] as const;

describe.each(batchWrites)("products.%s", (method, verb, path, item, max) => {
  const call = (client: TrendyolClient, items: unknown, options?: object) =>
    (client.products[method] as (items: unknown, options?: object) => Promise<unknown>).call(
      client.products,
      items,
      options,
    );

  it("sends the items as a JSON body and returns the batch id", async () => {
    const { client, requests } = make(() => json(batchAccepted));
    await expect(call(client, [item])).resolves.toEqual({ batchRequestId: "batch-1" });
    expect(requests[0]).toMatchObject({
      method: verb,
      url: `${base}/${path}`,
      body: JSON.stringify({ items: [item] }),
    });
    expect(requests[0]?.headers["content-type"]).toBe("application/json");
  });

  it("drops keys the endpoint does not take", async () => {
    const { client, requests } = make(() => json(batchAccepted));
    await call(client, [{ ...item, stray: 1, extra: { origin: "TR" } }]);
    expect(JSON.parse(String(requests[0]?.body))).toEqual({ items: [item] });
  });

  it("accepts a numeric batch id", async () => {
    const { client } = make(() => json({ batchRequestId: 42 }));
    await expect(call(client, [item])).resolves.toEqual({ batchRequestId: "42" });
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

  it("retries a 429 with an identical body, and not with retry: false", async () => {
    const retried = make((_r, i) => (i === 0 ? limited() : json(batchAccepted)));
    await call(retried.client, [item]);
    expect(retried.requests).toHaveLength(2);
    expect(retried.requests[1]?.body).toBe(retried.requests[0]?.body);
    expect(retried.requests[1]?.method).toBe(verb);

    const off = make(limited);
    await expect(call(off.client, [item], { retry: false })).rejects.toBeInstanceOf(
      TrendyolRateLimitError,
    );
    expect(off.requests).toHaveLength(1);
  });

  it("stops on an aborted signal before sending", async () => {
    const { client, requests } = make(() => json(batchAccepted));
    const controller = new AbortController();
    controller.abort(new Error("stop"));
    await expect(call(client, [item], { signal: controller.signal })).rejects.toThrow("stop");
    expect(requests).toEqual([]);
  });

  it("is paced by the product-write group", async () => {
    const { client, sleeps } = make(() => json(batchAccepted), {
      pacing: { groups: { "product-write": { limit: 1 } } },
    });
    await call(client, [item]);
    await call(client, [item]);
    expect(sleeps).toEqual([60_000]);
  });

  it("accepts exactly the cap and refuses one more before sending", async () => {
    const { client, requests } = make(() => json(batchAccepted));
    await call(
      client,
      Array.from({ length: max }, () => item),
    );
    expect(requests).toHaveLength(1);
    await expect(
      call(
        client,
        Array.from({ length: max + 1 }, () => item),
      ),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(1);
  });

  it("rejects malformed input before sending", async () => {
    const { client, requests } = make();
    const bad: unknown[] = [
      "x",
      [],
      [null],
      [[]],
      [{}],
      [{ ...item, barcode: "" }],
      [{ ...item, barcode: "  " }],
      [{ ...item, barcode: 7 }],
      [{ ...item, barcode: "B".repeat(41) }],
      [{ ...item, barcode: undefined, extra: { barcode: "BC-1" } }],
    ];
    for (const items of bad) {
      await expect(call(client, items)).rejects.toBeInstanceOf(TrendyolRequestError);
    }
    expect(requests).toHaveLength(0);
  });

  it("names the failing item index and never a value", async () => {
    const { client } = make(() => json(batchAccepted));
    const secret = "S".repeat(41);
    const error = (await call(client, [item, { ...item, barcode: secret }]).catch(
      (e: unknown) => e,
    )) as Error;
    expect(error).toBeInstanceOf(TrendyolRequestError);
    expect(error.message).toContain("items[1]");
    expect(error.message).not.toContain(secret);
  });

  it("throws a malformed-response error when the answer has no batch id", async () => {
    for (const payload of [{ ok: true }, { batchRequestId: "" }, []]) {
      const { client } = make(() => json(payload));
      await expect(call(client, [item])).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
    }
  });

  it("keeps an echoing server's input out of error message, url, string form and stack", async () => {
    const secret = "SECRET-BARCODE";
    const { client } = make((request) =>
      json({ echoed: request.body, errors: [{ key: "x", message: secret }] }, 400),
    );
    const error = (await call(client, [{ ...item, barcode: secret }]).catch(
      (e: unknown) => e,
    )) as TrendyolApiError;
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect(error.status).toBe(400);
    for (const text of [
      error.message,
      String(error),
      error.stack ?? "",
      String(error.url),
      String(error.cause),
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe("pacing and abort across the housekeeping writes", () => {
  it("delete, archive, unlock and createBrand share the product-write group", async () => {
    const { client, sleeps } = make(() => json({ ...batchAccepted, brandId: 1 }), {
      pacing: { groups: { "product-write": { limit: 1 } } },
    });
    await client.products.deleteProducts([{ barcode: "A" }]);
    await client.products.archiveProducts([{ barcode: "A", archived: true }]);
    await client.products.unlockProducts([{ barcode: "A" }]);
    await client.products.createBrand({ name: "X", images: [PNG] });
    expect(sleeps).toEqual([60_000, 60_000, 60_000]);
  });

  it("an abort during the 429 backoff stops without another request", async () => {
    const controller = new AbortController();
    const recorder = createRecordingFetch(limited);
    const client = new TrendyolClient({
      sellerId: 12345,
      apiKey: "key",
      apiSecret: "secret",
      fetch: recorder.fetch,
      sleep: async () => controller.abort(new Error("stop")),
      random: () => 0,
    });
    await expect(
      client.products.archiveProducts([{ barcode: "A", archived: true }], {
        signal: controller.signal,
      }),
    ).rejects.toThrow("stop");
    expect(recorder.requests).toHaveLength(1);
  });
});

describe("serialized errors carry no request data", () => {
  it("JSON.stringify and cause stay clean when the server does not echo the request", async () => {
    const secret = "SECRET-INPUT";
    const calls = [
      (c: TrendyolClient) => c.products.deleteProducts([{ barcode: secret }]),
      (c: TrendyolClient) => c.products.archiveProducts([{ barcode: secret, archived: true }]),
      (c: TrendyolClient) => c.products.unlockProducts([{ barcode: secret }]),
      (c: TrendyolClient) => c.products.createBrand({ name: secret, images: [PNG] }),
    ];
    for (const run of calls) {
      const { client } = make(() => json({ errors: [{ key: "x", message: "bad" }] }, 400));
      const error = (await run(client).catch((e: unknown) => e)) as TrendyolApiError;
      expect(error).toBeInstanceOf(TrendyolApiError);
      for (const text of [JSON.stringify(error), String(error.cause), error.message]) {
        expect(text).not.toContain(secret);
      }
    }
  });
});

describe("archiveProducts input", () => {
  it("requires a boolean `archived` and sends false as false", async () => {
    const { client, requests } = make(() => json(batchAccepted));
    for (const archived of [undefined, null, "true", 1, 0]) {
      await expect(
        client.products.archiveProducts([{ barcode: "A", archived } as never]),
      ).rejects.toThrow(/`items\[0\].archived` must be a boolean/);
    }
    expect(requests).toHaveLength(0);
    await client.products.archiveProducts([{ barcode: "A", archived: false }]);
    expect(JSON.parse(String(requests[0]?.body))).toEqual({
      items: [{ barcode: "A", archived: false }],
    });
  });

  it("documents the 1000 cap and the own caps of delete and unlock", () => {
    expect(ARCHIVE_PRODUCTS_MAX_ITEMS).toBe(1000);
    expect(DELETE_PRODUCTS_MAX_ITEMS).toBe(100);
    expect(UNLOCK_PRODUCTS_MAX_ITEMS).toBe(1000);
  });
});

describe("stage captures of the housekeeping batches", () => {
  it("are accepted by getBatchRequestResult with their open-ended fields intact", async () => {
    const captures = [
      [stageArchiveDone, "ProductArchiveUpdate", 0],
      [stageArchiveMissingProduct, "ProductArchiveUpdate", 1],
      [stageUnlockNotLocked, "ProductUnlockUpdate", 2],
      [stageDeleteDone, "ProductDelete", 0],
      [stageDeleteRefused, "ProductDelete", 1],
    ] as const;
    for (const [capture, type, failed] of captures) {
      const { client } = make(() => json(capture));
      const result = await client.products.waitForBatch("BATCH-H-0001", { intervalMs: 1 });
      expect(result.batchRequestType).toBe(type);
      expect(result.failedItemCount).toBe(failed);
      expect(result.items.length).toBe(result.itemCount);
      expect(result.items.filter((i) => i.status === "FAILED")).toHaveLength(failed);
    }
  });

  it("route stage 400 bodies through TrendyolApiError with the body kept", async () => {
    const cases = [
      [stageDeleteRepeated, (c: TrendyolClient) => c.products.deleteProducts([{ barcode: "A" }])],
      [stageEmptyItems, (c: TrendyolClient) => c.products.unlockProducts([{ barcode: "A" }])],
      [
        stageArchivedNotBoolean,
        (c: TrendyolClient) => c.products.archiveProducts([{ barcode: "A", archived: true }]),
      ],
    ] as const;
    for (const [body, run] of cases) {
      const { client } = make(() => json(body, 400));
      await expect(run(client)).rejects.toMatchObject({
        name: "TrendyolApiError",
        status: 400,
        body,
      });
    }
  });
});

describe("products.createBrand", () => {
  const input = { name: "Brand X", images: [PNG] };

  it("posts multipart with the name, named image parts and the default storeFrontCode", async () => {
    const { client, requests } = make(() => json(stageBrandCreated, 201));
    await expect(client.products.createBrand(input)).resolves.toEqual({ brandId: "5001" });
    const request = requests[0];
    expect(request).toMatchObject({ method: "POST", url: `${base}/brands` });
    expect(request?.headers.storefrontcode).toBe("TR");
    expect(request?.headers["content-type"]).toBeUndefined();
    const form = request?.body as FormData;
    expect(form.get("name")).toBe("Brand X");
    const files = form.getAll("images") as File[];
    expect(files).toHaveLength(1);
    expect(files[0]?.name).toBe("image-1.png");
    expect(files[0]?.type).toBe("image/png");
    expect(new Uint8Array(await (files[0] as File).arrayBuffer())).toEqual(PNG);
  });

  it("sends storefrontCode from the options and derives type and extension from the bytes", async () => {
    const { client, requests } = make(() => json(stageBrandCreated, 201));
    const webp = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    const gif = new Blob([Uint8Array.from([0x47, 0x49, 0x46, 0x38, 1])], { type: "text/plain" });
    await client.products.createBrand(
      { name: "Brand X", images: [JPEG, webp, gif] },
      { storefrontCode: "AZ" },
    );
    expect(requests[0]?.headers.storefrontcode).toBe("AZ");
    const form = requests[0]?.body as FormData;
    const files = form.getAll("images") as File[];
    expect(files.map((f) => [f.name, f.type])).toEqual([
      ["image-1.jpg", "image/jpeg"],
      ["image-2.webp", "image/webp"],
      ["image-3.gif", "image/gif"],
    ]);
  });

  it("ignores a mismatched Blob type and refuses bytes that are not a known image", async () => {
    const { client, requests } = make(() => json(stageBrandCreated, 201));
    const lying = new Blob([PNG], { type: "image/jpeg" });
    await client.products.createBrand({ name: "X", images: [lying] });
    const form = requests[0]?.body as FormData;
    const sent = form.get("images") as File;
    expect([sent.name, sent.type]).toEqual(["image-1.png", "image/png"]);

    const html = new Blob(["<html></html>"], { type: "image/png" });
    for (const file of [html, Uint8Array.from([1, 2, 3])]) {
      await expect(client.products.createBrand({ name: "X", images: [PNG, file] })).rejects.toThrow(
        "`input.images[1]` must be a PNG, JPEG, GIF or WebP image",
      );
    }
    expect(requests).toHaveLength(1);
  });

  it("refuses empty images before sending", async () => {
    const { client, requests } = make();
    for (const file of [new Uint8Array(0), new Blob([])]) {
      await expect(client.products.createBrand({ name: "X", images: [file] })).rejects.toThrow(
        "`input.images[0]` must not be empty",
      );
    }
    expect(requests).toHaveLength(0);
  });

  it("validates storefrontCode locally without echoing it", async () => {
    const { client, requests } = make(() => json(stageBrandCreated, 201));
    const bad = ["", " ", "T", "TURKEYLAND", "T\r\nX: y", "T R", "ÇÖ", "T1", 5 as never];
    for (const storefrontCode of bad) {
      const error = (await client.products
        .createBrand(input, { storefrontCode })
        .catch((e: unknown) => e)) as Error;
      expect(error).toBeInstanceOf(TrendyolRequestError);
      expect(error.message).not.toContain(String(storefrontCode).trim() || "\u0000");
    }
    expect(requests).toHaveLength(0);
    await client.products.createBrand(input, { storefrontCode: "tr" });
    expect(requests[0]?.headers.storefrontcode).toBe("tr");
  });

  it("accepts a numeric or string brand id and a 200 answer", async () => {
    const { client } = make(() => json({ brandId: "77" }));
    await expect(client.products.createBrand(input)).resolves.toEqual({ brandId: "77" });
  });

  it("rejects bad input before sending", async () => {
    const { client, requests } = make();
    const bad: unknown[] = [
      null,
      { images: [PNG] },
      { name: "", images: [PNG] },
      { name: "  ", images: [PNG] },
      { name: "X" },
      { name: "X", images: [] },
      { name: "X", images: "png" },
      { name: "X", images: Array.from({ length: BRAND_IMAGES_MAX + 1 }, () => PNG) },
      { name: "X", images: ["not-a-file"] },
      { name: "X", images: [PNG, null] },
    ];
    for (const value of bad) {
      await expect(client.products.createBrand(value as never)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    await expect(client.products.createBrand(input, { storefrontCode: "" })).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
  });

  it("names the failing image index and never a value", async () => {
    const { client } = make();
    const error = (await client.products
      .createBrand({ name: "X", images: [PNG, "SECRET-IMAGE" as never] })
      .catch((e: unknown) => e)) as Error;
    expect(error.message).toContain("images[1]");
    expect(error.message).not.toContain("SECRET-IMAGE");
  });

  it("accepts exactly 3 images", async () => {
    const { client, requests } = make(() => json(stageBrandCreated, 201));
    await client.products.createBrand({ name: "X", images: [PNG, PNG, PNG] });
    const form = requests[0]?.body as FormData;
    expect(form.getAll("images")).toHaveLength(3);
  });

  it("retries a 429 with the same form, and not with retry: false", async () => {
    const retried = make((_r, i) => (i === 0 ? limited() : json(stageBrandCreated, 201)));
    await retried.client.products.createBrand(input);
    expect(retried.requests).toHaveLength(2);
    const names = retried.requests.map((r) => (r.body as FormData).get("name"));
    expect(names).toEqual(["Brand X", "Brand X"]);
    const bytes = await Promise.all(
      retried.requests.map(
        async (r) =>
          new Uint8Array(await ((r.body as FormData).get("images") as File).arrayBuffer()),
      ),
    );
    expect(bytes[1]).toEqual(PNG);

    const off = make(limited);
    await expect(off.client.products.createBrand(input, { retry: false })).rejects.toBeInstanceOf(
      TrendyolRateLimitError,
    );
    expect(off.requests).toHaveLength(1);
  });

  it("stops on an aborted signal before sending", async () => {
    const { client, requests } = make();
    const controller = new AbortController();
    controller.abort(new Error("stop"));
    await expect(client.products.createBrand(input, { signal: controller.signal })).rejects.toThrow(
      "stop",
    );
    expect(requests).toEqual([]);
  });

  it("is paced by the product-write group", async () => {
    const { client, sleeps } = make(() => json(stageBrandCreated, 201), {
      pacing: { groups: { "product-write": { limit: 1 } } },
    });
    await client.products.createBrand(input);
    await client.products.createBrand(input);
    expect(sleeps).toEqual([60_000]);
  });

  it("is not retried on 5xx and marks network failures and timeouts as outcomeUnknown", async () => {
    const server = make(() => json({}, 500));
    await expect(server.client.products.createBrand(input)).rejects.toBeInstanceOf(
      TrendyolApiError,
    );
    expect(server.requests).toHaveLength(1);
    const network = make(() => {
      throw new TypeError("socket hang up");
    });
    const error = await network.client.products.createBrand(input).catch((e: unknown) => e);
    expect(error).toMatchObject({ name: "TrendyolNetworkError", outcomeUnknown: true });
    expect(network.requests).toHaveLength(1);
    const timeout = make(() => {
      throw new DOMException("timed out", "TimeoutError");
    });
    await expect(timeout.client.products.createBrand(input)).rejects.toMatchObject({
      outcomeUnknown: true,
    });
  });

  it("throws a malformed-response error when the answer has no brand id", async () => {
    for (const payload of [{}, { brandId: "" }, { brandId: null }, []]) {
      const { client } = make(() => json(payload, 201));
      await expect(client.products.createBrand(input)).rejects.toBeInstanceOf(
        TrendyolMalformedResponseError,
      );
    }
  });

  it("routes the captured stage 400s through TrendyolApiError", async () => {
    for (const body of [stageBrandExists, stageBrandNotAnImage, stageBrandNoExtension]) {
      const { client } = make(() => json(body, 400));
      await expect(client.products.createBrand(input)).rejects.toMatchObject({
        name: "TrendyolApiError",
        status: 400,
        body,
      });
    }
  });

  it("keeps an echoing server's input out of error message, url, string form and stack", async () => {
    const secret = "SECRET-BRAND-NAME";
    const { client } = make(() =>
      json({ echoed: secret, errors: [{ key: "x", message: secret }] }, 400),
    );
    const error = (await client.products
      .createBrand({ name: secret, images: [PNG] })
      .catch((e: unknown) => e)) as TrendyolApiError;
    expect(error).toBeInstanceOf(TrendyolApiError);
    for (const text of [
      error.message,
      String(error),
      error.stack ?? "",
      String(error.url),
      String(error.cause),
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
