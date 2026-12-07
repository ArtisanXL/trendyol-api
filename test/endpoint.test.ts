import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { callEndpoint, defineEndpoint, json, noBody, raw } from "../src/endpoint.ts";
import {
  ENDPOINT_PACING,
  TrendyolClient,
  TrendyolConfigError,
  TrendyolMalformedResponseError,
  TrendyolNetworkError,
  TrendyolRequestError,
  TrendyolResponseTooLargeError,
  TrendyolTimeoutError,
} from "../src/index.ts";
import { createRecordingFetch, type RecordedRequest } from "../src/testing.ts";

const Item = z.object({ id: z.number() });

const READ = defineEndpoint({
  method: "GET",
  path: "things/{sellerId}/item/{itemId}",
  kind: "read",
  pacing: ENDPOINT_PACING,
  response: json(Item),
});
const WRITE = defineEndpoint({
  method: "POST",
  path: "things/{sellerId}/item",
  kind: "write",
  pacing: ENDPOINT_PACING,
  response: json(Item),
});
// A POST that only reads: the verb says write, the kind says read.
const POST_READ = defineEndpoint({
  method: "POST",
  path: "things/{sellerId}/lookup",
  kind: "read",
  pacing: ENDPOINT_PACING,
  response: json(Item),
});
const NO_BODY = defineEndpoint({
  method: "DELETE",
  path: "things/{sellerId}/item/{itemId}",
  kind: "write",
  pacing: ENDPOINT_PACING,
  response: noBody,
  numeric: ["itemId"],
});
const RAW = defineEndpoint({
  method: "POST",
  path: "things/{sellerId}/split",
  kind: "write",
  pacing: ENDPOINT_PACING,
  response: raw((payload) => ({ payload })),
});
const THROWING_RAW = defineEndpoint({
  method: "GET",
  path: "things/raw-throws",
  kind: "read",
  pacing: ENDPOINT_PACING,
  response: raw(() => {
    throw new RangeError("owned by the caller");
  }),
});
const HEADERS = defineEndpoint({
  method: "GET",
  path: "things/{sellerId}/headers",
  kind: "read",
  pacing: ENDPOINT_PACING,
  response: noBody,
  headers: ({ sellerId }) => ({ sellerID: sellerId, "X-Default": "endpoint" }),
});

const ok = (body: unknown = {}) => new Response(JSON.stringify(body), { status: 200 });

function setup(
  respond: (request: RecordedRequest, index: number) => Response | Promise<Response> = () => ok(),
  options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {},
) {
  const { fetch, requests } = createRecordingFetch(respond);
  const client = new TrendyolClient({
    sellerId: 123456,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    fetch,
    ...options,
  });
  return { client, requests };
}

const pathOf = (request: RecordedRequest | undefined) => new URL(request?.url ?? "").pathname;

describe("path and call input", () => {
  it("fills the template with the seller id and encoded params", async () => {
    const { client, requests } = setup(() => ok({ id: 1 }));

    await callEndpoint(client, READ, { params: { itemId: "a b" }, query: { x: 1, y: undefined } });

    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url).toBe(
      "https://apigw.trendyol.com/integration/things/123456/item/a%20b?x=1",
    );
  });

  it("rejects a dot-segment param and a non-numeric id", async () => {
    const { client, requests } = setup();

    await expect(callEndpoint(client, READ, { params: { itemId: ".." } })).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    await expect(
      callEndpoint(client, NO_BODY, { params: { itemId: "12a" } }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(0);
  });

  it("types the path params from the template", () => {
    const { client } = setup();
    // @ts-expect-error `itemId` is missing
    void callEndpoint(client, READ, { params: {} }).catch(() => undefined);
    // @ts-expect-error `bogus` is not a template param
    void callEndpoint(client, READ, { params: { itemId: 1, bogus: 2 } }).catch(() => undefined);
    // @ts-expect-error `sellerId` comes from the client
    void callEndpoint(client, READ, { params: { itemId: 1, sellerId: 2 } }).catch(() => undefined);
  });

  it("sends a JSON body with its content type, and refuses body plus form", async () => {
    const { client, requests } = setup(() => ok({ id: 2 }));

    await callEndpoint(client, WRITE, { body: { a: 1 } });
    expect(requests[0]?.body).toBe('{"a":1}');
    expect(requests[0]?.headers["content-type"]).toBe("application/json");

    await expect(
      callEndpoint(client, WRITE, { body: {}, form: new FormData() }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
  });

  it("merges endpoint headers under per-call headers and refuses protected names", async () => {
    const { client, requests } = setup();

    await callEndpoint(client, HEADERS, { headers: { "X-Default": "call" } });

    expect(requests[0]?.headers.sellerid).toBe("123456");
    expect(requests[0]?.headers["x-default"]).toBe("call");
    await expect(
      callEndpoint(client, HEADERS, { headers: { Authorization: "x" } }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
  });

  it("rejects an unknown pacing group when the endpoint is declared", () => {
    expect(() =>
      defineEndpoint({
        method: "GET",
        path: "x",
        kind: "read",
        pacing: "nope" as never,
        response: noBody,
      }),
    ).toThrow(TrendyolConfigError);
  });
});

describe("response modes", () => {
  it("json: parses a valid body", async () => {
    const { client } = setup(() => ok({ id: 7, extra: true }));
    await expect(callEndpoint(client, READ, { params: { itemId: 1 } })).resolves.toEqual({ id: 7 });
  });

  it("json: a body the schema rejects throws once, as a malformed response", async () => {
    for (const body of [{ id: "x" }, [], null, "text"]) {
      const { client } = setup(() => ok(body));
      await expect(callEndpoint(client, READ, { params: { itemId: 1 } })).rejects.toBeInstanceOf(
        TrendyolMalformedResponseError,
      );
    }
  });

  it("json: a malformed 2xx write does not claim an unknown outcome", async () => {
    const { client } = setup(() => ok({ id: "x" }));
    const error = await callEndpoint(client, WRITE, {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolMalformedResponseError);
    expect(error).not.toHaveProperty("outcomeUnknown", true);
  });

  it("noBody: resolves undefined whatever the body is", async () => {
    for (const response of [ok({ any: "thing" }), new Response("not json"), new Response(null)]) {
      const { client } = setup(() => response);
      await expect(
        callEndpoint(client, NO_BODY, { params: { itemId: 5 } }),
      ).resolves.toBeUndefined();
    }
  });

  it("raw: returns the parse result for any payload", async () => {
    const { client } = setup(() => ok({ odd: [1] }));
    await expect(callEndpoint(client, RAW, {})).resolves.toEqual({ payload: { odd: [1] } });
    const empty = setup(() => new Response(null));
    await expect(callEndpoint(empty.client, RAW, {})).resolves.toEqual({ payload: undefined });
  });

  it("raw: a throwing parse is not wrapped", async () => {
    const { client } = setup();
    await expect(callEndpoint(client, THROWING_RAW, {})).rejects.toBeInstanceOf(RangeError);
  });
});

describe("kind policy", () => {
  async function failureOf(endpoint: "read" | "write" | "post-read") {
    const { client } = setup(() => Promise.reject(new TypeError("fetch failed")));
    const call =
      endpoint === "read"
        ? callEndpoint(client, READ, { params: { itemId: 1 } })
        : endpoint === "write"
          ? callEndpoint(client, WRITE, {})
          : callEndpoint(client, POST_READ, {});
    return call.catch((e: unknown) => e);
  }

  it("a network failure flags outcomeUnknown only for write endpoints", async () => {
    const read = await failureOf("read");
    const write = await failureOf("write");
    const postRead = await failureOf("post-read");
    expect(read).toBeInstanceOf(TrendyolNetworkError);
    expect(read).toHaveProperty("outcomeUnknown", false);
    expect(write).toHaveProperty("outcomeUnknown", true);
    // The kind, not the POST verb, decides.
    expect(postRead).toHaveProperty("outcomeUnknown", false);
  });

  it("a timeout flags outcomeUnknown only for write endpoints", async () => {
    const hang = (request: RecordedRequest) =>
      new Promise<Response>((_resolve, reject) => {
        void request;
        setTimeout(() => reject(new DOMException("timed out", "TimeoutError")), 20);
      });
    const slow = (endpoint: typeof WRITE | typeof POST_READ) => {
      const { client } = setup(hang, { timeoutMs: 5 });
      return callEndpoint(client, endpoint, {}).catch((e: unknown) => e);
    };
    const write = await slow(WRITE);
    const postRead = await slow(POST_READ);
    expect(write).toBeInstanceOf(TrendyolTimeoutError);
    expect(write).toHaveProperty("outcomeUnknown", true);
    expect(postRead).toBeInstanceOf(TrendyolTimeoutError);
    expect(postRead).toHaveProperty("outcomeUnknown", false);
  });

  it("raw front door keeps the verb rule: a POST timeout is outcomeUnknown", async () => {
    const { client } = setup(() => Promise.reject(new TypeError("fetch failed")));
    await expect(client.post("x")).rejects.toHaveProperty("outcomeUnknown", true);
    await expect(client.get("x")).rejects.toHaveProperty("outcomeUnknown", false);
  });

  it("#43: an oversized 200 write response flags outcomeUnknown (declared length)", async () => {
    const { client } = setup(
      () => new Response("{}", { status: 200, headers: { "content-length": "5000" } }),
      { maxResponseBytes: 1000 },
    );
    const error = await callEndpoint(client, WRITE, {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolResponseTooLargeError);
    expect(error).toHaveProperty("outcomeUnknown", true);
  });

  it("#43: an oversized streamed 200 write response flags outcomeUnknown", async () => {
    const big = () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(2000));
            controller.close();
          },
        }),
        { status: 200 },
      );
    const write = setup(big, { maxResponseBytes: 1000 });
    const read = setup(big, { maxResponseBytes: 1000 });
    const writeError = await callEndpoint(write.client, WRITE, {}).catch((e: unknown) => e);
    const readError = await callEndpoint(read.client, READ, { params: { itemId: 1 } }).catch(
      (e: unknown) => e,
    );
    expect(writeError).toHaveProperty("outcomeUnknown", true);
    expect(readError).toBeInstanceOf(TrendyolResponseTooLargeError);
    expect(readError).toHaveProperty("outcomeUnknown", false);
  });

  it("#43: an oversized GET through the raw front door stays false", async () => {
    const { client } = setup(
      () => new Response("{}", { status: 200, headers: { "content-length": "5000" } }),
      { maxResponseBytes: 1000 },
    );
    await expect(client.get("x")).rejects.toHaveProperty("outcomeUnknown", false);
  });
});

describe("retry options", () => {
  it("retry: false throws on the first 429; anything else keeps retrying", async () => {
    const sleeps: number[] = [];
    const limited = () => new Response("{}", { status: 429 });
    const noRetry = setup(limited, { sleep: async (ms) => void sleeps.push(ms) });
    await expect(callEndpoint(noRetry.client, WRITE, {}, { retry: false })).rejects.toMatchObject({
      name: "TrendyolRateLimitError",
    });
    expect(noRetry.requests).toHaveLength(1);

    const retried = setup((_r, i) => (i === 0 ? limited() : ok({ id: 1 })), {
      sleep: async (ms) => void sleeps.push(ms),
    });
    await callEndpoint(retried.client, WRITE, {}, { retry: true });
    expect(retried.requests).toHaveLength(2);
  });
});

describe("pacing key", () => {
  it("is the template: many ids share one window", async () => {
    let now = 1_000_000;
    const sleeps: number[] = [];
    const { client, requests } = setup(() => ok({ id: 1 }), {
      rateLimit: { limit: 50, windowMs: 10_000 },
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });

    for (let id = 1; id <= 51; id++) {
      await callEndpoint(client, READ, { params: { itemId: id } });
    }

    expect(requests).toHaveLength(51);
    // One shared window: the 51st call inside the 10 s window waited, per-id windows would never wait.
    expect(sleeps).toHaveLength(1);
    expect(sleeps[0]).toBeGreaterThan(0);
    expect(new Set(requests.map(pathOf)).size).toBe(51);
  });

  it("separates endpoints by method and template", async () => {
    let now = 1_000_000;
    const sleeps: number[] = [];
    const { client } = setup(() => ok({ id: 1 }), {
      rateLimit: { limit: 1, windowMs: 10_000 },
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });

    await callEndpoint(client, READ, { params: { itemId: 1 } });
    await callEndpoint(client, WRITE, {});
    expect(sleeps).toHaveLength(0);
    await callEndpoint(client, READ, { params: { itemId: 2 } });
    expect(sleeps).toHaveLength(1);
  });

  it("declared minIntervalMs spaces two calls", async () => {
    let now = 1_000_000;
    const sleeps: number[] = [];
    const spaced = defineEndpoint({
      method: "GET",
      path: "things/spaced",
      kind: "read",
      pacing: ENDPOINT_PACING,
      response: noBody,
      minIntervalMs: 500,
    });
    const { client } = setup(() => ok(), {
      rateLimit: { limit: 50, windowMs: 10_000 },
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });

    await callEndpoint(client, spaced, {});
    await callEndpoint(client, spaced, {});

    expect(sleeps).toEqual([500]);
  });

  it("a service group window is shared across endpoints of the group", async () => {
    let now = 1_000_000;
    const sleeps: number[] = [];
    const grouped = (path: string) =>
      defineEndpoint({
        method: "POST",
        path,
        kind: "write",
        pacing: "claims-approve",
        response: noBody,
      });
    const a = grouped("things/a");
    const b = grouped("things/b");
    const { client } = setup(() => ok(), {
      rateLimit: { limit: 50, windowMs: 10_000 },
      pacing: { groups: { "claims-approve": { limit: 1 } } },
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });

    await callEndpoint(client, a, {});
    await callEndpoint(client, b, {});

    expect(sleeps).toHaveLength(1);
  });
});

describe("pagedListing over parsed pages", () => {
  it("passes already-parsed pages through and still applies the cross-page checks", async () => {
    const { pagedListing } = await import("../src/pagination.ts");
    const pages = [
      { content: [1, 2], totalPages: 2, size: 2 },
      { content: [3], totalPages: 2, size: 2 },
    ];
    const listing = pagedListing(async (request) => pages[request.page] ?? { content: [] });

    const seen: unknown[] = [];
    for await (const result of listing.iterate({ size: 2 })) seen.push(result.page.content);
    expect(seen).toEqual([[1, 2], [3]]);

    const broken = pagedListing(async () => ({ content: [], totalPages: 3, size: 2 }));
    await expect(broken.iterate({ size: 2 }).next()).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });
});
