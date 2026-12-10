import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  TrendyolApiError,
  TrendyolClient,
  TrendyolMalformedResponseError,
  TrendyolRateLimitError,
  TrendyolRequestError,
} from "../src/index.ts";
import {
  webhookErrorCaptures,
  webhookListCapture,
  webhookWriteOutcomes,
} from "../src/testing/captures/webhook-crud.ts";
import {
  createFakeTrendyol,
  type FakeHandler,
  type FakeTrendyol,
  jsonResponse,
  networkError,
  rateLimited,
  status,
} from "../src/testing.ts";
import {
  createdAnswer,
  FAKE_API_KEY,
  FAKE_PASSWORD,
  FAKE_URL,
  FAKE_USERNAME,
  listedWebhook,
  notFoundError,
  webhookId,
} from "./fixtures/webhooks.ts";

const WEBHOOK_ROUTES = [
  "GET /webhook/sellers/{sellerId}/webhooks",
  "POST /webhook/sellers/{sellerId}/webhooks",
  "PUT /webhook/sellers/{sellerId}/webhooks/{id}",
  "DELETE /webhook/sellers/{sellerId}/webhooks/{id}",
  "PUT /webhook/sellers/{sellerId}/webhooks/{id}/activate",
  "PUT /webhook/sellers/{sellerId}/webhooks/{id}/deactivate",
];

let fake: FakeTrendyol;
let client: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol({ sellerId: 12345 });
  client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
});

afterEach(() => fake.assertDone());

/** Every webhook route answers with `handler`. */
function answer(handler: FakeHandler): void {
  for (const route of WEBHOOK_ROUTES) fake.route(route, handler);
}

/** Virtual time between consecutive requests. */
const gaps = () => fake.requests.slice(1).map((r, i) => r.at - (fake.requests[i]?.at ?? 0));

const basic = {
  url: FAKE_URL,
  authenticationType: "BASIC_AUTHENTICATION",
  username: FAKE_USERNAME,
  password: FAKE_PASSWORD,
} as const;
const apiKey = { url: FAKE_URL, authenticationType: "API_KEY", apiKey: FAKE_API_KEY } as const;
const base = "https://apigw.trendyol.com/integration/webhook/sellers/12345/webhooks";

describe("webhooks.list", () => {
  it("reads the webhook base path and drops url and credentials", async () => {
    answer(() =>
      jsonResponse([
        listedWebhook("a"),
        listedWebhook("b", { status: "PASSIVE", subscribedStatuses: null }),
      ]),
    );
    const list = await client.webhooks.list();
    expect(fake.requests[0]).toMatchObject({ method: "GET", url: new URL(base) });
    expect(list.map((w) => [w.id, w.status, w.subscribedStatuses])).toEqual([
      ["a", "ACTIVE", ["CREATED", "SHIPPED"]],
      ["b", "PASSIVE", []],
    ]);
    expect(JSON.stringify(list)).not.toMatch(/SECRET|invalid|fake-user|username|url/);
  });

  it("parses the stage capture", async () => {
    answer(() => jsonResponse(webhookListCapture));
    const list = await client.webhooks.list();
    expect(list).toHaveLength(2);
    expect(list[1]).toMatchObject({ authenticationType: "API_KEY", status: "PASSIVE" });
  });

  it("returns an empty list for an empty body", async () => {
    answer(() => status(200));
    expect(await client.webhooks.list()).toEqual([]);
  });

  it("is what the deprecated seller.getWebhooks returns", async () => {
    answer(() => jsonResponse([listedWebhook("a")]));
    expect(await client.seller.getWebhooks()).toEqual(await client.webhooks.list());
    expect(fake.requests.map((r) => r.url.href)).toEqual([base, base]);
  });
});

describe("webhooks.create", () => {
  it("posts basic credentials and returns the id", async () => {
    answer(() =>
      jsonResponse(webhookWriteOutcomes.create.body, {
        status: webhookWriteOutcomes.create.status,
      }),
    );
    const result = await client.webhooks.create({ ...basic, subscribedStatuses: ["CREATED"] });
    expect(result).toEqual({ id: "00000000-0000-4000-8000-000000000003" });
    expect(fake.requests[0]).toMatchObject({ method: "POST", url: new URL(base) });
    expect(fake.requests[0]?.body as Record<string, unknown>).toEqual({
      ...basic,
      subscribedStatuses: ["CREATED"],
    });
  });

  it("posts an API key webhook without a statuses list", async () => {
    answer(() => jsonResponse(createdAnswer, { status: 201 }));
    await client.webhooks.create(apiKey);
    expect(fake.requests[0]?.body as Record<string, unknown>).toEqual(apiKey);
  });

  it("sends only the documented fields", async () => {
    answer(() => jsonResponse(createdAnswer, { status: 201 }));
    await client.webhooks.create({ ...apiKey, extra: "x" } as never);
    expect(Object.keys(fake.requests[0]?.body as Record<string, unknown>)).toEqual([
      "url",
      "authenticationType",
      "apiKey",
    ]);
  });

  it("rejects invalid input before sending, without echoing any value", async () => {
    const bad: unknown[] = [
      null,
      { ...apiKey, url: "http://hooks.example.invalid/x" },
      { ...apiKey, url: "not a url" },
      { ...apiKey, url: "" },
      { ...apiKey, url: "ftp://hooks.example.invalid/x" },
      { ...apiKey, url: " https://hooks.example.invalid/x" },
      { ...apiKey, url: "https://hooks.example.invalid/x\n" },
      { ...apiKey, url: "https://hooks.example.invalid/x y" },
      { ...apiKey, url: "https://hooks.example.invalid/\u0000" },
      { ...apiKey, url: "https:a.invalid" },
      { ...apiKey, url: "https:///x" },
      { ...apiKey, url: "https:\\\\a.invalid" },
      { ...apiKey, url: "https://" },
      { ...apiKey, authenticationType: "NONE" },
      { url: FAKE_URL, authenticationType: "BASIC_AUTHENTICATION", username: FAKE_USERNAME },
      { url: FAKE_URL, authenticationType: "BASIC_AUTHENTICATION", password: FAKE_PASSWORD },
      { url: FAKE_URL, authenticationType: "API_KEY" },
      { ...apiKey, apiKey: "" },
      { ...apiKey, subscribedStatuses: "CREATED" },
      { ...apiKey, subscribedStatuses: [""] },
    ];
    for (const input of bad) {
      const error = await client.webhooks.create(input as never).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TrendyolRequestError);
      expect(String((error as Error).message)).not.toMatch(/invalid|fake-|ftp/);
    }
    expect(fake.requests).toHaveLength(0);
  });

  it("fails on an answer without an id", async () => {
    answer(() => jsonResponse({}, { status: 201 }));
    await expect(client.webhooks.create(apiKey)).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });

  it("surfaces Trendyol's 400 without credentials in the error", async () => {
    answer(() =>
      jsonResponse(webhookErrorCaptures.limitReached.body, {
        status: webhookErrorCaptures.limitReached.status,
      }),
    );
    const error = await client.webhooks.create(basic).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect((error as TrendyolApiError).status).toBe(400);
    const dump = JSON.stringify(error, Object.getOwnPropertyNames(error));
    expect(dump).not.toContain(FAKE_PASSWORD);
    expect(dump).not.toContain(FAKE_API_KEY);
    expect(dump).not.toContain("invalid");
  });

  it("does not retry a 5xx and flags a network failure as outcome unknown", async () => {
    answer(() => new Response("boom", { status: 500 }));
    await expect(client.webhooks.create(apiKey)).rejects.toBeInstanceOf(TrendyolApiError);
    expect(fake.requests).toHaveLength(1);
    answer(() => networkError("network down"));
    const error = await client.webhooks.create(apiKey).catch((e: unknown) => e);
    expect((error as { outcomeUnknown?: boolean }).outcomeUnknown).toBe(true);
    expect(fake.requests).toHaveLength(2);
  });
});

describe("webhooks.update", () => {
  it("puts the full replacement to the id path and resolves with nothing", async () => {
    answer(() => status(200));
    const result = await client.webhooks.update(webhookId, {
      ...apiKey,
      subscribedStatuses: ["PICKING"],
    });
    expect(result).toBeUndefined();
    expect(fake.requests[0]).toMatchObject({
      method: "PUT",
      url: new URL(`${base}/${webhookId}`),
    });
    expect(fake.requests[0]?.body as Record<string, unknown>).toEqual({
      ...apiKey,
      subscribedStatuses: ["PICKING"],
    });
  });

  it("accepts a body without credentials, which keeps the stored ones", async () => {
    answer(() => status(200));
    await client.webhooks.update(webhookId, {
      url: FAKE_URL,
      authenticationType: "API_KEY",
      subscribedStatuses: [],
    });
    expect(fake.requests[0]?.body as Record<string, unknown>).toEqual({
      url: FAKE_URL,
      authenticationType: "API_KEY",
      subscribedStatuses: [],
    });
  });

  it("requires subscribedStatuses, because omitting it would widen the subscription to all", async () => {
    answer(() => status(200));
    await expect(client.webhooks.update(webhookId, apiKey as never)).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(fake.requests).toHaveLength(0);
  });

  it("validates the body and the id before sending", async () => {
    answer(() => status(200));
    const full = { ...apiKey, subscribedStatuses: [] };
    await expect(
      client.webhooks.update(webhookId, { ...full, url: "http://hooks.example.invalid" }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(client.webhooks.update("..", full)).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(client.webhooks.update("", full)).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(fake.requests).toHaveLength(0);
  });

  it("encodes the id as one path segment", async () => {
    answer(() => status(200));
    await client.webhooks.update("a/b?c", { ...apiKey, subscribedStatuses: [] });
    expect(fake.requests[0]?.url.href).toBe(`${base}/a%2Fb%3Fc`);
  });
});

describe("webhooks.delete, activate and deactivate", () => {
  it("call the documented methods and paths", async () => {
    answer(() => status(200));
    await client.webhooks.delete(webhookId);
    await client.webhooks.activate(webhookId);
    await client.webhooks.deactivate(webhookId);
    expect(fake.requests.map((r) => [r.method, r.url.href.slice(base.length), r.body])).toEqual([
      ["DELETE", `/${webhookId}`, undefined],
      ["PUT", `/${webhookId}/activate`, undefined],
      ["PUT", `/${webhookId}/deactivate`, undefined],
    ]);
  });

  it("accepts the text/plain 200 OK the docs describe", async () => {
    answer(() => new Response("200 OK", { status: 200 }));
    await expect(client.webhooks.activate(webhookId)).resolves.toBeUndefined();
  });

  it("rejects an invalid id before sending", async () => {
    answer(() => status(200));
    for (const fn of [
      client.webhooks.delete,
      client.webhooks.activate,
      client.webhooks.deactivate,
    ]) {
      await expect(fn.call(client.webhooks, "..")).rejects.toBeInstanceOf(TrendyolRequestError);
    }
    expect(fake.requests).toHaveLength(0);
  });

  it("turn Trendyol's 404 into a TrendyolApiError with the body", async () => {
    answer(() => status(404, notFoundError));
    for (const call of [
      () => client.webhooks.delete(webhookId),
      () => client.webhooks.activate(webhookId),
      () => client.webhooks.deactivate(webhookId),
      () => client.webhooks.update(webhookId, { ...apiKey, subscribedStatuses: [] }),
    ]) {
      const error = await call().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TrendyolApiError);
      expect((error as TrendyolApiError).status).toBe(404);
      expect((error as TrendyolApiError).body).toEqual(notFoundError);
    }
  });
});

describe("url pre-check", () => {
  it("sends the url exactly as given, and lets userinfo pass (credentials belong in the fields)", async () => {
    answer(() => jsonResponse(createdAnswer, { status: 201 }));
    const url = "https://user:pw@hooks.example.invalid/a%20b?x=1#f";
    await client.webhooks.create({ ...apiKey, url });
    expect(fake.requests[0]?.body).toMatchObject({ url });
  });
});

const writes: [
  string,
  (c: TrendyolClient, o?: { retry?: boolean; signal?: AbortSignal }) => Promise<unknown>,
][] = [
  ["create", (c, o) => c.webhooks.create(apiKey, o)],
  ["update", (c, o) => c.webhooks.update(webhookId, { ...apiKey, subscribedStatuses: [] }, o)],
  ["delete", (c, o) => c.webhooks.delete(webhookId, o)],
  ["activate", (c, o) => c.webhooks.activate(webhookId, o)],
  ["deactivate", (c, o) => c.webhooks.deactivate(webhookId, o)],
];

describe("webhook write options and pacing", () => {
  it.each(writes)("%s: retries a 429 once, then succeeds", async (name, call) => {
    let n = 0;
    answer(() =>
      ++n === 1
        ? rateLimited({ retryAfter: 2 })
        : name === "create"
          ? jsonResponse(createdAnswer, { status: 201 })
          : status(200),
    );
    await call(client);
    expect(fake.requests).toHaveLength(2);
    expect(gaps()).toEqual([2000]);
  });

  it.each(writes)(
    "%s: retry:false throws TrendyolRateLimitError after one request",
    async (_n, call) => {
      answer(() => status(429));
      await expect(call(client, { retry: false })).rejects.toBeInstanceOf(TrendyolRateLimitError);
      expect(fake.requests).toHaveLength(1);
    },
  );

  it.each(writes)(
    "%s: a 5xx is not retried and a network failure has outcomeUnknown",
    async (_n, call) => {
      answer(() => new Response("x", { status: 503 }));
      await expect(call(client)).rejects.toBeInstanceOf(TrendyolApiError);
      expect(fake.requests).toHaveLength(1);
      answer(() => networkError("network down"));
      await expect(call(client)).rejects.toMatchObject({ outcomeUnknown: true });
      expect(fake.requests).toHaveLength(2);
    },
  );

  it.each(writes)("%s: an aborted signal stops the call", async (_n, call) => {
    answer(() => status(200));
    const controller = new AbortController();
    controller.abort();
    await expect(call(client, { signal: controller.signal })).rejects.toBeDefined();
    expect(fake.requests).toHaveLength(0);
  });

  it("list passes the signal on and aborts too", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(client.webhooks.list({ signal: controller.signal })).rejects.toBeDefined();
    expect(fake.requests).toHaveLength(0);
  });

  it("paces all six methods in one shared group", async () => {
    answer(() => jsonResponse([]));
    const paced = new TrendyolClient({
      ...fake.clientOptions(),
      rateLimit: { limit: 50, windowMs: 10_000 },
      pacing: { groups: { webhooks: { limit: 1, windowMs: 5000 } } },
    });
    await paced.webhooks.list();
    for (const [, call] of writes) {
      await call(paced).catch(() => undefined);
      expect(gaps().at(-1), "waits for the shared window").toBe(5000);
    }
    expect(gaps()).toEqual([5000, 5000, 5000, 5000, 5000]);
  });

  it("paces by default with the documented per-endpoint rate", async () => {
    answer(() => jsonResponse([]));
    const paced = new TrendyolClient({
      ...fake.clientOptions(),
      rateLimit: { limit: 50, windowMs: 10_000 },
    });
    for (let i = 0; i < 51; i++) await paced.webhooks.list();
    expect(gaps().some((gap) => gap > 0)).toBe(true);
  });
});

describe("secrets never leak through errors", () => {
  const TOKEN = "SECRET-IN-URL";
  const input = {
    url: `${FAKE_URL}?token=${TOKEN}`,
    authenticationType: "BASIC_AUTHENTICATION",
    username: FAKE_USERNAME,
    password: FAKE_PASSWORD,
    apiKey: FAKE_API_KEY,
  } as const;
  const dump = (error: unknown) => {
    const e = error as Error;
    return [e.message, String(e), e.stack, JSON.stringify(error, Object.getOwnPropertyNames(error))]
      .concat((error as { url?: string }).url ?? "")
      .join("\n");
  };

  it.each([400, 404, 500])(
    "a %i whose body echoes the request keeps secrets out of message, url, string and stack",
    async (status) => {
      answer((request) => new Response(JSON.stringify(request.body), { status }));
      for (const call of [
        () => client.webhooks.create(input),
        () => client.webhooks.update(webhookId, { ...input, subscribedStatuses: [] }),
      ]) {
        const error = (await call().catch((e: unknown) => e)) as TrendyolApiError;
        expect(error).toBeInstanceOf(TrendyolApiError);
        const { body, ...rest } = error as unknown as Record<string, unknown>;
        expect(body).toBeDefined();
        const text = JSON.stringify(rest) + error.message + String(error) + error.stack + error.url;
        for (const secret of [FAKE_PASSWORD, FAKE_API_KEY, TOKEN])
          expect(text).not.toContain(secret);
      }
    },
  );

  it("validation errors name fields only", async () => {
    const error = await client.webhooks
      .create({ ...input, url: `http://x.invalid/?token=${TOKEN}` })
      .catch((e: unknown) => e);
    for (const secret of [FAKE_PASSWORD, FAKE_API_KEY, TOKEN]) {
      expect(dump(error)).not.toContain(secret);
    }
  });
});
