import { afterEach, describe, expect, it } from "vitest";
import {
  PACING_GROUPS,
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

const CLAIM_ISSUE_REASONS = "GET /order/claim-issue-reasons";
const CLAIM_ITEM_AUDITS = "GET /order/sellers/{sellerId}/claims/items/{claimItemId}/audit";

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

/** Virtual time between consecutive requests: the pacing and backoff waits. */
const gaps = (fake: FakeTrendyol) =>
  fake.requests.slice(1).map((request, i) => request.at - (fake.requests[i]?.at ?? 0));

/** The waits a client slept between requests (gaps of zero are calls that went straight out). */
const sleeps = (fake: FakeTrendyol) => gaps(fake).filter((gap) => gap > 0);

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

describe("group pacing", () => {
  it("shares one window across endpoints of a group", async () => {
    const { fake, client } = make(
      { pacing: { groups: { "product-write": { limit: 2, windowMs: 1000 } } } },
      "POST /a",
      "POST /b",
      "POST /c",
    );
    await client.post("/a", { pacing: { group: "product-write" } });
    await client.post("/b", { pacing: { group: "product-write" } });
    expect(sleeps(fake)).toEqual([]);
    await client.post("/c", { pacing: { group: "product-write" } });
    expect(sleeps(fake)).toEqual([1000]);
  });

  it("uses the built-in 50k limit by default and the chosen tier otherwise", async () => {
    expect(PACING_GROUPS["claims-approve"]?.["50k"]).toBe(5);
    const a = make({}, "POST /a");
    for (let i = 0; i < 6; i++) await a.client.post("/a", { pacing: { group: "claims-approve" } });
    expect(sleeps(a.fake)).toEqual([60_000]);
    const b = make({ pacing: { tier: "unlimited" } }, "POST /a");
    for (let i = 0; i < 201; i++) await b.client.post("/a", { pacing: { group: "product-write" } });
    expect(sleeps(b.fake)).toEqual([]);
    const c = make({}, "POST /a");
    for (let i = 0; i < 201; i++) await c.client.post("/a", { pacing: { group: "product-write" } });
    expect(sleeps(c.fake)).toEqual([60_000]);
  });

  it("paces a call by every group it names", async () => {
    const { fake, client } = make(
      { pacing: { groups: { "claims-issue": { limit: 1, windowMs: 500 } } } },
      "POST /a/{id}",
    );
    const pacing = [{ group: "product-write" }, { group: "claims-issue" }] as const;
    await client.post("/a/1", { pacing });
    await client.post("/a/2", { pacing });
    expect(sleeps(fake)).toEqual([500]);
  });

  it("throws on a group missing from the table instead of leaving the call unpaced", async () => {
    const { client, requests } = make();
    await expect(client.post("/a", { pacing: { group: "typo" as never } })).rejects.toThrow(
      TrendyolConfigError,
    );
    expect(requests).toEqual([]);
  });

  it("rejects an unknown group even when pacing is off", async () => {
    const { client, requests } = make({ rateLimit: false });
    await expect(client.post("/a", { pacing: { group: "typo" as never } })).rejects.toThrow(
      TrendyolConfigError,
    );
    await expect(client.post("/a", { pacing: [{ group: "typo" as never }] })).rejects.toThrow(
      TrendyolConfigError,
    );
    expect(requests).toEqual([]);
  });

  it("rejects a null pacing, or a null entry, from a JS caller with TrendyolConfigError", async () => {
    const { client, requests } = make({ rateLimit: false });
    await expect(client.post("/a", { pacing: null as never })).rejects.toThrow(TrendyolConfigError);
    await expect(client.post("/a", { pacing: [null] as never })).rejects.toThrow(
      TrendyolConfigError,
    );
    expect(requests).toEqual([]);
  });

  it("fails to compile on a misspelled group, per call and per override", () => {
    // Type-level only: never called, `tsc` checks the directives (an unused one is an error).
    const typeOnly = () => {
      const { client } = make();
      // @ts-expect-error "typo" is not a PacingGroup
      void client.post("/a", { pacing: { group: "typo" } });
      // @ts-expect-error "typo" is not a PacingGroup
      make({ pacing: { groups: { typo: { limit: 1 } } } });
    };
    expect(typeOnly).toBeTypeOf("function");
  });

  it("paces the per-endpoint marker by the default window, through a declared endpoint", async () => {
    const { fake, client } = make({ rateLimit: { limit: 1, windowMs: 1000 } });
    fake.route(CLAIM_ISSUE_REASONS, () => jsonResponse([]));
    await client.claims.getClaimIssueReasons();
    await client.claims.getClaimIssueReasons();
    expect(sleeps(fake)).toEqual([1000]);
  });

  it("gives webhooks an untiered 50 per 10 s default and a 10 s override window", async () => {
    for (const tier of ["50k", "unlimited"] as const) {
      const { fake, client } = make({ pacing: { tier } }, "GET /w");
      for (let i = 0; i < 51; i++) await client.get("/w", { pacing: { group: "webhooks" } });
      expect(sleeps(fake)).toEqual([10_000]);
    }
    const { fake, client } = make({ pacing: { groups: { webhooks: { limit: 1 } } } }, "GET /w");
    await client.get("/w", { pacing: { group: "webhooks" } });
    await client.get("/w", { pacing: { group: "webhooks" } });
    expect(sleeps(fake)).toEqual([10_000]);
  });

  it("is off when rateLimit is false, and a group override of false skips the group", async () => {
    const off = make({ rateLimit: false }, "POST /a");
    for (let i = 0; i < 10; i++) await off.client.post("/a", { pacing: { group: "claims-issue" } });
    expect(sleeps(off.fake)).toEqual([]);
    const skip = make({ pacing: { groups: { "claims-issue": false } } }, "POST /a");
    for (let i = 0; i < 10; i++)
      await skip.client.post("/a", { pacing: { group: "claims-issue" } });
    expect(sleeps(skip.fake)).toEqual([]);
  });

  it("keys the default window by the declared template so per-id paths share it", async () => {
    const { fake, client } = make({ rateLimit: { limit: 1, windowMs: 1000 } });
    fake.route(CLAIM_ITEM_AUDITS, () => jsonResponse([]));
    await client.claims.getClaimItemAudits("ci-1");
    await client.claims.getClaimItemAudits("ci-2");
    expect(sleeps(fake)).toEqual([1000]);
  });

  it("keys the raw door's default window by the resolved path", async () => {
    const different = make({ rateLimit: { limit: 1, windowMs: 1000 } }, "GET /o/{id}");
    await different.client.get("/o/1");
    await different.client.get("/o/2");
    expect(sleeps(different.fake)).toEqual([]);

    const same = make({ rateLimit: { limit: 1, windowMs: 1000 } }, "GET /o/{id}");
    await same.client.get("/o/1");
    await same.client.get("/o/1");
    expect(sleeps(same.fake)).toEqual([1000]);
  });

  it("rejects bad pacing options", () => {
    expect(() => make({ pacing: { tier: "1k" as never } })).toThrow(TrendyolConfigError);
    expect(() => make({ pacing: { groups: { "qna-read": { limit: 0, windowMs: 1 } } } })).toThrow(
      TrendyolConfigError,
    );
    expect(() => make({ pacing: { groups: { g: { limit: 1 } } as never } })).toThrow(
      TrendyolConfigError,
    );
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
