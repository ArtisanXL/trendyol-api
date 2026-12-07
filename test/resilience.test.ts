import { describe, expect, it } from "vitest";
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

type Step = Response | Error | ((init: RequestInit | undefined) => Response | Promise<Response>);

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

const streamPage = () => json({ content: [], hasMore: false });

function setup(steps: Step[], overrides: Partial<TrendyolClientOptions> = {}) {
  const queue = [...steps];
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const sleeps: number[] = [];
  let clock = 1_000_000;

  const client = new TrendyolClient({
    sellerId: 12345,
    apiKey: "key",
    apiSecret: "secret",
    fetch: async (input, init) => {
      calls.push({ url: String(input), init });
      const step = queue.shift();
      if (step === undefined) throw new Error("fake fetch ran out of scripted responses");
      if (step instanceof Error) throw step;
      return typeof step === "function" ? await step(init) : step;
    },
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    random: () => 0,
    now: () => clock,
    ...overrides,
  });
  return {
    client,
    calls,
    sleeps,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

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
    const { client } = setup([
      json({ message: "bad key" }, 401),
      json({ message: "ip" }, 403),
      json({ message: "gone" }, 404),
    ]);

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
    const { client } = setup([cause]);

    const error = await client.get("x").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TrendyolNetworkError);
    expect((error as TrendyolNetworkError).cause).toBe(cause);
  });

  it("reports a stalled body read as a timeout", async () => {
    const { client } = setup(
      [
        (init) =>
          new Response(
            new ReadableStream({
              start(controller) {
                init?.signal?.addEventListener("abort", () =>
                  controller.error(init.signal?.reason),
                );
              },
            }),
          ),
      ],
      { timeoutMs: 20 },
    );

    await expect(client.get("slow")).rejects.toBeInstanceOf(TrendyolTimeoutError);
  });

  it("rejects with the abort reason when the caller aborts before the request", async () => {
    const controller = new AbortController();
    controller.abort(new Error("stop"));
    const { client, calls } = setup([]);

    await expect(client.get("x", { signal: controller.signal })).rejects.toThrow("stop");
    expect(calls).toHaveLength(0);
  });
});

describe("redirects", () => {
  it("never follows redirects and refuses a 3xx", async () => {
    const { client, calls } = setup([
      new Response(null, { status: 302, headers: { location: "https://evil.example" } }),
    ]);

    await expect(client.get("x")).rejects.toBeInstanceOf(TrendyolRedirectError);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.init?.redirect).toBe("manual");
  });
});

describe("response size cap", () => {
  it("rejects by content-length without reading the body", async () => {
    const { client } = setup([
      new Response("{}", { headers: { "content-length": String(DEFAULT_MAX_RESPONSE_BYTES + 1) } }),
    ]);

    await expect(client.get("x")).rejects.toBeInstanceOf(TrendyolResponseTooLargeError);
  });

  it("stops reading a chunked body once it passes the cap", async () => {
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        controller.enqueue(new Uint8Array(400));
      },
    });
    const { client } = setup([new Response(stream)], { maxResponseBytes: 1000 });

    await expect(client.get("x")).rejects.toBeInstanceOf(TrendyolResponseTooLargeError);
    expect(pulls).toBeLessThan(10);
  });

  it("applies the cap to error bodies too", async () => {
    const { client } = setup([new Response("x".repeat(2000), { status: 500 })], {
      maxResponseBytes: 1000,
    });

    await expect(client.get("x")).rejects.toBeInstanceOf(TrendyolResponseTooLargeError);
  });
});

describe("429 handling", () => {
  it("retries with bounded exponential delays", async () => {
    const { client, sleeps, calls } = setup([
      json({}, 429),
      json({}, 429),
      json({}, 429),
      json({ ok: true }),
    ]);

    expect(await client.get("x")).toEqual({ ok: true });
    expect(sleeps).toEqual([1000, 2000, 4000]);
    expect(calls).toHaveLength(4);
  });

  it("adds jitter from the injected random", async () => {
    const { client, sleeps } = setup([json({}, 429), json({})], { random: () => 0.5 });

    await client.get("x");

    expect(sleeps).toEqual([1000 + 125]);
  });

  it("gives up with TrendyolRateLimitError after maxRetries", async () => {
    const { client, calls } = setup(
      [json({ m: 1 }, 429), json({ m: 2 }, 429), json({ m: 3 }, 429)],
      {
        maxRetries: 2,
      },
    );

    const error = await client.get("x").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TrendyolRateLimitError);
    expect(error).toMatchObject({ code: "rate_limited", status: 429, body: { m: 3 } });
    expect(calls).toHaveLength(3);
  });

  it("does not retry when maxRetries is 0", async () => {
    const { client, calls } = setup([json({}, 429)], { maxRetries: 0 });

    await expect(client.get("x")).rejects.toBeInstanceOf(TrendyolRateLimitError);
    expect(calls).toHaveLength(1);
  });

  it("honors Retry-After seconds, bounded by the maximum delay", async () => {
    const { client, sleeps } = setup([
      json({}, 429, { "retry-after": "7" }),
      json({}, 429, { "retry-after": "99999" }),
      json({}, 429, { "retry-after": "soon" }),
      json({}),
    ]);

    await client.get("x");

    expect(sleeps).toEqual([7000, 30_000, 4000]);
  });

  it("retries POST bodies unchanged", async () => {
    const { client, calls } = setup([json({}, 429), json({})]);

    await client.post("x", { body: { a: 1 } });

    expect(calls.map((c) => c.init?.body)).toEqual(['{"a":1}', '{"a":1}']);
  });
});

describe("pacing", () => {
  const ok = () => json({});

  it("waits for the window once 50 requests were made on an endpoint", async () => {
    const { client, sleeps } = setup(Array.from({ length: 51 }, () => ok()));

    for (let i = 0; i < 51; i++) await client.get("a");

    expect(sleeps).toEqual([10_000]);
  });

  it("limits each endpoint separately", async () => {
    const { client, sleeps } = setup(Array.from({ length: 51 }, () => ok()));

    for (let i = 0; i < 50; i++) await client.get("a");
    await client.get("b");

    expect(sleeps).toEqual([]);
  });

  it("allows a new burst once the window has passed", async () => {
    const { client, sleeps, advance } = setup(Array.from({ length: 51 }, () => ok()));

    for (let i = 0; i < 50; i++) await client.get("a");
    advance(10_000);
    await client.get("a");

    expect(sleeps).toEqual([]);
  });

  it("counts retried attempts against the window", async () => {
    const { client, sleeps } = setup(
      [...Array.from({ length: 49 }, () => ok()), json({}, 429), ok(), ok()],
      {
        random: () => 0,
      },
    );

    for (let i = 0; i < 49; i++) await client.get("a");
    await client.get("a");

    expect(sleeps).toEqual([1000, 9000]);
  });

  it("spaces order-stream calls by the declared minimum interval", async () => {
    const { client, sleeps, advance } = setup([streamPage(), streamPage(), streamPage()]);
    const query = {
      lastModifiedStartDate: 1_000_000 - 60_000,
      lastModifiedEndDate: 1_000_000,
    };

    await client.orders.getPackagesStream(query);
    advance(2000);
    await client.orders.getPackagesStream(query);
    advance(ORDER_STREAM_MIN_INTERVAL_MS);
    await client.orders.getPackagesStream(query);

    expect(sleeps).toEqual([ORDER_STREAM_MIN_INTERVAL_MS - 2000]);
  });

  it("can be disabled", async () => {
    const { client, sleeps } = setup(
      Array.from({ length: 60 }, () => ok()),
      { rateLimit: false },
    );

    for (let i = 0; i < 60; i++) await client.get("a");

    expect(sleeps).toEqual([]);
  });
});
