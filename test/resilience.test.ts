import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MAX_RESPONSE_BYTES,
  ORDER_STREAM_MIN_INTERVAL_MS,
  TrendyolApiError,
  TrendyolClient,
  type TrendyolClientOptions,
  TrendyolConfigError,
  TrendyolForbiddenError,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRedirectError,
  TrendyolResponseTooLargeError,
  TrendyolTimeoutError,
  TrendyolUnauthorizedError,
} from "../src/index.ts";
import {
  createFakeTrendyol,
  type FakeTrendyol,
  hangBody,
  jsonResponse,
  rateLimited,
  status,
} from "../src/testing.ts";

const START = 1_000_000;
const STREAM = "GET /order/sellers/{sellerId}/orders/stream";

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

function setup(overrides: Partial<TrendyolClientOptions> = {}) {
  const fake = createFakeTrendyol({ sellerId: 12345, clock: { start: START } });
  fakes.push(fake);
  const client = new TrendyolClient({ ...fake.clientOptions(), ...overrides });
  return { fake, client };
}

/** Virtual send times, relative to the first request. */
const sendTimes = (fake: FakeTrendyol) =>
  fake.requests.map((request) => request.at - (fake.requests[0]?.at ?? 0));

/** Virtual time between consecutive requests: the backoff and pacing waits. */
const gaps = (fake: FakeTrendyol) =>
  fake.requests.slice(1).map((request, i) => request.at - (fake.requests[i]?.at ?? 0));

const zeros = (count: number) => Array.from({ length: count }, () => 0);

describe("configuration", () => {
  const base = { sellerId: 12345, apiKey: "key", apiSecret: "secret" };

  it("accepts seller ids of 1 and 12 digits", () => {
    expect(new TrendyolClient({ ...base, sellerId: "1" }).sellerId).toBe("1");
    expect(new TrendyolClient({ ...base, sellerId: "123456789012" }).sellerId).toBe("123456789012");
  });

  it.each(["", "abc", "12/34", "1234567890123", "-1", "1.5"])(
    "rejects seller id %j",
    (sellerId) => {
      expect(() => new TrendyolClient({ ...base, sellerId })).toThrow(TrendyolConfigError);
    },
  );

  it("rejects unusable numeric options", () => {
    expect(() => new TrendyolClient({ ...base, timeoutMs: 0 })).toThrow(TrendyolConfigError);
    expect(() => new TrendyolClient({ ...base, maxRetries: -1 })).toThrow(TrendyolConfigError);
    expect(() => new TrendyolClient({ ...base, maxRetries: 1.5 })).toThrow(TrendyolConfigError);
    expect(() => new TrendyolClient({ ...base, maxResponseBytes: 0 })).toThrow(TrendyolConfigError);
    expect(() => new TrendyolClient({ ...base, rateLimit: { limit: 0, windowMs: 1 } })).toThrow(
      TrendyolConfigError,
    );
  });
});

describe("typed errors", () => {
  it("maps 401, 403 and other statuses to distinct classes that keep the body", async () => {
    const { fake, client } = setup();
    fake.route("GET /a", () => status(401, { message: "bad key" }));
    fake.route("GET /b", () => status(403, { message: "ip" }));
    fake.route("GET /c", () => status(404, { message: "gone" }));

    const unauthorized = await client.get("a").catch((e: unknown) => e);
    const forbidden = await client.get("b").catch((e: unknown) => e);
    const other = await client.get("c").catch((e: unknown) => e);

    expect(unauthorized).toBeInstanceOf(TrendyolUnauthorizedError);
    expect(unauthorized).toMatchObject({
      code: "unauthorized",
      status: 401,
      body: { message: "bad key" },
    });
    expect(forbidden).toBeInstanceOf(TrendyolForbiddenError);
    expect(forbidden).toMatchObject({ code: "forbidden", status: 403 });
    expect(other).toBeInstanceOf(TrendyolApiError);
    expect(other).not.toBeInstanceOf(TrendyolUnauthorizedError);
    expect(other).toMatchObject({ code: "http_error", status: 404 });
  });

  it("wraps transport failures in TrendyolNetworkError with the cause", async () => {
    const cause = new TypeError("fetch failed");
    const { fake, client } = setup();
    fake.route("GET /x", () => Promise.reject(cause));

    const error = await client.get("x").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TrendyolNetworkError);
    expect((error as TrendyolNetworkError).cause).toBe(cause);
  });

  it("reports a stalled body read as a timeout", async () => {
    const { fake, client } = setup({ timeoutMs: 20 });
    fake.route("GET /slow", () => hangBody());

    await expect(client.get("slow")).rejects.toBeInstanceOf(TrendyolTimeoutError);
    expect(fake.requests[0]?.outcome).toBe("aborted");
  });

  it("rejects with the abort reason when the caller aborts before the request", async () => {
    const controller = new AbortController();
    controller.abort(new Error("stop"));
    const { fake, client } = setup();

    await expect(client.get("x", { signal: controller.signal })).rejects.toThrow("stop");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("redirects", () => {
  it("never follows redirects and refuses a 3xx", async () => {
    const fake = createFakeTrendyol({ sellerId: 12345 });
    fakes.push(fake);
    fake.route(
      "GET /x",
      () => new Response(null, { status: 302, headers: { location: "https://evil.example" } }),
    );
    // The fake does not log the `redirect` mode, so a spy on its `fetch` reads it from the init.
    const fetch = vi.fn(fake.fetch);
    const client = new TrendyolClient({ ...fake.clientOptions(), fetch });

    await expect(client.get("x")).rejects.toBeInstanceOf(TrendyolRedirectError);
    expect(fake.requests).toHaveLength(1);
    expect(fetch.mock.calls[0]?.[1]?.redirect).toBe("manual");
  });
});

describe("response size cap", () => {
  it("rejects by content-length without reading the body", async () => {
    const { fake, client } = setup();
    fake.route(
      "GET /x",
      () =>
        new Response("{}", {
          headers: { "content-length": String(DEFAULT_MAX_RESPONSE_BYTES + 1) },
        }),
    );

    await expect(client.get("x")).rejects.toBeInstanceOf(TrendyolResponseTooLargeError);
  });

  it("stops reading a chunked body once it passes the cap", async () => {
    let pulls = 0;
    const { fake, client } = setup({ maxResponseBytes: 1000 });
    fake.route(
      "GET /x",
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              pulls++;
              controller.enqueue(new Uint8Array(400));
            },
          }),
        ),
    );

    await expect(client.get("x")).rejects.toBeInstanceOf(TrendyolResponseTooLargeError);
    expect(pulls).toBeLessThan(10);
  });

  it("applies the cap to error bodies too", async () => {
    const { fake, client } = setup({ maxResponseBytes: 1000 });
    fake.route("GET /x", () => new Response("x".repeat(2000), { status: 500 }));

    await expect(client.get("x")).rejects.toBeInstanceOf(TrendyolResponseTooLargeError);
  });
});

describe("429 handling", () => {
  it("retries with bounded exponential delays", async () => {
    const { fake, client } = setup();
    fake.route("GET /x", [rateLimited(), rateLimited(), rateLimited(), jsonResponse({ ok: true })]);

    expect(await client.get("x")).toEqual({ ok: true });
    expect(gaps(fake)).toEqual([1000, 2000, 4000]);
    expect(fake.requests).toHaveLength(4);
  });

  it("adds jitter from the injected random", async () => {
    const { fake, client } = setup({ random: () => 0.5 });
    fake.route("GET /x", [rateLimited(), jsonResponse({})]);

    await client.get("x");

    expect(gaps(fake)).toEqual([1000 + 125]);
  });

  it("gives up with TrendyolRateLimitError after maxRetries", async () => {
    const { fake, client } = setup({ maxRetries: 2 });
    fake.route("GET /x", [status(429, { m: 1 }), status(429, { m: 2 }), status(429, { m: 3 })]);

    const error = await client.get("x").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TrendyolRateLimitError);
    expect(error).toMatchObject({ code: "rate_limited", status: 429, body: { m: 3 } });
    expect(fake.requests).toHaveLength(3);
  });

  it("does not retry when maxRetries is 0", async () => {
    const { fake, client } = setup({ maxRetries: 0 });
    fake.route("GET /x", [rateLimited()]);

    await expect(client.get("x")).rejects.toBeInstanceOf(TrendyolRateLimitError);
    expect(fake.requests).toHaveLength(1);
  });

  it("honors Retry-After seconds, bounded by the maximum delay", async () => {
    const { fake, client } = setup();
    fake.route("GET /x", [
      rateLimited({ retryAfter: 7 }),
      rateLimited({ retryAfter: 99999 }),
      rateLimited({ retryAfter: "soon" }),
      jsonResponse({}),
    ]);

    await client.get("x");

    expect(gaps(fake)).toEqual([7000, 30_000, 4000]);
  });

  it("retries POST bodies unchanged", async () => {
    const { fake, client } = setup();
    fake.route("POST /x", [rateLimited(), jsonResponse({})]);

    await client.post("x", { body: { a: 1 } });

    expect(fake.requests.map((request) => request.body)).toEqual([{ a: 1 }, { a: 1 }]);
  });
});

describe("pacing", () => {
  const ok = () => jsonResponse({});

  it("waits for the window once 50 requests were made on an endpoint", async () => {
    const { fake, client } = setup();
    fake.route("GET /a", ok);

    for (let i = 0; i < 51; i++) await client.get("a");

    expect(sendTimes(fake)).toEqual([...zeros(50), 10_000]);
  });

  it("limits each endpoint separately", async () => {
    const { fake, client } = setup();
    fake.route("GET /a", ok).route("GET /b", ok);

    for (let i = 0; i < 50; i++) await client.get("a");
    await client.get("b");

    expect(sendTimes(fake)).toEqual(zeros(51));
  });

  it("allows a new burst once the window has passed", async () => {
    const { fake, client } = setup();
    fake.route("GET /a", ok);

    for (let i = 0; i < 50; i++) await client.get("a");
    await fake.clock.advance(10_000);
    await client.get("a");

    // Sent the moment the window had passed, so the client did not sleep.
    expect(sendTimes(fake)).toEqual([...zeros(50), 10_000]);
  });

  it("counts retried attempts against the window", async () => {
    const { fake, client } = setup({ random: () => 0 });
    fake.route("GET /a", ok).script("GET /a", ...zeros(49).map(ok), rateLimited());

    for (let i = 0; i < 49; i++) await client.get("a");
    await client.get("a");

    // The 429 retry is the window's 51st attempt: it waits past its 1 s backoff until the window ends.
    expect(sendTimes(fake)).toEqual([...zeros(50), 10_000]);
  });

  it("spaces order-stream calls by the declared minimum interval", async () => {
    const { fake, client } = setup();
    fake.route(STREAM, () => jsonResponse({ content: [], hasMore: false }));
    const query = {
      lastModifiedStartDate: START - 60_000,
      lastModifiedEndDate: START,
    };

    await client.orders.getPackagesStream(query);
    await fake.clock.advance(2000);
    await client.orders.getPackagesStream(query);
    await fake.clock.advance(ORDER_STREAM_MIN_INTERVAL_MS);
    await client.orders.getPackagesStream(query);

    // The second call slept the rest of the interval; the third, a full interval later, did not.
    expect(sendTimes(fake)).toEqual([
      0,
      ORDER_STREAM_MIN_INTERVAL_MS,
      2 * ORDER_STREAM_MIN_INTERVAL_MS,
    ]);
  });

  it("can be disabled", async () => {
    const { fake, client } = setup({ rateLimit: false });
    fake.route("GET /a", ok);

    for (let i = 0; i < 60; i++) await client.get("a");

    expect(sendTimes(fake)).toEqual(zeros(60));
  });
});
