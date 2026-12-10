import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_MAX_RESPONSE_BYTES } from "../src/client.ts";
import {
  STAGE_BASE_URL,
  TrendyolApiError,
  TrendyolClient,
  type TrendyolClientOptions,
  TrendyolConfigError,
  TrendyolForbiddenError,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRedirectError,
  TrendyolRequestError,
  TrendyolResponseTooLargeError,
  TrendyolTimeoutError,
  TrendyolUnauthorizedError,
} from "../src/index.ts";
import {
  createFakeTrendyol,
  type FakeTrendyol,
  hang,
  hangBody,
  jsonResponse,
  networkError,
  rateLimited,
  status,
} from "../src/testing.ts";

const START = 1_000_000;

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

/** A client on a fresh fake whose `routes` answer 200 `{}`; the clock starts at 0. */
function make(
  options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {},
  ...routes: string[]
) {
  const fake = createFakeTrendyol({ sellerId: 12345, clock: { start: 0 } });
  fakes.push(fake);
  for (const route of routes) fake.route(route, () => jsonResponse({}));
  const client = new TrendyolClient({ ...fake.clientOptions(), ...options });
  return { fake, client, requests: fake.requests };
}

/** Virtual time between consecutive requests: the backoff and pacing waits. */
const gaps = (fake: FakeTrendyol) =>
  fake.requests.slice(1).map((request, i) => request.at - (fake.requests[i]?.at ?? 0));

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
    const client = new TrendyolClient(fake.clientOptions());

    await expect(client.get("x")).rejects.toBeInstanceOf(TrendyolRedirectError);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]?.redirect).toBe("manual");
  });
});

describe("response size cap", () => {
  /** A body declared well over a 1000-byte cap. */
  const declaredOverCap = (status: number) =>
    new Response("{}", { status, headers: { "content-length": "5000" } });

  /** A body that streams 400-byte chunks forever, counting each pull. */
  function endlessBody(status = 200) {
    const counter = { pulls: 0 };
    const response = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            counter.pulls++;
            controller.enqueue(new Uint8Array(400));
          },
        }),
        { status },
      );
    return { response, counter };
  }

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
    const { response, counter } = endlessBody();
    const { fake, client } = setup({ maxResponseBytes: 1000 });
    fake.route("GET /x", response);

    await expect(client.get("x")).rejects.toBeInstanceOf(TrendyolResponseTooLargeError);
    expect(counter.pulls).toBeLessThan(10);
  });

  it.each([
    [400, TrendyolApiError],
    [401, TrendyolUnauthorizedError],
    [403, TrendyolForbiddenError],
    [500, TrendyolApiError],
  ])(
    "a %i whose declared length is over the cap surfaces its own error class without a body",
    async (code, expected) => {
      const { fake, client } = setup({ maxResponseBytes: 1000 });
      fake.route("POST /x", () => declaredOverCap(code));

      const error = await client.post("x").catch((e: unknown) => e);
      expect(error).toBeInstanceOf(expected);
      expect(error).toHaveProperty("status", code);
      expect(error).toHaveProperty("body", undefined);
      expect(error).not.toHaveProperty("outcomeUnknown");
    },
  );

  it("a 400 whose body overflows the cap while streaming surfaces TrendyolApiError without a body", async () => {
    const { response, counter } = endlessBody(400);
    const { fake, client } = setup({ maxResponseBytes: 1000 });
    fake.route("GET /x", response);

    const error = await client.get("x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect(error).toHaveProperty("body", undefined);
    expect(counter.pulls).toBeLessThan(10);
  });

  it("an error body within the cap is still attached", async () => {
    const { fake, client } = setup({ maxResponseBytes: 1000 });
    fake.route("GET /x", () => jsonResponse({ errors: ["bad"] }, { status: 400 }));

    await expect(client.get("x")).rejects.toHaveProperty("body", { errors: ["bad"] });
  });

  it("the last 429 after maxRetries surfaces TrendyolRateLimitError even when its body is over the cap", async () => {
    const { fake, client } = setup({ maxRetries: 1, maxResponseBytes: 1000 });
    fake.route("GET /x", [declaredOverCap(429), declaredOverCap(429)]);

    const error = await client.get("x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolRateLimitError);
    expect(error).toHaveProperty("body", undefined);
    expect(fake.requests).toHaveLength(2);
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

describe("write request shape", () => {
  it("sends PATCH with a JSON body and Content-Type", async () => {
    const { client, requests } = make({}, "PATCH /x/y");
    await client.patch("/x/y", { body: { a: 1 } });
    expect(requests[0]).toMatchObject({ method: "PATCH", body: { a: 1 } });
    expect(requests[0]?.url.href).toBe("https://apigw.trendyol.com/integration/x/y");
    expect(requests[0]?.headers["content-type"]).toBe("application/json");
  });

  it("exposes the stage host constant only", () => {
    expect(STAGE_BASE_URL).toBe("https://stageapigw.trendyol.com/integration");
  });

  it("sends multipart as is and leaves Content-Type to fetch", async () => {
    const { client, requests } = make({}, "POST /upload");
    const form = new FormData();
    form.set("file", new Blob(["hello"], { type: "text/plain" }), "a.txt");
    await client.post("/upload", { form });
    expect(requests[0]?.body).toBe(form);
    expect(requests[0]?.headers["content-type"]).toBeUndefined();
  });

  it("refuses body and form together", async () => {
    const { client, requests } = make();
    await expect(client.post("/x", { body: {}, form: new FormData() })).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
  });
});

describe("default headers", () => {
  it("applies client headers to every request and lets per-request headers win", async () => {
    const { client, requests } = make(
      { headers: { "X-Env": "a", "X-Other": "1" } },
      "GET /a",
      "GET /b",
    );
    await client.get("/a");
    await client.get("/b", { headers: { "X-Env": "b" } });
    expect(requests[0]?.headers["x-env"]).toBe("a");
    expect(requests[1]?.headers["x-env"]).toBe("b");
    expect(requests[1]?.headers["x-other"]).toBe("1");
  });

  it("rejects protected headers at construction and per request, in any case", async () => {
    for (const name of ["Authorization", "user-agent", "CONTENT-TYPE"]) {
      expect(() => make({ headers: { [name]: "x" } })).toThrow(TrendyolConfigError);
      const { client, requests } = make();
      await expect(client.get("/a", { headers: { [name]: "x" } })).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
      expect(requests).toHaveLength(0);
    }
  });
});

describe("write retries", () => {
  it("does not retry 5xx or other errors on writes", async () => {
    for (const code of [400, 500, 502, 504]) {
      const { fake, client, requests } = make();
      fake.route("POST /x", [status(code, {})]);
      await expect(client.post("/x", { body: {} })).rejects.toBeInstanceOf(TrendyolApiError);
      expect(requests).toHaveLength(1);
    }
  });

  it("retries 429 on writes and resends an identical body", async () => {
    const { fake, client, requests } = make();
    fake.route("POST /x", [rateLimited(), rateLimited(), jsonResponse({})]);
    await client.post("/x", { body: { items: [1, 2] } });
    expect(requests.map((r) => r.body)).toEqual([
      { items: [1, 2] },
      { items: [1, 2] },
      { items: [1, 2] },
    ]);
  });

  it("resends the same multipart form on a 429 retry", async () => {
    const { fake, client, requests } = make();
    fake.route("POST /x", [rateLimited(), jsonResponse({})]);
    const form = new FormData();
    form.set("n", "1");
    await client.post("/x", { form });
    expect(requests).toHaveLength(2);
    expect(requests[0]?.body).toBe(form);
    expect(requests[1]?.body).toBe(form);
  });

  it("does not retry 429 with retry: false", async () => {
    const { fake, client, requests } = make();
    fake.route("POST /x", [rateLimited()]);
    await expect(client.post("/x", { body: {}, retry: false })).rejects.toBeInstanceOf(
      TrendyolRateLimitError,
    );
    expect(requests).toHaveLength(1);
  });

  it("marks network failures and timeouts of writes as outcomeUnknown, reads not", async () => {
    const write = make();
    write.fake.route("POST /x", [networkError("socket hang up")]);
    const writeError = await write.client.post("/x", { body: {} }).catch((e: unknown) => e);
    expect(writeError).toBeInstanceOf(TrendyolNetworkError);
    expect((writeError as TrendyolNetworkError).outcomeUnknown).toBe(true);

    const read = make();
    read.fake.route("GET /x", [networkError("socket hang up")]);
    const readError = await read.client.get("/x").catch((e: unknown) => e);
    expect((readError as TrendyolNetworkError).outcomeUnknown).toBe(false);
  });

  it("times out a request whose fetch never answers after timeoutMs of virtual time", async () => {
    const { fake, client } = make({ timeoutMs: 30_000 });
    fake.route("PUT /x", [hang()]).route("GET /x", [hang()]);

    const start = fake.clock.now();
    const writeError = await client.put("/x", { body: {} }).catch((e: unknown) => e);
    expect(writeError).toBeInstanceOf(TrendyolTimeoutError);
    expect((writeError as TrendyolTimeoutError).outcomeUnknown).toBe(true);
    expect(fake.clock.now() - start).toBe(30_000);

    const readError = await client.get("/x").catch((e: unknown) => e);
    expect(readError).toBeInstanceOf(TrendyolTimeoutError);
    expect((readError as TrendyolTimeoutError).outcomeUnknown).toBe(false);
    expect(fake.clock.now() - start).toBe(60_000);
  });
});
