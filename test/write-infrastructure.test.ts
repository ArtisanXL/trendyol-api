import { afterEach, describe, expect, it } from "vitest";
import {
  STAGE_BASE_URL,
  TrendyolApiError,
  TrendyolClient,
  TrendyolConfigError,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRequestError,
  TrendyolTimeoutError,
} from "../src/index.ts";
import { buildPath, numericPathId, pathSegment } from "../src/path.ts";
import {
  createFakeTrendyol,
  createVirtualClock,
  type FakeTrendyol,
  hang,
  jsonResponse,
  networkError,
  rateLimited,
  status,
} from "../src/testing.ts";

const credentials = { sellerId: 12345, apiKey: "key", apiSecret: "secret" };

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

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

  it("drives client.now() and pacing sleeps", async () => {
    const { client } = make(
      { pacing: { groups: { "product-write": { limit: 1, windowMs: 1_000 } } } },
      "POST /a",
      "POST /b",
    );
    await client.post("/a", { pacing: { group: "product-write" } });
    await client.post("/b", { pacing: { group: "product-write" } });
    expect(client.now()).toBe(1_000);
  });

  it("lets client.wait reject mid-sleep when its signal aborts", async () => {
    const clock = createVirtualClock({ start: 0, auto: false });
    const client = new TrendyolClient({ ...credentials, clock });
    const controller = new AbortController();
    const reason = new Error("stop");
    const waiting = client.wait(10_000, controller.signal);
    await clock.advance(4_000);
    controller.abort(reason);
    await expect(waiting).rejects.toBe(reason);
    expect(clock.now()).toBe(4_000);
  });
});

describe("path safety", () => {
  it("encodes ids structurally", () => {
    expect(pathSegment("a b/c?d#e")).toBe("a%20b%2Fc%3Fd%23e");
    expect(
      buildPath("/p/{sellerId}/x/{code}", { sellerId: 12345, code: "a/b" }, ["sellerId"]),
    ).toBe("/p/12345/x/a%2Fb");
  });

  it("rejects non-numeric ids and dot-segments", () => {
    for (const bad of ["12a", "", "-1", "1 2", "../1"]) {
      expect(() => numericPathId(bad)).toThrow(TrendyolRequestError);
    }
    for (const bad of ["..", ".", ""]) {
      expect(() => pathSegment(bad)).toThrow(TrendyolRequestError);
    }
    expect(() => buildPath("/x/{id}", {}, [])).toThrow(TrendyolRequestError);
  });

  it("refuses traversal, query and fragment in the final path before sending", async () => {
    const { client, requests } = make();
    for (const path of [
      "/a/../b",
      "/a/%2e%2e/b",
      "/a/./b",
      "/a?x=1",
      "/a#f",
      "/a/..\\b",
      "/a/%zz",
    ]) {
      await expect(client.get(path)).rejects.toBeInstanceOf(TrendyolRequestError);
    }
    expect(requests).toHaveLength(0);
  });
});

describe("error redaction", () => {
  it("masks query values in the url and message, and never attaches the request body", async () => {
    const { fake, client } = make();
    fake.route("POST /orders", [status(400, { error: "bad" })]);
    const error = (await client
      .post("/orders", { query: { barcode: "SECRET-1", page: 2 }, body: { tckn: "11111111111" } })
      .catch((e: unknown) => e)) as TrendyolApiError;
    expect(error.url).toBe("https://apigw.trendyol.com/integration/orders?barcode=***&page=***");
    expect(error.message).not.toContain("SECRET-1");
    const dump = JSON.stringify({ ...error, message: error.message, stack: error.stack });
    expect(dump).not.toContain("11111111111");
    expect(dump).not.toContain(Buffer.from("key:secret").toString("base64"));
  });
});
