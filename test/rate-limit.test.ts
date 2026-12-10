import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { TrendyolClient, type TrendyolClientOptions, TrendyolConfigError } from "../src/index.ts";
import { ORDER_STREAM_MIN_INTERVAL_MS } from "../src/orders.ts";
import {
  assertPacingGroup,
  GROUP_WINDOW_MS,
  PACING_GROUPS,
  PACING_WINDOW_MS,
  Pacer,
  type PacingConfig,
  type PacingWindow,
  pacingWindows,
  TIERS,
} from "../src/rate-limit.ts";
import {
  createFakeTrendyol,
  createVirtualClock,
  type FakeTrendyol,
  jsonResponse,
  rateLimited,
} from "../src/testing.ts";

const ANSWER = "POST /qna/sellers/{sellerId}/questions/{id}/answers";
const APPROVE = "PUT /order/sellers/{sellerId}/claims/{claimId}/items/approve";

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

const CLAIM_ISSUE_REASONS = "GET /order/claim-issue-reasons";
const CLAIM_ITEM_AUDITS = "GET /order/sellers/{sellerId}/claims/items/{claimItemId}/audit";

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

/** The waits a client slept between requests (gaps of zero are calls that went straight out). */
const sleeps = (fake: FakeTrendyol) => gaps(fake).filter((gap) => gap > 0);
describe("concurrent callers sharing a pacing window", () => {
  it("lets 2 of 5 concurrent calls through per 1000 ms window and resolves them all", async () => {
    const fake = createFakeTrendyol();
    const client = new TrendyolClient({
      ...fake.clientOptions(),
      pacing: { groups: { "qna-answer": { limit: 2, windowMs: 1_000 } } },
    });
    const start = fake.clock.now();

    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((id) => client.questions.answerQuestion(id, "x".repeat(10))),
    );

    expect(results).toHaveLength(5);
    const stamps = fake.requests.map((request) => request.at - start);
    expect(stamps).toEqual([0, 0, 1_000, 1_000, 2_000]);
    for (const from of stamps) {
      const inWindow = stamps.filter((at) => at >= from && at < from + 1_000);
      expect(inWindow.length).toBeLessThanOrEqual(2);
    }
    expect(fake.requests.every((request) => request.route === ANSWER)).toBe(true);
    fake.assertDone();
  });

  it("does not delay concurrent calls of one group behind another group's window", async () => {
    const fake = createFakeTrendyol();
    const client = new TrendyolClient({
      ...fake.clientOptions(),
      pacing: {
        groups: {
          "qna-answer": { limit: 1, windowMs: 1_000 },
          "claims-approve": { limit: 1, windowMs: 1_000 },
        },
      },
    });
    const start = fake.clock.now();

    await Promise.all([
      client.questions.answerQuestion(1, "x".repeat(10)),
      client.questions.answerQuestion(2, "x".repeat(10)),
      client.claims.approveClaimLineItems("c-1", ["i-1"]),
      client.claims.approveClaimLineItems("c-2", ["i-2"]),
    ]);

    const stampsOf = (route: string) =>
      fake.requests.filter((request) => request.route === route).map((r) => r.at - start);
    // Each group paces only its own calls: one shared window would have spread them over 3000 ms.
    expect(stampsOf(ANSWER)).toEqual([0, 1_000]);
    expect(stampsOf(APPROVE)).toEqual([0, 1_000]);
    fake.assertDone();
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

  it("lists exactly the tiers in the unknown-tier message", () => {
    let message = "";
    try {
      make({ pacing: { tier: "1k" as never } });
    } catch (error) {
      message = (error as Error).message;
    }
    const listed = message.slice(message.indexOf("must be ") + "must be ".length).split(/, | or /);
    expect(listed).toEqual([...TIERS]);
    expect(TIERS).toEqual(["50k", "75k", "150k", "500k", "unlimited"]);
  });

  it("documents every group window on PacingOptions.groups", () => {
    // `GROUP_WINDOW_MS` is internal (ADR-0012); its values reach callers only through this JSDoc.
    const source = readFileSync(new URL("../src/rate-limit.ts", import.meta.url), "utf8");
    const options = source.slice(source.indexOf("export interface PacingOptions"));
    const groups = options.slice(0, options.indexOf("groups?:"));
    const doc = groups.slice(groups.lastIndexOf("/**"));
    const ms = (value: number) => `${value.toLocaleString("en-US").replaceAll(",", "_")} ms`;
    expect(doc).toContain(ms(PACING_WINDOW_MS));
    const windows = Object.entries(GROUP_WINDOW_MS);
    expect(windows.length).toBeGreaterThan(0);
    for (const [group, windowMs] of windows) {
      expect(doc).toContain(`\`${group}\`: ${ms(windowMs as number)}`);
    }
  });

  it("rejects bad pacing options", () => {
    expect(() => make({ pacing: { tier: "1k" as never } })).toThrow(TrendyolConfigError);
    expect(() => make({ pacing: { groups: { "qna-read": { limit: 0, windowMs: 1 } } } })).toThrow(
      TrendyolConfigError,
    );
    expect(() => make({ pacing: { groups: { g: { limit: 1 } } as never } })).toThrow(
      "Unknown pacing group `g` in `pacing.groups`",
    );
  });
});

describe("pacingWindows", () => {
  const DEFAULT = { limit: 50, windowMs: 10_000 };
  const KEY = "GET /a";
  const config = (pacing?: PacingConfig["pacing"]): PacingConfig => ({
    rateLimit: DEFAULT,
    ...(pacing && { pacing }),
  });

  it.each<[string, Parameters<typeof pacingWindows>, PacingWindow[]]>([
    [
      "no pacing: the default window under the key",
      [KEY, undefined, undefined, config()],
      [{ key: KEY, rateLimit: DEFAULT, minIntervalMs: undefined }],
    ],
    [
      "ENDPOINT_PACING: the default window, with minIntervalMs",
      [KEY, "per-endpoint", 5_000, config()],
      [{ key: KEY, rateLimit: DEFAULT, minIntervalMs: 5_000 }],
    ],
    [
      "a group: the 50k tier limit per minute under the group name",
      [KEY, "claims-approve", undefined, config()],
      [
        {
          key: "claims-approve",
          rateLimit: { limit: 5, windowMs: 60_000 },
          minIntervalMs: undefined,
        },
      ],
    ],
    [
      "a group on another tier",
      [KEY, "product-write", undefined, config({ tier: "500k" })],
      [
        {
          key: "product-write",
          rateLimit: { limit: 500, windowMs: 60_000 },
          minIntervalMs: undefined,
        },
      ],
    ],
    [
      "a per-group override, windowMs defaulting to the group's window",
      [KEY, "webhooks", undefined, config({ groups: { webhooks: { limit: 3 } } })],
      [{ key: "webhooks", rateLimit: { limit: 3, windowMs: 10_000 }, minIntervalMs: undefined }],
    ],
    [
      "an override of false: no window",
      [KEY, "product-write", undefined, config({ groups: { "product-write": false } })],
      [],
    ],
    ["a null tier limit: no window", [KEY, "order-split", undefined, config({ tier: "500k" })], []],
    [
      "rateLimit false: no window, groups or not",
      [KEY, ["product-write", "claims-issue"], 5_000, { rateLimit: false }],
      [],
    ],
    [
      "several groups, minIntervalMs on the first window only",
      [KEY, ["claims-issue", "product-write"], 5_000, config()],
      [
        { key: "claims-issue", rateLimit: { limit: 5, windowMs: 60_000 }, minIntervalMs: 5_000 },
        {
          key: "product-write",
          rateLimit: { limit: 200, windowMs: 60_000 },
          minIntervalMs: undefined,
        },
      ],
    ],
    [
      "a switched-off first group hands minIntervalMs to the next window",
      [KEY, ["order-split", "product-write"], 5_000, config({ tier: "500k" })],
      [{ key: "product-write", rateLimit: { limit: 500, windowMs: 60_000 }, minIntervalMs: 5_000 }],
    ],
  ])("%s", (_name, args, expected) => {
    expect(pacingWindows(...args)).toEqual(expected);
  });

  it("rejects an unknown group, also when rateLimit is false", () => {
    for (const rateLimit of [DEFAULT, false] as const) {
      expect(() => pacingWindows(KEY, "typo" as never, undefined, { rateLimit })).toThrow(
        TrendyolConfigError,
      );
      expect(() => pacingWindows(KEY, [undefined] as never, undefined, { rateLimit })).toThrow(
        TrendyolConfigError,
      );
    }
  });

  it("names the unknown group", () => {
    expect(() => assertPacingGroup("typo")).toThrow("Unknown pacing group `typo`");
    expect(() => assertPacingGroup("webhooks")).not.toThrow();
  });
});

describe("Pacer", () => {
  function pacer(start = 0) {
    const clock = createVirtualClock({ start, auto: false });
    return {
      clock,
      pacer: new Pacer(
        () => clock.now(),
        (ms, signal) => clock.sleep(ms, signal),
      ),
    };
  }
  const window = (key: string, limit: number, windowMs = 1_000, minIntervalMs?: number) => ({
    key,
    rateLimit: { limit, windowMs },
    minIntervalMs,
  });

  /** Resolves to the virtual time `acquire` returned at, or `pending` if it has not by the next macrotask. */
  async function settled(promise: Promise<number>): Promise<number | "pending"> {
    return Promise.race([promise, new Promise<"pending">((r) => setImmediate(() => r("pending")))]);
  }

  it("stamps no window until every window has room, then stamps all at one instant", async () => {
    const { clock, pacer: p } = pacer();
    const a = window("a", 2);
    const b = window("b", 1);
    await p.acquire([b]);
    await clock.advance(400);

    const both = p.acquire([a, b]).then(() => clock.now());
    await clock.advance(100);
    // B is full until 1000. A must still have both slots: two calls on A alone go straight out.
    const aloneAt = clock.now();
    await p.acquire([a]);
    expect(clock.now()).toBe(aloneAt);
    await clock.advance(600);
    expect(await both).toBe(1_000);
    // Both windows were stamped at 1000: A is now full (stamps 500 and 1000), B too.
    const nextA = p.acquire([a]).then(() => clock.now());
    const nextB = p.acquire([b]).then(() => clock.now());
    await clock.advance(1_000);
    expect(await nextA).toBe(1_500);
    expect(await nextB).toBe(2_000);
  });

  it("re-checks every window after a sleep, so a slot taken meanwhile is waited for", async () => {
    const { clock, pacer: p } = pacer();
    const a = window("a", 1);
    const b = window("b", 1);
    await p.acquire([b]);
    const both = p.acquire([a, b]).then(() => clock.now());
    // While `both` waits for B, another call takes A's only slot.
    await clock.advance(500);
    await p.acquire([a]);
    await clock.advance(2_000);
    expect(await both).toBe(1_500);
  });

  it("takes no slot in any window when the caller aborts during the wait", async () => {
    const { clock, pacer: p } = pacer();
    const a = window("a", 1);
    const b = window("b", 1);
    await p.acquire([b]);
    const controller = new AbortController();
    const reason = new Error("stop");
    const both = p.acquire([a, b], controller.signal);
    await clock.advance(200);
    controller.abort(reason);
    await expect(both).rejects.toBe(reason);
    expect(await settled(p.acquire([a]).then(() => clock.now()))).toBe(200);
    // B still holds only its first stamp (at 0), so it has room again at 1000, not later.
    const nextB = p.acquire([b]).then(() => clock.now());
    await clock.advance(800);
    expect(await nextB).toBe(1_000);
  });

  it("rejects at once on an already aborted signal, taking no slot", async () => {
    const { clock, pacer: p } = pacer();
    const a = window("a", 1);
    const reason = new Error("stop");
    await expect(p.acquire([a], AbortSignal.abort(reason))).rejects.toBe(reason);
    expect(await settled(p.acquire([a]).then(() => clock.now()))).toBe(0);
  });

  it("drops a key's window once it has fully expired", async () => {
    const { clock, pacer: p } = pacer();
    for (let id = 0; id < 100; id++) await p.acquire([window(`GET /o/${id}`, 50, 1_000)]);
    expect(p.size).toBe(100);

    await clock.advance(999);
    await p.acquire([window("other", 50, 1_000)]);
    expect(p.size).toBe(101);

    await clock.advance(1);
    await p.acquire([window("other", 50, 1_000)]);
    expect(p.size).toBe(1);
  });

  it("keeps a window until its minimum interval has passed too", async () => {
    const { clock, pacer: p } = pacer();
    await p.acquire([window("slow", 50, 1_000, 5_000)]);
    await clock.advance(4_999);
    await p.acquire([window("other", 50, 1_000)]);
    expect(p.size).toBe(2);
    // The interval is still enforced: the next call on `slow` waits the last millisecond.
    const next = p.acquire([window("slow", 50, 1_000, 5_000)]).then(() => clock.now());
    await clock.advance(1);
    expect(await next).toBe(5_000);

    await clock.advance(5_000);
    await p.acquire([window("other", 50, 1_000)]);
    expect(p.size).toBe(1);
  });
});
