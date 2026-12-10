import { afterEach, describe, expect, expectTypeOf, it } from "vitest";
import * as z from "zod/mini";
import type { CallOptions } from "../src/call-options.ts";
import { callEndpoint, defineEndpoint, json, noBody, pagedReads, raw } from "../src/endpoint.ts";
import {
  ENDPOINT_PACING,
  TrendyolApiError,
  TrendyolClient,
  TrendyolConfigError,
  TrendyolMalformedResponseError,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRequestError,
  TrendyolResponseTooLargeError,
  TrendyolTimeoutError,
  writeOutcome,
} from "../src/index.ts";
import type { PagingRules, ResolvedPagingRules } from "../src/pagination.ts";
import {
  createFakeTrendyol,
  type FakeHandler,
  type FakeRequest,
  type FakeTrendyol,
  hang,
  jsonResponse,
  networkError,
  rateLimited,
} from "../src/testing.ts";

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

const ok = (body: unknown = {}) => jsonResponse(body);

const START = 1_000_000;
const WRITE_ROUTE = "POST /things/{sellerId}/item";
/** Every route the test endpoints above (and the raw front door calls below) reach. */
const ROUTES = [
  "GET /things/{sellerId}/item/{itemId}",
  WRITE_ROUTE,
  "POST /things/{sellerId}/lookup",
  "DELETE /things/{sellerId}/item/{itemId}",
  "POST /things/{sellerId}/split",
  "GET /things/raw-throws",
  "GET /things/{sellerId}/headers",
  "GET /things/{sellerId}/pages/{listId}",
  "GET /things/token-pages",
  "GET /things/spaced",
  "POST /things/a",
  "POST /things/b",
  "GET /typed",
  "GET /x",
  "POST /x",
  "PUT /x",
  "PATCH /x",
  "DELETE /x",
];

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

/** A client on a fresh fake whose test routes all answer with `answer`; pacing is off unless overridden. */
function setup(
  answer: FakeHandler = () => ok(),
  options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {},
) {
  const fake = createFakeTrendyol({ sellerId: 123456, clock: { start: START } });
  fakes.push(fake);
  for (const route of ROUTES) fake.route(route, answer);
  const client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false, ...options });
  return { fake, client, requests: fake.requests };
}

const pathOf = (request: FakeRequest | undefined) => request?.url.pathname;

/** Virtual time between consecutive requests: the pacing waits. */
const gaps = (fake: FakeTrendyol) =>
  fake.requests.slice(1).map((request, i) => request.at - (fake.requests[i]?.at ?? 0));

/** The waits the client slept between requests (gaps of zero are calls that went straight out). */
const sleeps = (fake: FakeTrendyol) => gaps(fake).filter((gap) => gap > 0);

describe("path and call input", () => {
  it("fills the template with the seller id and encoded params", async () => {
    const { client, requests } = setup(() => ok({ id: 1 }));

    await callEndpoint(client, READ, { params: { itemId: "a b" }, query: { x: 1, y: undefined } });

    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url.href).toBe(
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
    // Never invoked: it only has to compile, so the wrong calls below send nothing.
    const typeChecks = (client: TrendyolClient) => {
      // @ts-expect-error `itemId` is missing
      callEndpoint(client, READ, { params: {} });
      // @ts-expect-error `bogus` is not a template param
      callEndpoint(client, READ, { params: { itemId: 1, bogus: 2 } });
      // @ts-expect-error `sellerId` comes from the client
      callEndpoint(client, READ, { params: { itemId: 1, sellerId: 2 } });
    };
    expect(typeChecks).toBeTypeOf("function");
  });

  it("sends a JSON body with its content type, and refuses body plus form", async () => {
    const { client, requests } = setup(() => ok({ id: 2 }));

    await callEndpoint(client, WRITE, { body: { a: 1 } });
    expect(requests[0]?.body).toEqual({ a: 1 });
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

  it("rejects an empty pacing list and freezes a copy of the groups", () => {
    const empty = { method: "GET", path: "x", kind: "read", pacing: [], response: noBody } as const;
    expect(() => defineEndpoint(empty as never)).toThrow(TrendyolConfigError);

    const groups: ["claims-approve"] = ["claims-approve"];
    const endpoint = defineEndpoint({
      method: "POST",
      path: "y",
      kind: "write",
      pacing: groups,
      response: noBody,
    });
    groups.push("claims-approve");
    expect(endpoint.pacing).toEqual(["claims-approve"]);
    expect(Object.isFrozen(endpoint.pacing)).toBe(true);
    expect(Object.isFrozen(endpoint)).toBe(true);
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

  it.each([
    ["a broken identity field", () => ok({ id: "x" })],
    ["an empty object", () => ok({})],
    ["an array", () => ok([])],
    ["an empty body", () => new Response(null)],
    ["a plain-text body", () => new Response("plain text")],
  ])(
    "json: a malformed 2xx write is an accepted write, given %s (ADR-0002, #101)",
    async (_label, body) => {
      const { client } = setup(body);
      const error = await callEndpoint(client, WRITE, {}).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TrendyolMalformedResponseError);
      expect(error).toHaveProperty("code", "malformed_response");
      expect(error).toHaveProperty("writeAccepted", true);
      expect(error).not.toHaveProperty("outcomeUnknown");
      expect((error as Error).message).toContain("do not send it again");
    },
  );

  it("json: a malformed answer to a read, a POST read included, is not an accepted write", async () => {
    const read = setup(() => ok({ id: "x" }));
    const postRead = setup(() => ok({ id: "x" }));
    const readError = await callEndpoint(read.client, READ, { params: { itemId: 1 } }).catch(
      (e: unknown) => e,
    );
    const postReadError = await callEndpoint(postRead.client, POST_READ, {}).catch(
      (e: unknown) => e,
    );
    for (const error of [readError, postReadError]) {
      expect(error).toBeInstanceOf(TrendyolMalformedResponseError);
      expect(error).toHaveProperty("writeAccepted", false);
      expect((error as Error).message).not.toContain("do not send it again");
    }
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

/** A response whose declared length is well over a 1000-byte cap. */
const declaredOverCap = (status = 200) =>
  new Response("{}", { status, headers: { "content-length": "5000" } });

describe("kind policy", () => {
  async function failureOf(endpoint: "read" | "write" | "post-read") {
    const { client } = setup(() => networkError());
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
    const slow = (endpoint: typeof WRITE | typeof POST_READ) => {
      const { client } = setup(() => hang(), { timeoutMs: 5 });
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
    const { client } = setup(() => networkError());
    await expect(client.post("x")).rejects.toHaveProperty("outcomeUnknown", true);
    await expect(client.get("x")).rejects.toHaveProperty("outcomeUnknown", false);
  });

  describe("response size cap", () => {
    it("a 200 write response whose declared length is over the cap is an accepted write, not outcomeUnknown", async () => {
      const { client } = setup(() => declaredOverCap(), { maxResponseBytes: 1000 });
      const error = await callEndpoint(client, WRITE, {}).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TrendyolResponseTooLargeError);
      expect(error).toHaveProperty("writeAccepted", true);
      expect(error).toHaveProperty("outcomeUnknown", false);
      expect(writeOutcome(error)).toBe("accepted");
      expect((error as Error).message).toBe(
        "Trendyol accepted the write (2xx) but its answer exceeded the 1000 byte limit; do not send it again, read it back to find it.",
      );
    });

    it("a streamed 200 body over the cap is an accepted write for a write but not for a read", async () => {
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
      expect(writeError).toHaveProperty("outcomeUnknown", false);
      expect(writeError).toHaveProperty("writeAccepted", true);
      expect(readError).toBeInstanceOf(TrendyolResponseTooLargeError);
      expect(readError).toHaveProperty("outcomeUnknown", false);
      expect(readError).toHaveProperty("writeAccepted", false);
      expect((readError as Error).message).not.toContain("do not send it again");
    });

    it.each(["post", "put", "patch", "delete"] as const)(
      "raw front door keeps the verb rule: a 2xx %s over the cap is an accepted write, not outcomeUnknown",
      async (verb) => {
        const { client } = setup(() => declaredOverCap(), { maxResponseBytes: 1000 });
        const error = await client[verb]("x").catch((e: unknown) => e);
        expect(error).toBeInstanceOf(TrendyolResponseTooLargeError);
        expect(error).toHaveProperty("writeAccepted", true);
        expect(error).toHaveProperty("outcomeUnknown", false);
        expect(writeOutcome(error)).toBe("accepted");
      },
    );

    it("raw front door keeps the verb rule: a 2xx GET over the cap is not an accepted write", async () => {
      const { client } = setup(() => declaredOverCap(), { maxResponseBytes: 1000 });
      await expect(client.get("x")).rejects.toHaveProperty("writeAccepted", false);
    });

    // An API error never carries outcomeUnknown: a refused write did not apply.
    it("a 429 write response over the cap surfaces TrendyolRateLimitError without a body, not outcomeUnknown", async () => {
      const { client } = setup(() => declaredOverCap(429), { maxResponseBytes: 1000 });
      const error = await callEndpoint(client, WRITE, {}, { retry: false }).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(TrendyolRateLimitError);
      expect(error).not.toHaveProperty("outcomeUnknown");
      expect(error).toHaveProperty("body", undefined);
    });

    it("the last 429 on a write after maxRetries surfaces TrendyolRateLimitError even when over the cap", async () => {
      const { client, requests } = setup(() => declaredOverCap(429), {
        maxResponseBytes: 1000,
        maxRetries: 1,
      });
      const error = await callEndpoint(client, WRITE, {}).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TrendyolRateLimitError);
      expect(error).not.toHaveProperty("outcomeUnknown");
      expect(error).toHaveProperty("body", undefined);
      expect(requests).toHaveLength(2);
    });

    it("a 400 write response over the cap surfaces TrendyolApiError without a body, not outcomeUnknown", async () => {
      const { client } = setup(() => declaredOverCap(400), { maxResponseBytes: 1000 });
      const error = await callEndpoint(client, WRITE, {}).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TrendyolApiError);
      expect(error).toHaveProperty("status", 400);
      expect(error).not.toHaveProperty("outcomeUnknown");
      expect(error).toHaveProperty("body", undefined);
    });

    it("a 429 whose declared length is over the cap is still retried on a write", async () => {
      const { fake, client, requests } = setup(() => ok({ id: 1 }), { maxResponseBytes: 1000 });
      fake.script(WRITE_ROUTE, declaredOverCap(429));
      await expect(callEndpoint(client, WRITE, {})).resolves.toEqual({ id: 1 });
      expect(requests).toHaveLength(2);
    });

    it("raw front door keeps the verb rule: a GET over the cap is not outcomeUnknown", async () => {
      const { client } = setup(() => declaredOverCap(), { maxResponseBytes: 1000 });
      await expect(client.get("x")).rejects.toHaveProperty("outcomeUnknown", false);
    });
  });
});

describe("retry options", () => {
  const limited = () => rateLimited();

  it("retry: false throws on the first 429, for writes and reads", async () => {
    const write = setup(limited);
    await expect(callEndpoint(write.client, WRITE, {}, { retry: false })).rejects.toBeInstanceOf(
      TrendyolRateLimitError,
    );
    expect(write.requests).toHaveLength(1);

    const read = setup(limited);
    await expect(
      callEndpoint(read.client, READ, { params: { itemId: 1 } }, { retry: false }),
    ).rejects.toBeInstanceOf(TrendyolRateLimitError);
    expect(read.requests).toHaveLength(1);
  });

  it("default, undefined and retry: true all retry a 429", async () => {
    for (const options of [
      undefined,
      {},
      { retry: undefined } as unknown as CallOptions,
      { retry: true },
    ]) {
      const { fake, client, requests } = setup(() => ok({ id: 1 }));
      fake.script(WRITE_ROUTE, limited());
      await callEndpoint(client, WRITE, {}, options);
      expect(requests).toHaveLength(2);
    }
  });

  it("throws TrendyolRateLimitError once the retries are exhausted", async () => {
    const { client, requests } = setup(limited, { maxRetries: 2 });
    await expect(callEndpoint(client, WRITE, {})).rejects.toBeInstanceOf(TrendyolRateLimitError);
    expect(requests).toHaveLength(3);
  });
});

describe("abort signal", () => {
  const abortReason = new Error("caller gave up");

  it("a pre-aborted signal throws and sends nothing", async () => {
    const { client, requests } = setup();
    const controller = new AbortController();
    controller.abort(abortReason);

    await expect(callEndpoint(client, WRITE, {}, { signal: controller.signal })).rejects.toBe(
      abortReason,
    );
    expect(requests).toHaveLength(0);
  });

  it("an abort mid-flight rejects with the original reason, not a wrapped outcomeUnknown error", async () => {
    const controller = new AbortController();
    // The request is on the wire when the caller aborts.
    const { fake, client } = setup((request) => {
      expect(request.outcome).toBe("pending");
      controller.abort(abortReason);
      return hang();
    });

    // The caller aborted on purpose: the error is theirs, unwrapped, even for a write.
    const error = await callEndpoint(client, WRITE, {}, { signal: controller.signal }).catch(
      (e: unknown) => e,
    );
    expect(fake.requests).toHaveLength(1);
    expect(error).toBe(abortReason);
    expect(error).not.toBeInstanceOf(TrendyolNetworkError);
    expect(error).not.toBeInstanceOf(TrendyolTimeoutError);
  });

  it("an abort during the 429 backoff stops before the next attempt", async () => {
    const controller = new AbortController();
    const { fake, client, requests } = setup(() => rateLimited());
    // Aborts 500 ms in, half-way through the first 1 s backoff.
    void fake.clock.sleep(500).then(() => controller.abort(abortReason));

    await expect(callEndpoint(client, WRITE, {}, { signal: controller.signal })).rejects.toBe(
      abortReason,
    );
    expect(requests).toHaveLength(1);
    // The backoff sleep itself rejects on the abort, without waiting out the rest of the second.
    expect(fake.clock.now() - START).toBe(500);
  });

  it("an abort during a pacing wait rejects at once, before the next request", async () => {
    const controller = new AbortController();
    const { fake, client, requests } = setup(() => ok({ id: 1 }), {
      rateLimit: { limit: 1, windowMs: 10_000 },
    });
    await callEndpoint(client, READ, { params: { itemId: "a" } });
    void fake.clock.sleep(2_000).then(() => controller.abort(abortReason));

    await expect(
      callEndpoint(client, READ, { params: { itemId: "a" } }, { signal: controller.signal }),
    ).rejects.toBe(abortReason);
    expect(requests).toHaveLength(1);
    expect(fake.clock.now() - START).toBe(2_000);
  });
});

describe("json() output typing", () => {
  it("keeps the schema output type, including defaults and transforms", () => {
    const Shaped = z.object({
      count: z._default(z.number(), 0),
      label: z.pipe(
        z.string(),
        z.transform((value) => value.length),
      ),
      note: z.optional(z.string()),
    });
    const endpoint = defineEndpoint({
      method: "GET",
      path: "typed/{sellerId}",
      kind: "read",
      pacing: ENDPOINT_PACING,
      response: json(Shaped),
    });
    const typeChecks = (client: TrendyolClient) => callEndpoint(client, endpoint, {});

    expectTypeOf<ReturnType<typeof typeChecks>>().resolves.toEqualTypeOf<z.output<typeof Shaped>>();
    expectTypeOf<ReturnType<typeof typeChecks>>().resolves.toEqualTypeOf<{
      count: number;
      label: number;
      note?: string | undefined;
    }>();
  });

  it("applies the default and the transform at runtime", async () => {
    const Shaped = z.object({
      count: z._default(z.number(), 7),
      label: z.pipe(
        z.string(),
        z.transform((value) => value.length),
      ),
    });
    const endpoint = defineEndpoint({
      method: "GET",
      path: "typed",
      kind: "read",
      pacing: ENDPOINT_PACING,
      response: json(Shaped),
    });
    const { client } = setup(() => ok({ label: "abc" }));
    await expect(callEndpoint(client, endpoint, {})).resolves.toEqual({ count: 7, label: 3 });
  });
});

describe("pacing key", () => {
  it("is the template: many ids share one window", async () => {
    const { fake, client, requests } = setup(() => ok({ id: 1 }), {
      rateLimit: { limit: 50, windowMs: 10_000 },
    });

    for (let id = 1; id <= 51; id++) {
      await callEndpoint(client, READ, { params: { itemId: id } });
    }

    expect(requests).toHaveLength(51);
    // One shared window: the 51st call inside the 10 s window waited, per-id windows would never wait.
    expect(sleeps(fake)).toHaveLength(1);
    expect(gaps(fake).at(-1)).toBeGreaterThan(0);
    expect(new Set(requests.map(pathOf)).size).toBe(51);
  });

  it("separates endpoints by method and template", async () => {
    const { fake, client } = setup(() => ok({ id: 1 }), {
      rateLimit: { limit: 1, windowMs: 10_000 },
    });

    await callEndpoint(client, READ, { params: { itemId: 1 } });
    await callEndpoint(client, WRITE, {});
    expect(sleeps(fake)).toHaveLength(0);
    await callEndpoint(client, READ, { params: { itemId: 2 } });
    expect(sleeps(fake)).toHaveLength(1);
  });

  it("declared minIntervalMs spaces two calls", async () => {
    const spaced = defineEndpoint({
      method: "GET",
      path: "things/spaced",
      kind: "read",
      pacing: ENDPOINT_PACING,
      response: noBody,
      minIntervalMs: 500,
    });
    const { fake, client } = setup(() => ok(), {
      rateLimit: { limit: 50, windowMs: 10_000 },
    });

    await callEndpoint(client, spaced, {});
    await callEndpoint(client, spaced, {});

    expect(sleeps(fake)).toEqual([500]);
  });

  it("a service group window is shared across endpoints of the group", async () => {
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
    const { fake, client } = setup(() => ok(), {
      rateLimit: { limit: 50, windowMs: 10_000 },
      pacing: { groups: { "claims-approve": { limit: 1 } } },
    });

    await callEndpoint(client, a, {});
    await callEndpoint(client, b, {});

    expect(sleeps(fake)).toHaveLength(1);
  });
});

const Page = z.object({
  content: z.array(z.number()),
  totalPages: z.optional(z.number()),
  size: z.optional(z.number()),
  nextPageToken: z.optional(z.string()),
});
const PAGED = defineEndpoint({
  method: "GET",
  path: "things/{sellerId}/pages/{listId}",
  kind: "read",
  pacing: ENDPOINT_PACING,
  response: json(Page),
  paging: { maxSize: 50, pageTokens: false },
});
const TOKEN_PAGED = defineEndpoint({
  method: "GET",
  path: "things/token-pages",
  kind: "read",
  pacing: ENDPOINT_PACING,
  response: json(Page),
  paging: { maxSize: 100, pageTokens: true },
});

describe("paged declarations", () => {
  const pagingSpec = (paging: object, kind: "read" | "write" = "read") =>
    ({
      method: "GET",
      path: "p",
      kind,
      pacing: ENDPOINT_PACING,
      response: noBody,
      paging,
    }) as never;

  it("refuses paging on a write, at the type level and when declared", () => {
    expect(() => defineEndpoint(pagingSpec({}, "write"))).toThrow(TrendyolConfigError);
    // Never invoked: it only has to compile.
    const typeCheck = () =>
      defineEndpoint({
        method: "POST",
        path: "w",
        // @ts-expect-error a paged write would be resent page after page (ADR-0002)
        kind: "write",
        pacing: ENDPOINT_PACING,
        response: noBody,
        paging: {},
      });
    expect(typeCheck).toBeTypeOf("function");
  });

  it("refuses inconsistent rules when declared", () => {
    expect(() => defineEndpoint(pagingSpec({ maxSize: 0 }))).toThrow(TrendyolConfigError);
    expect(() => defineEndpoint(pagingSpec({ maxSize: 10, defaultSize: 20 }))).toThrow(
      TrendyolConfigError,
    );
    expect(() => defineEndpoint(pagingSpec({ allowedSizes: [5], defaultSize: 10 }))).toThrow(
      TrendyolConfigError,
    );
  });

  it("types a declaration as paged only when its paging is surely there", () => {
    const maybe = undefined as PagingRules | undefined;
    const endpoint = defineEndpoint({
      method: "GET",
      path: "maybe",
      kind: "read",
      pacing: ENDPOINT_PACING,
      response: json(Page),
      paging: maybe,
    });
    expectTypeOf(endpoint.paging).toEqualTypeOf<PagingRules | undefined>();
    expectTypeOf(PAGED.paging).toEqualTypeOf<ResolvedPagingRules>();
    expect(endpoint).not.toHaveProperty("paging");
  });

  it("stores the rules resolved, frozen and copied", () => {
    const allowedSizes = [10, 20];
    const endpoint = defineEndpoint({
      method: "GET",
      path: "frozen",
      kind: "read",
      pacing: ENDPOINT_PACING,
      response: json(Page),
      paging: { maxSize: 20, allowedSizes, defaultSize: 10 },
    });
    allowedSizes.push(30);

    expect(endpoint.paging).toEqual({
      maxSize: 20,
      allowedSizes: [10, 20],
      defaultSize: 10,
      pageTokens: true,
      echoesSize: true,
    });
    expect(Object.isFrozen(endpoint.paging)).toBe(true);
    expect(Object.isFrozen(endpoint.paging.allowedSizes)).toBe(true);
    expect(READ).not.toHaveProperty("paging");
  });

  it("only pages a declaration with paging rules and a paged response", () => {
    // Never invoked: it only has to compile.
    const typeChecks = (client: TrendyolClient) => {
      // @ts-expect-error READ declares no paging rules
      pagedReads(client, READ, { params: { itemId: 1 } });
      const notAPage = defineEndpoint({
        method: "GET",
        path: "not-a-page",
        kind: "read",
        pacing: ENDPOINT_PACING,
        response: json(Item),
        paging: {},
      });
      // @ts-expect-error the response has no `content` list
      pagedReads(client, notAPage, {});
      // @ts-expect-error the helper owns `page`, `size` and `nextPageToken`
      pagedReads(client, PAGED, { params: { listId: 1 }, query: { page: 2 } });
    };
    expect(typeChecks).toBeTypeOf("function");
  });

  it("sends filters, params and headers with the helper's page and size", async () => {
    const { client, requests } = setup(() => ok({ content: [1], totalPages: 1 }));
    const pages = pagedReads(client, PAGED, {
      params: { listId: 7 },
      query: { status: "open" },
      headers: { storefrontcode: "DE" },
    });

    await pages.get({ page: 3, size: 50 });

    expect(requests[0]?.url.pathname).toBe("/integration/things/123456/pages/7");
    expect(requests[0]?.query).toEqual({ status: "open", page: "3", size: "50" });
    expect(requests[0]?.headers.storefrontcode).toBe("DE");
  });

  it("sends a page token only to an endpoint with page tokens", async () => {
    const { client, requests } = setup(() => ok({ content: [] }));

    await pagedReads(client, TOKEN_PAGED, {}).get({ page: 100, size: 100, nextPageToken: "t" });
    await expect(
      pagedReads(client, PAGED, { params: { listId: 1 } }).get({
        page: 1,
        size: 10,
        nextPageToken: "t",
      }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);

    expect(requests).toHaveLength(1);
    expect(requests[0]?.query).toEqual({ page: "100", size: "100", nextPageToken: "t" });
  });

  it("passes the call options to every page", async () => {
    const { client, fake } = setup(() => ok({ content: [1], totalPages: 3 }));
    fake.script(
      "GET /things/{sellerId}/pages/{listId}",
      ok({ content: [1], totalPages: 3 }),
      rateLimited(),
    );
    const pages = pagedReads(client, PAGED, { params: { listId: 1 } });

    const iterator = pages.iterate({ size: 1, retry: false });
    await iterator.next();

    await expect(iterator.next()).rejects.toBeInstanceOf(TrendyolRateLimitError);
    expect(fake.requests).toHaveLength(2);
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
    const error = await broken
      .iterate({ size: 2 })
      .next()
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolMalformedResponseError);
    // The pager's own throw is about a read, never an accepted write.
    expect(error).toHaveProperty("writeAccepted", false);
  });
});

describe("executor route (ADR-0010, ADR-0012)", () => {
  it("gives TrendyolClient no symbol-keyed member at runtime", () => {
    expect(Object.getOwnPropertySymbols(TrendyolClient.prototype)).toEqual([]);
  });

  it("refuses a client this copy of the package did not create", async () => {
    const foreign = Object.create(TrendyolClient.prototype) as TrendyolClient;
    expect(() => callEndpoint(foreign, READ, { params: { itemId: 1 } })).toThrow(
      TrendyolConfigError,
    );
    await expect(
      pagedReads(foreign, PAGED, { params: { listId: 1 } }).get({ page: 0, size: 1 }),
    ).rejects.toBeInstanceOf(TrendyolConfigError);
  });

  it("is not intercepted by a subclass that overrides every prototype member", async () => {
    class Tampered extends TrendyolClient {}
    for (const key of Reflect.ownKeys(TrendyolClient.prototype)) {
      if (key === "constructor") continue;
      Object.defineProperty(Tampered.prototype, key, {
        value: () => {
          throw new Error(`intercepted ${String(key)}`);
        },
      });
    }
    const { fake } = setup((request) =>
      request.url.pathname.includes("/pages/")
        ? ok({ content: [1], totalPages: 1 })
        : ok({ id: 1 }),
    );
    const client = new Tampered({ ...fake.clientOptions(), rateLimit: false });

    await expect(callEndpoint(client, READ, { params: { itemId: 1 } })).resolves.toEqual({ id: 1 });
    await expect(
      pagedReads(client, PAGED, { params: { listId: 1 } }).get({ page: 0, size: 1 }),
    ).resolves.toMatchObject({ content: [1] });
    expect(fake.requests).toHaveLength(2);
  });
});
