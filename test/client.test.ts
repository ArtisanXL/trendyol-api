import { afterEach, describe, expect, it } from "vitest";
import {
  TrendyolApiError,
  TrendyolClient,
  TrendyolConfigError,
  TrendyolError,
  TrendyolRequestError,
  TrendyolTimeoutError,
} from "../src/index.ts";
import {
  createFakeTrendyol,
  createVirtualClock,
  type FakeTrendyol,
  hang,
  jsonResponse,
  status,
} from "../src/testing.ts";

const credentials = { sellerId: 12345, apiKey: "key", apiSecret: "secret" };

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

function make(options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {}) {
  const fake = createFakeTrendyol({ sellerId: 12345 });
  fakes.push(fake);
  const client = new TrendyolClient({ ...fake.clientOptions(), ...options });
  return { fake, client };
}

/** A client on a fresh fake whose `routes` answer 200 `{}`; the clock starts at 0. */
function makeRouted(
  options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {},
  ...routes: string[]
) {
  const fake = createFakeTrendyol({ sellerId: 12345, clock: { start: 0 } });
  fakes.push(fake);
  for (const route of routes) fake.route(route, () => jsonResponse({}));
  const client = new TrendyolClient({ ...fake.clientOptions(), ...options });
  return { fake, client, requests: fake.requests };
}

describe("raw front door", () => {
  it("sends a path with a literal {x} as is, never as a placeholder", async () => {
    const { fake, client } = makeRouted({}, "GET /a/{id}");

    await client.get("/a/{x}");

    expect(fake.requests[0]?.url.pathname).toBe("/integration/a/%7Bx%7D");
  });

  it("returns the payload unparsed, text included", async () => {
    const { fake, client } = makeRouted();
    fake.route("POST /a", [jsonResponse({ any: ["shape"] }), () => new Response("plain")]);

    expect(await client.post("/a")).toEqual({ any: ["shape"] });
    expect(await client.post("/a")).toBe("plain");
  });
});

describe("TrendyolClient", () => {
  it("rejects missing credentials", () => {
    expect(() => new TrendyolClient({ ...credentials, apiKey: "" })).toThrow(TrendyolError);
    expect(() => new TrendyolClient({ ...credentials, apiSecret: "" })).toThrow(TrendyolError);
    expect(() => new TrendyolClient({ ...credentials, sellerId: " " })).toThrow(TrendyolError);
  });

  it("sends Basic auth, User-Agent and query parameters", async () => {
    const { fake, client } = make({ integratorName: "Acme" });
    fake.route("GET /product/sellers/{sellerId}/products", () => jsonResponse({ ok: true }));

    const result = await client.get("/product/sellers/12345/products", {
      query: { page: 0, size: 50, barcode: undefined, approved: true },
    });

    expect(result).toEqual({ ok: true });
    const [request] = fake.requests;
    expect(request?.url.href).toBe(
      "https://apigw.trendyol.com/integration/product/sellers/12345/products?page=0&size=50&approved=true",
    );
    expect(request?.headers.authorization).toBe(
      `Basic ${Buffer.from("key:secret").toString("base64")}`,
    );
    expect(request?.headers["user-agent"]).toBe("12345 - Acme");
    expect(request?.method).toBe("GET");
  });

  it("strips any number of trailing slashes from baseUrl", async () => {
    const { fake, client } = make({
      baseUrl: `https://example.test/integration${"/".repeat(50_000)}`,
    });
    fake.route("GET /orders", () => jsonResponse({}));

    await client.get("orders");

    expect(fake.requests[0]?.url.href).toBe("https://example.test/integration/orders");
  });

  it("serializes JSON bodies", async () => {
    const { fake, client } = make();
    fake.route("POST /orders", () => jsonResponse({}));

    await client.post("orders", { body: { a: 1 } });

    const [request] = fake.requests;
    expect(request?.body).toEqual({ a: 1 });
    expect(request?.headers["content-type"]).toBe("application/json");
  });

  it("throws TrendyolApiError with the parsed body on non-2xx", async () => {
    const { fake, client } = make();
    fake.route("GET /orders", () => status(401, { message: "nope" }));

    const error = await client.get("orders").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TrendyolApiError);
    expect(error).toMatchObject({ status: 401, method: "GET", body: { message: "nope" } });
  });

  it("returns undefined for empty bodies and text for non-JSON bodies", async () => {
    const empty = make();
    empty.fake.route("DELETE /x", () => status(204));
    const text = make();
    text.fake.route("GET /x", () => new Response("plain", { status: 200 }));

    expect(await empty.client.delete("x")).toBeUndefined();
    expect(await text.client.get("x")).toBe("plain");
  });

  it("throws TrendyolTimeoutError when the request times out", async () => {
    const { fake, client } = make({ timeoutMs: 10 });
    fake.route("GET /slow", () => hang());

    await expect(client.get("slow")).rejects.toBeInstanceOf(TrendyolTimeoutError);
    expect(fake.clock.now() - (fake.requests[0]?.at ?? 0)).toBe(10);
  });

  it("propagates caller aborts untouched", async () => {
    const controller = new AbortController();
    const { fake, client } = make();
    // The caller aborts while the request is on the wire.
    fake.route("GET /x", (request) => {
      expect(request.outcome).toBe("pending");
      controller.abort(new Error("stop"));
      return hang();
    });

    await expect(client.get("x", { signal: controller.signal })).rejects.toThrow("stop");
    expect(fake.requests[0]?.outcome).toBe("aborted");
  });
});

describe("clock option", () => {
  it("cannot be combined with now or sleep", () => {
    const clock = createVirtualClock();
    expect(() => new TrendyolClient({ ...credentials, clock, now: () => 0 })).toThrow(
      TrendyolConfigError,
    );
    expect(() => new TrendyolClient({ ...credentials, clock, sleep: async () => {} })).toThrow(
      TrendyolConfigError,
    );
  });

  it("drives pacing sleeps", async () => {
    const { fake, client } = makeRouted(
      { pacing: { groups: { "product-write": { limit: 1, windowMs: 1_000 } } } },
      "POST /a",
      "POST /b",
    );
    await client.post("/a", { pacing: { group: "product-write" } });
    await client.post("/b", { pacing: { group: "product-write" } });
    expect(fake.clock.now()).toBe(1_000);
  });

  it("keeps the clock and its sleeps off the public client", () => {
    const client = new TrendyolClient({ ...credentials, clock: createVirtualClock() });
    expect("now" in client).toBe(false);
    expect("wait" in client).toBe(false);
  });
});

describe("baseUrl option", () => {
  it.each([
    ["an unparseable value", "not a url"],
    ["a relative path", "/integration"],
    ["a non-http(s) protocol", "ftp://apigw.trendyol.com/integration"],
    ["a javascript: URL", "javascript:alert(1)"],
    ["a user name", "https://user@apigw.trendyol.com/integration"],
    ["a user name and password", "https://user:pass@apigw.trendyol.com/integration"],
    ["a query string", "https://apigw.trendyol.com/integration?x=1"],
    ["an empty query string", "https://apigw.trendyol.com/integration?"],
    ["a fragment", "https://apigw.trendyol.com/integration#top"],
    ["an empty fragment", "https://apigw.trendyol.com/integration#"],
  ])("refuses a baseUrl with %s at construction", (_name, baseUrl) => {
    expect(() => new TrendyolClient({ ...credentials, baseUrl })).toThrow(TrendyolConfigError);
  });

  it.each([
    "http://localhost:8080",
    "http://localhost:8080/integration/",
    "https://stageapigw.trendyol.com/integration",
  ])("accepts the baseUrl %s", (baseUrl) => {
    expect(() => new TrendyolClient({ ...credentials, baseUrl })).not.toThrow();
  });
});

describe("sub-modules", () => {
  const DAY = 86_400_000;
  // Far from the wall clock, so a sub-module that read `Date.now()` instead of the client's clock would refuse
  // every window below as too old.
  const start = Date.UTC(2020, 5, 1);

  it("read the configured clock and look-back on their first call", async () => {
    const fake = createFakeTrendyol({ sellerId: 12345, clock: { start } });
    fakes.push(fake);
    fake.route("GET /order/sellers/{sellerId}/claims", () =>
      jsonResponse({ content: [], totalPages: 0 }),
    );
    const client = new TrendyolClient({ ...fake.clientOptions(), maxLookbackDays: 3 });

    const inside = { startDate: start - 2 * DAY, endDate: start };
    await expect(client.claims.getClaims(inside, { page: 0, size: 10 })).resolves.toBeDefined();
    const beyond = { startDate: start - 4 * DAY, endDate: start - 3 * DAY };
    await expect(client.claims.getClaims(beyond, { page: 0, size: 10 })).rejects.toThrow(
      TrendyolRequestError,
    );
    expect(fake.requests).toHaveLength(1);
  });
});
