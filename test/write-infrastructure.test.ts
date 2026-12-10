import { describe, expect, it } from "vitest";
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
import { createRecordingFetch, createVirtualClock } from "../src/testing.ts";

const credentials = { sellerId: 12345, apiKey: "key", apiSecret: "secret" };

function make(
  respond?: Parameters<typeof createRecordingFetch>[0],
  options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {},
) {
  const recorder = createRecordingFetch(respond);
  const sleeps: number[] = [];
  let clock = 0;
  const client = new TrendyolClient({
    ...credentials,
    fetch: recorder.fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    now: () => clock,
    random: () => 0,
    ...options,
  });
  return { client, sleeps, ...recorder };
}

const rateLimited = () => new Response("{}", { status: 429 });

describe("write request shape", () => {
  it("sends PATCH with a JSON body and Content-Type", async () => {
    const { client, requests } = make();
    await client.patch("/x/y", { body: { a: 1 } });
    expect(requests[0]).toMatchObject({ method: "PATCH", body: '{"a":1}' });
    expect(requests[0]?.url).toBe("https://apigw.trendyol.com/integration/x/y");
    expect(requests[0]?.headers["content-type"]).toBe("application/json");
  });

  it("exposes the stage host constant only", () => {
    expect(STAGE_BASE_URL).toBe("https://stageapigw.trendyol.com/integration");
  });

  it("sends multipart as is and leaves Content-Type to fetch", async () => {
    const { client, requests } = make();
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
    const { client, requests } = make(undefined, { headers: { "X-Env": "a", "X-Other": "1" } });
    await client.get("/a");
    await client.get("/b", { headers: { "X-Env": "b" } });
    expect(requests[0]?.headers["x-env"]).toBe("a");
    expect(requests[1]?.headers["x-env"]).toBe("b");
    expect(requests[1]?.headers["x-other"]).toBe("1");
  });

  it("rejects protected headers at construction and per request, in any case", async () => {
    for (const name of ["Authorization", "user-agent", "CONTENT-TYPE"]) {
      expect(() => make(undefined, { headers: { [name]: "x" } })).toThrow(TrendyolConfigError);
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
    for (const status of [400, 500, 502, 504]) {
      const { client, requests } = make(() => new Response("{}", { status }));
      await expect(client.post("/x", { body: {} })).rejects.toBeInstanceOf(TrendyolApiError);
      expect(requests).toHaveLength(1);
    }
  });

  it("retries 429 on writes and resends an identical body", async () => {
    const { client, requests } = make((_r, i) =>
      i < 2 ? rateLimited() : new Response("{}", { status: 200 }),
    );
    await client.post("/x", { body: { items: [1, 2] } });
    expect(requests.map((r) => r.body)).toEqual([
      '{"items":[1,2]}',
      '{"items":[1,2]}',
      '{"items":[1,2]}',
    ]);
  });

  it("resends the same multipart form on a 429 retry", async () => {
    const { client, requests } = make((_r, i) =>
      i === 0 ? rateLimited() : new Response("{}", { status: 200 }),
    );
    const form = new FormData();
    form.set("n", "1");
    await client.post("/x", { form });
    expect(requests).toHaveLength(2);
    expect(requests[0]?.body).toBe(form);
    expect(requests[1]?.body).toBe(form);
  });

  it("does not retry 429 with retry: false", async () => {
    const { client, requests } = make(rateLimited);
    await expect(client.post("/x", { body: {}, retry: false })).rejects.toBeInstanceOf(
      TrendyolRateLimitError,
    );
    expect(requests).toHaveLength(1);
  });

  it("marks network failures and timeouts of writes as outcomeUnknown, reads not", async () => {
    const failing = () => {
      throw new TypeError("socket hang up");
    };
    const write = make(failing);
    const writeError = await write.client.post("/x", { body: {} }).catch((e: unknown) => e);
    expect(writeError).toBeInstanceOf(TrendyolNetworkError);
    expect((writeError as TrendyolNetworkError).outcomeUnknown).toBe(true);

    const read = make(failing);
    const readError = await read.client.get("/x").catch((e: unknown) => e);
    expect((readError as TrendyolNetworkError).outcomeUnknown).toBe(false);
  });

  it("times out a request whose fetch never answers after timeoutMs of virtual time", async () => {
    const clock = createVirtualClock();
    // Never answers; tells the clock it hangs, so the client's timeout can fire.
    const hanging: typeof globalThis.fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        const signal = init?.signal as AbortSignal;
        clock.hang(signal);
        signal.addEventListener("abort", () => reject(signal.reason));
      });
    const client = new TrendyolClient({ ...credentials, fetch: hanging, clock, timeoutMs: 30_000 });

    const start = clock.now();
    const writeError = await client.put("/x", { body: {} }).catch((e: unknown) => e);
    expect(writeError).toBeInstanceOf(TrendyolTimeoutError);
    expect((writeError as TrendyolTimeoutError).outcomeUnknown).toBe(true);
    expect(clock.now() - start).toBe(30_000);

    const readError = await client.get("/x").catch((e: unknown) => e);
    expect(readError).toBeInstanceOf(TrendyolTimeoutError);
    expect((readError as TrendyolTimeoutError).outcomeUnknown).toBe(false);
    expect(clock.now() - start).toBe(60_000);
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
    const clock = createVirtualClock({ start: 0 });
    const client = new TrendyolClient({
      ...credentials,
      fetch: createRecordingFetch().fetch,
      clock,
      pacing: { groups: { "product-write": { limit: 1, windowMs: 1_000 } } },
    });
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
    const { client, sleeps } = make(undefined, {
      pacing: { groups: { "product-write": { limit: 2, windowMs: 1000 } } },
    });
    await client.post("/a", { pacing: { group: "product-write" } });
    await client.post("/b", { pacing: { group: "product-write" } });
    expect(sleeps).toEqual([]);
    await client.post("/c", { pacing: { group: "product-write" } });
    expect(sleeps).toEqual([1000]);
  });

  it("uses the built-in 50k limit by default and the chosen tier otherwise", async () => {
    expect(PACING_GROUPS["claims-approve"]?.["50k"]).toBe(5);
    const a = make(undefined);
    for (let i = 0; i < 6; i++) await a.client.post("/a", { pacing: { group: "claims-approve" } });
    expect(a.sleeps).toEqual([60_000]);
    const b = make(undefined, { pacing: { tier: "unlimited" } });
    for (let i = 0; i < 201; i++) await b.client.post("/a", { pacing: { group: "product-write" } });
    expect(b.sleeps).toEqual([]);
    const c = make(undefined);
    for (let i = 0; i < 201; i++) await c.client.post("/a", { pacing: { group: "product-write" } });
    expect(c.sleeps).toEqual([60_000]);
  });

  it("paces a call by every group it names", async () => {
    const { client, sleeps } = make(undefined, {
      pacing: { groups: { "claims-issue": { limit: 1, windowMs: 500 } } },
    });
    const pacing = [{ group: "product-write" }, { group: "claims-issue" }] as const;
    await client.post("/a/1", { pacing });
    await client.post("/a/2", { pacing });
    expect(sleeps).toEqual([500]);
  });

  it("throws on a group missing from the table instead of leaving the call unpaced", async () => {
    const { client, requests } = make();
    await expect(client.post("/a", { pacing: { group: "typo" as never } })).rejects.toThrow(
      TrendyolConfigError,
    );
    expect(requests).toEqual([]);
  });

  it("rejects an unknown group even when pacing is off", async () => {
    const { client, requests } = make(undefined, { rateLimit: false });
    await expect(client.post("/a", { pacing: { group: "typo" as never } })).rejects.toThrow(
      TrendyolConfigError,
    );
    await expect(client.post("/a", { pacing: [{ group: "typo" as never }] })).rejects.toThrow(
      TrendyolConfigError,
    );
    expect(requests).toEqual([]);
  });

  it("rejects a null pacing, or a null entry, from a JS caller with TrendyolConfigError", async () => {
    const { client, requests } = make(undefined, { rateLimit: false });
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
      make(undefined, { pacing: { groups: { typo: { limit: 1 } } } });
    };
    expect(typeOnly).toBeTypeOf("function");
  });

  it("paces the per-endpoint marker by the default window, through a declared endpoint", async () => {
    const { client, sleeps } = make(() => Response.json([]), {
      rateLimit: { limit: 1, windowMs: 1000 },
    });
    await client.claims.getClaimIssueReasons();
    await client.claims.getClaimIssueReasons();
    expect(sleeps).toEqual([1000]);
  });

  it("gives webhooks an untiered 50 per 10 s default and a 10 s override window", async () => {
    for (const tier of ["50k", "unlimited"] as const) {
      const { client, sleeps } = make(undefined, { pacing: { tier } });
      for (let i = 0; i < 51; i++) await client.get("/w", { pacing: { group: "webhooks" } });
      expect(sleeps).toEqual([10_000]);
    }
    const { client, sleeps } = make(undefined, {
      pacing: { groups: { webhooks: { limit: 1 } } },
    });
    await client.get("/w", { pacing: { group: "webhooks" } });
    await client.get("/w", { pacing: { group: "webhooks" } });
    expect(sleeps).toEqual([10_000]);
  });

  it("is off when rateLimit is false, and a group override of false skips the group", async () => {
    const off = make(undefined, { rateLimit: false });
    for (let i = 0; i < 10; i++) await off.client.post("/a", { pacing: { group: "claims-issue" } });
    expect(off.sleeps).toEqual([]);
    const skip = make(undefined, { pacing: { groups: { "claims-issue": false } } });
    for (let i = 0; i < 10; i++)
      await skip.client.post("/a", { pacing: { group: "claims-issue" } });
    expect(skip.sleeps).toEqual([]);
  });

  it("keys the default window by the declared template so per-id paths share it", async () => {
    const { client, sleeps } = make(() => Response.json([]), {
      rateLimit: { limit: 1, windowMs: 1000 },
    });
    await client.claims.getClaimItemAudits("ci-1");
    await client.claims.getClaimItemAudits("ci-2");
    expect(sleeps).toEqual([1000]);
  });

  it("keys the raw door's default window by the resolved path", async () => {
    const different = make(undefined, { rateLimit: { limit: 1, windowMs: 1000 } });
    await different.client.get("/o/1");
    await different.client.get("/o/2");
    expect(different.sleeps).toEqual([]);

    const same = make(undefined, { rateLimit: { limit: 1, windowMs: 1000 } });
    await same.client.get("/o/1");
    await same.client.get("/o/1");
    expect(same.sleeps).toEqual([1000]);
  });

  it("rejects bad pacing options", () => {
    expect(() => make(undefined, { pacing: { tier: "1k" as never } })).toThrow(TrendyolConfigError);
    expect(() =>
      make(undefined, { pacing: { groups: { "qna-read": { limit: 0, windowMs: 1 } } } }),
    ).toThrow(TrendyolConfigError);
    expect(() => make(undefined, { pacing: { groups: { g: { limit: 1 } } as never } })).toThrow(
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
    const { client } = make(() => new Response('{"error":"bad"}', { status: 400 }));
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
