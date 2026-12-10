import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_BASE_URL } from "../src/base-urls.ts";
import type { HttpMethod } from "../src/client.ts";
import type { EndpointKind } from "../src/endpoint.ts";
import {
  TrendyolApiError,
  TrendyolForbiddenError,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRedirectError,
  TrendyolResponseTooLargeError,
  TrendyolTimeoutError,
  TrendyolUnauthorizedError,
} from "../src/index.ts";
import { Pacer } from "../src/rate-limit.ts";
import {
  createFakeTrendyol,
  type FakeTrendyol,
  hang,
  jsonResponse,
  networkError,
  rateLimited,
  status,
} from "../src/testing.ts";
import { createTransport, type TransportOptions, type TransportRequest } from "../src/transport.ts";

const URL_X = `${DEFAULT_BASE_URL}/x`;

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

/** A transport on a fresh fake Trendyol and its virtual clock (starting at 0); no client, no `*Api`. */
function setup(overrides: Partial<TransportOptions> = {}) {
  const fake = createFakeTrendyol({ clock: { start: 0 } });
  fakes.push(fake);
  const { fetch, clock, random } = fake.clientOptions();
  const transport = createTransport({
    fetch,
    clock,
    random,
    timeoutMs: 1_000,
    maxResponseBytes: 1_000,
    ...overrides,
  });
  const send = (method: HttpMethod, kind: EndpointKind, request: Partial<TransportRequest> = {}) =>
    transport.send({ method, url: URL_X, kind, windows: [], maxRetries: 4, ...request });
  return { fake, transport, send };
}

/** Virtual time between consecutive requests. */
const gaps = (fake: FakeTrendyol) =>
  fake.requests.slice(1).map((request, i) => request.at - (fake.requests[i]?.at ?? 0));

const failure = (promise: Promise<unknown>) => promise.catch((error: unknown) => error);

describe("429 backoff", () => {
  it("waits Retry-After when it is a valid integer, at most 30 s, and backs off otherwise", async () => {
    const { fake, send } = setup({ random: () => 0 });
    fake.route("GET /x", [
      rateLimited({ retryAfter: 7 }),
      rateLimited({ retryAfter: 30 }),
      rateLimited({ retryAfter: 3_600 }),
      rateLimited({ retryAfter: "soon" }),
      rateLimited({ retryAfter: "1.5" }),
      rateLimited(),
      jsonResponse({ ok: true }),
    ]);

    expect(await send("GET", "read", { maxRetries: 6 })).toEqual({ ok: true });

    // Retries 3, 4 and 5 fall back to 1 s * 2^retry, capped at 30 s.
    expect(gaps(fake)).toEqual([7_000, 30_000, 30_000, 8_000, 16_000, 30_000]);
  });

  it("adds up to 250 ms of jitter to the exponential backoff only", async () => {
    const { fake, send } = setup({ random: () => 0.5 });
    fake.route("GET /x", [rateLimited(), rateLimited({ retryAfter: 2 }), jsonResponse({})]);

    await send("GET", "read");

    expect(gaps(fake)).toEqual([1_125, 2_000]);
  });

  it("throws TrendyolRateLimitError once maxRetries is spent", async () => {
    const { fake, send } = setup();
    fake.route("POST /x", [status(429, { m: 1 }), status(429, { m: 2 })]);

    const error = await failure(send("POST", "write", { maxRetries: 1 }));

    expect(error).toBeInstanceOf(TrendyolRateLimitError);
    expect(error).toMatchObject({ status: 429, body: { m: 2 } });
  });

  it("paces every attempt, retries included", async () => {
    const { fake, send } = setup({
      random: () => 0,
      pacer: new Pacer(
        () => fake.clock.now(),
        (ms, signal) => fake.clock.sleep(ms, signal),
      ),
    });
    fake.route("GET /x", [rateLimited(), jsonResponse({})]);
    const windows = [
      { key: "k", rateLimit: { limit: 1, windowMs: 5_000 }, minIntervalMs: undefined },
    ];

    await send("GET", "read", { windows });

    // The 1 s backoff is outlasted by the window, which holds the first attempt until 5 s.
    expect(gaps(fake)).toEqual([5_000]);
  });
});

describe("response size cap", () => {
  const tooLong = () =>
    new Response("{}", {
      headers: { "content-length": "1001", "content-type": "application/json" },
    });
  const streamed = (pulled: { count: number }, init?: ResponseInit) =>
    new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled.count++;
          controller.enqueue(new Uint8Array(400));
        },
      }),
      init,
    );

  it("refuses a declared content-length over the cap, an accepted write for a 2xx write only", async () => {
    const { fake, send } = setup();
    fake.route("POST /x", () => tooLong());

    const read = await failure(send("POST", "read"));
    const write = await failure(send("POST", "write"));

    expect(read).toBeInstanceOf(TrendyolResponseTooLargeError);
    expect(read).toMatchObject({ outcomeUnknown: false, writeAccepted: false });
    expect(write).toMatchObject({ outcomeUnknown: false, writeAccepted: true });
  });

  it("stops reading a streamed body once it passes the cap", async () => {
    const { fake, send } = setup();
    const pulled = { count: 0 };
    fake.route("GET /x", () => streamed(pulled));

    const read = await failure(send("GET", "read"));
    const write = await failure(send("GET", "write"));

    expect(read).toMatchObject({ outcomeUnknown: false, writeAccepted: false });
    expect(write).toBeInstanceOf(TrendyolResponseTooLargeError);
    expect(write).toMatchObject({ outcomeUnknown: false, writeAccepted: true });
    expect(pulled.count).toBeLessThan(10);
  });

  it.each<[number, new (...args: never[]) => Error]>([
    [400, TrendyolApiError],
    [401, TrendyolUnauthorizedError],
    [403, TrendyolForbiddenError],
    [429, TrendyolRateLimitError],
    [500, TrendyolApiError],
  ])(
    "drops an oversized %s body and surfaces its status error, declared or streamed",
    async (code, ErrorClass) => {
      const { fake, send } = setup();
      fake.route("PUT /x", [
        () => new Response("{}", { status: code, headers: { "content-length": "1001" } }),
        () => streamed({ count: 0 }, { status: code }),
      ]);

      for (let i = 0; i < 2; i++) {
        const error = await failure(send("PUT", "write", { maxRetries: 0 }));
        expect(error).toBeInstanceOf(ErrorClass);
        expect(error).toMatchObject({ status: code, body: undefined });
      }
    },
  );

  it("retries an oversized 429 and surfaces TrendyolRateLimitError once retries run out", async () => {
    const { fake, send } = setup({ random: () => 0 });
    const oversized429 = () =>
      new Response("{}", { status: 429, headers: { "content-length": "1001" } });
    fake.route("POST /x", [oversized429, oversized429]);

    const error = await failure(send("POST", "write", { maxRetries: 1 }));

    expect(error).toBeInstanceOf(TrendyolRateLimitError);
    expect(error).toMatchObject({ status: 429, body: undefined });
    expect(fake.requests).toHaveLength(2);
  });
});

describe("outcomeUnknown follows the kind, not the verb", () => {
  it.each<[HttpMethod, EndpointKind, boolean]>([
    ["POST", "read", false],
    ["GET", "write", true],
  ])("a %s of kind %s that times out has outcomeUnknown %s", async (method, kind, expected) => {
    const { fake, send } = setup();
    fake.route(`${method} /x`, [hang()]);

    const error = await failure(send(method, kind));

    expect(error).toBeInstanceOf(TrendyolTimeoutError);
    expect(error).toMatchObject({ outcomeUnknown: expected });
    expect(fake.clock.now()).toBe(1_000);
  });

  it.each<[HttpMethod, EndpointKind, boolean]>([
    ["POST", "read", false],
    ["GET", "write", true],
  ])(
    "a %s of kind %s that fails on the network has outcomeUnknown %s",
    async (method, kind, expected) => {
      const { fake, send } = setup();
      fake.route(`${method} /x`, [networkError("socket hang up")]);

      const error = await failure(send(method, kind));

      expect(error).toBeInstanceOf(TrendyolNetworkError);
      expect(error).toMatchObject({ outcomeUnknown: expected });
    },
  );
});

describe("status mapping and redirects", () => {
  it("maps 401, 403 and other statuses to their error classes, keeping the body", async () => {
    const { fake, send } = setup();
    fake.route("GET /x", [status(401, { m: "key" }), status(403, { m: "ip" }), status(404)]);

    expect(await failure(send("GET", "read"))).toBeInstanceOf(TrendyolUnauthorizedError);
    expect(await failure(send("GET", "read"))).toBeInstanceOf(TrendyolForbiddenError);
    const other = await failure(send("GET", "read"));
    expect(other).toBeInstanceOf(TrendyolApiError);
    expect(other).toMatchObject({ status: 404, method: "GET", url: URL_X });
  });

  it("refuses a 3xx without following it", async () => {
    const { fake, send } = setup();
    fake.route(
      "GET /x",
      () => new Response(null, { status: 302, headers: { location: "https://evil.example" } }),
    );

    expect(await failure(send("GET", "read"))).toBeInstanceOf(TrendyolRedirectError);
    expect(fake.requests[0]?.redirect).toBe("manual");
  });
});
