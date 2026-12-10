import { afterEach, describe, expect, it } from "vitest";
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
import { batchAccepted } from "./fixtures/product-writes.ts";

const DELETE = "DELETE /product/sellers/{sellerId}/products";
const ARCHIVE = "PUT /product/sellers/{sellerId}/products/archive-state";
const UNLOCK = "PUT /product/sellers/{sellerId}/products/unlock";
const BRANDS = "POST /product/sellers/{sellerId}/brands";
const BATCH_RESULT = "GET /product/sellers/{sellerId}/products/batch-requests/{batchRequestId}";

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

/** A fake whose `route` always answers `reply`. */
function answering(route: string, reply: Reply, options?: Parameters<typeof make>[0]) {
  const made = make(options);
  made.fake.route(route, () => reply);
  return made;
}

/** Virtual time between successive requests. */
const gaps = (fake: FakeTrendyol) =>
  fake.requests.slice(1).map((request, i) => request.at - (fake.requests[i]?.at ?? 0));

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
  const route = `${verb} /product/sellers/{sellerId}/${path}`;
  const call = (client: TrendyolClient, items: unknown, options?: object) =>
    (client.products[method] as (items: unknown, options?: object) => Promise<unknown>).call(
      client.products,
      items,
      options,
    );

  it("sends the items as a JSON body and returns the batch id", async () => {
    const { client, requests } = answering(route, jsonResponse(batchAccepted));
    await expect(call(client, [item])).resolves.toEqual({ batchRequestId: "batch-1" });
    expect(requests[0]?.method).toBe(verb);
    expect(requests[0]?.url.href).toBe(`${base}/${path}`);
    expect(JSON.stringify(requests[0]?.body)).toBe(JSON.stringify({ items: [item] }));
    expect(requests[0]?.headers["content-type"]).toBe("application/json");
  });

  it("drops keys the endpoint does not take", async () => {
    const { client, requests } = answering(route, jsonResponse(batchAccepted));
    await call(client, [{ ...item, stray: 1, extra: { origin: "TR" } }]);
    expect(requests[0]?.body).toEqual({ items: [item] });
  });

  it("accepts a numeric batch id", async () => {
    const { client } = answering(route, jsonResponse({ batchRequestId: 42 }));
    await expect(call(client, [item])).resolves.toEqual({ batchRequestId: "42" });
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

  it("retries a 429 with an identical body, and not with retry: false", async () => {
    const retried = make();
    retried.fake.script(route, rateLimited(), jsonResponse(batchAccepted));
    await call(retried.client, [item]);
    expect(retried.requests).toHaveLength(2);
    expect(JSON.stringify(retried.requests[1]?.body)).toBe(
      JSON.stringify(retried.requests[0]?.body),
    );
    expect(retried.requests[1]?.method).toBe(verb);

    const off = answering(route, rateLimited());
    await expect(call(off.client, [item], { retry: false })).rejects.toBeInstanceOf(
      TrendyolRateLimitError,
    );
    expect(off.requests).toHaveLength(1);
  });

  it("stops on an aborted signal before sending", async () => {
    const { client, requests } = answering(route, jsonResponse(batchAccepted));
    const controller = new AbortController();
    controller.abort(new Error("stop"));
    await expect(call(client, [item], { signal: controller.signal })).rejects.toThrow("stop");
    expect(requests).toEqual([]);
  });

  it("is paced by the product-write group", async () => {
    const { fake, client } = answering(route, jsonResponse(batchAccepted), {
      pacing: { groups: { "product-write": { limit: 1 } } },
    });
    await call(client, [item]);
    await call(client, [item]);
    expect(gaps(fake)).toEqual([60_000]);
  });

  it("accepts exactly the cap and refuses one more before sending", async () => {
    const { client, requests } = answering(route, jsonResponse(batchAccepted));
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
    const { client } = answering(route, jsonResponse(batchAccepted));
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
      const { client } = answering(route, jsonResponse(payload));
      await expect(call(client, [item])).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
    }
  });

  it("keeps an echoing server's input out of error message, url, string form and stack", async () => {
    const secret = "SECRET-BARCODE";
    const { fake, client } = make();
    fake.route(route, (request) =>
      status(400, { echoed: request.body, errors: [{ key: "x", message: secret }] }),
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
    const { fake, client } = make({
      pacing: { groups: { "product-write": { limit: 1 } } },
    });
    for (const route of [DELETE, ARCHIVE, UNLOCK, BRANDS]) {
      fake.route(route, () => jsonResponse({ ...batchAccepted, brandId: 1 }));
    }
    await client.products.deleteProducts([{ barcode: "A" }]);
    await client.products.archiveProducts([{ barcode: "A", archived: true }]);
    await client.products.unlockProducts([{ barcode: "A" }]);
    await client.products.createBrand({ name: "X", images: [PNG] });
    expect(gaps(fake)).toEqual([60_000, 60_000, 60_000]);
  });

  it("an abort during the 429 backoff stops without another request", async () => {
    const controller = new AbortController();
    const { fake, client, requests } = make();
    fake.route(ARCHIVE, () => {
      // Fires 1 ms into the 7 s backoff that follows this 429.
      void fake.clock.sleep(1).then(() => controller.abort(new Error("stop")));
      return rateLimited({ retryAfter: 7 });
    });
    await expect(
      client.products.archiveProducts([{ barcode: "A", archived: true }], {
        signal: controller.signal,
      }),
    ).rejects.toThrow("stop");
    expect(requests).toHaveLength(1);
  });
});

describe("serialized errors carry no request data", () => {
  it("JSON.stringify and cause stay clean when the server does not echo the request", async () => {
    const secret = "SECRET-INPUT";
    const calls = [
      [DELETE, (c: TrendyolClient) => c.products.deleteProducts([{ barcode: secret }])],
      [
        ARCHIVE,
        (c: TrendyolClient) => c.products.archiveProducts([{ barcode: secret, archived: true }]),
      ],
      [UNLOCK, (c: TrendyolClient) => c.products.unlockProducts([{ barcode: secret }])],
      [BRANDS, (c: TrendyolClient) => c.products.createBrand({ name: secret, images: [PNG] })],
    ] as const;
    for (const [route, run] of calls) {
      const { client } = answering(route, status(400, { errors: [{ key: "x", message: "bad" }] }));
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
    const { client, requests } = answering(ARCHIVE, jsonResponse(batchAccepted));
    for (const archived of [undefined, null, "true", 1, 0]) {
      await expect(
        client.products.archiveProducts([{ barcode: "A", archived } as never]),
      ).rejects.toThrow(/`items\[0\].archived` must be a boolean/);
    }
    expect(requests).toHaveLength(0);
    await client.products.archiveProducts([{ barcode: "A", archived: false }]);
    expect(requests[0]?.body).toEqual({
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
      const { client } = answering(BATCH_RESULT, jsonResponse(capture));
      const result = await client.products.waitForBatch("BATCH-H-0001", { intervalMs: 1 });
      expect(result.batchRequestType).toBe(type);
      expect(result.failedItemCount).toBe(failed);
      expect(result.items.length).toBe(result.itemCount);
      expect(result.items.filter((i) => i.status === "FAILED")).toHaveLength(failed);
    }
  });

  it("route stage 400 bodies through TrendyolApiError with the body kept", async () => {
    const cases = [
      [
        stageDeleteRepeated,
        DELETE,
        (c: TrendyolClient) => c.products.deleteProducts([{ barcode: "A" }]),
      ],
      [
        stageEmptyItems,
        UNLOCK,
        (c: TrendyolClient) => c.products.unlockProducts([{ barcode: "A" }]),
      ],
      [
        stageArchivedNotBoolean,
        ARCHIVE,
        (c: TrendyolClient) => c.products.archiveProducts([{ barcode: "A", archived: true }]),
      ],
    ] as const;
    for (const [body, route, run] of cases) {
      const { client } = answering(route, stageError(body));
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
  const created = jsonResponse(stageBrandCreated, { status: 201 });

  it("posts multipart with the name, named image parts and the default storeFrontCode", async () => {
    const { client, requests } = answering(BRANDS, created);
    await expect(client.products.createBrand(input)).resolves.toEqual({ brandId: "5001" });
    const request = requests[0];
    expect(request?.method).toBe("POST");
    expect(request?.url.href).toBe(`${base}/brands`);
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
    const { client, requests } = answering(BRANDS, created);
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
    const { client, requests } = answering(BRANDS, created);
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
    const { client, requests } = answering(BRANDS, created);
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
    const { client } = answering(BRANDS, jsonResponse({ brandId: "77" }));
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
    const { client, requests } = answering(BRANDS, created);
    await client.products.createBrand({ name: "X", images: [PNG, PNG, PNG] });
    const form = requests[0]?.body as FormData;
    expect(form.getAll("images")).toHaveLength(3);
  });

  it("retries a 429 with the same form, and not with retry: false", async () => {
    const retried = make();
    retried.fake.script(BRANDS, rateLimited(), created);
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

    const off = answering(BRANDS, rateLimited());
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
    const { fake, client } = answering(BRANDS, created, {
      pacing: { groups: { "product-write": { limit: 1 } } },
    });
    await client.products.createBrand(input);
    await client.products.createBrand(input);
    expect(gaps(fake)).toEqual([60_000]);
  });

  it("is not retried on 5xx and marks network failures and timeouts as outcomeUnknown", async () => {
    const server = answering(BRANDS, status(500, {}));
    await expect(server.client.products.createBrand(input)).rejects.toBeInstanceOf(
      TrendyolApiError,
    );
    expect(server.requests).toHaveLength(1);
    const network = answering(BRANDS, networkError("socket hang up"));
    const error = await network.client.products.createBrand(input).catch((e: unknown) => e);
    expect(error).toMatchObject({ name: "TrendyolNetworkError", outcomeUnknown: true });
    expect(network.requests).toHaveLength(1);
    const timeout = answering(BRANDS, hang(), { timeoutMs: 5 });
    await expect(timeout.client.products.createBrand(input)).rejects.toMatchObject({
      outcomeUnknown: true,
    });
  });

  it("throws a malformed-response error when the answer has no brand id", async () => {
    for (const payload of [{}, { brandId: "" }, { brandId: null }, []]) {
      const { client } = answering(BRANDS, jsonResponse(payload, { status: 201 }));
      await expect(client.products.createBrand(input)).rejects.toBeInstanceOf(
        TrendyolMalformedResponseError,
      );
    }
  });

  it("routes the captured stage 400s through TrendyolApiError", async () => {
    for (const body of [stageBrandExists, stageBrandNotAnImage, stageBrandNoExtension]) {
      const { client } = answering(BRANDS, stageError(body));
      await expect(client.products.createBrand(input)).rejects.toMatchObject({
        name: "TrendyolApiError",
        status: 400,
        body,
      });
    }
  });

  it("keeps an echoing server's input out of error message, url, string form and stack", async () => {
    const secret = "SECRET-BRAND-NAME";
    const { client } = answering(
      BRANDS,
      status(400, { echoed: secret, errors: [{ key: "x", message: secret }] }),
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
