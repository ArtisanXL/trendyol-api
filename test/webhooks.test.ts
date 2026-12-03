import { describe, expect, it } from "vitest";
import {
  TrendyolApiError,
  TrendyolClient,
  TrendyolMalformedResponseError,
  TrendyolRateLimitError,
  TrendyolRequestError,
} from "../src/index.ts";
import { createRecordingFetch } from "../src/testing.ts";
import {
  webhookErrorCaptures,
  webhookListCapture,
  webhookWriteOutcomes,
} from "./fixtures/live/webhook-crud.ts";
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

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const empty = (status = 200) => new Response(null, { status });

function make(
  respond?: Parameters<typeof createRecordingFetch>[0],
  options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {},
) {
  const recorder = createRecordingFetch(respond);
  const sleeps: number[] = [];
  let clock = 1_000_000;
  const client = new TrendyolClient({
    sellerId: 12345,
    apiKey: "key",
    apiSecret: "secret",
    fetch: recorder.fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    now: () => clock,
    random: () => 0,
    rateLimit: false,
    ...options,
  });
  return { client, sleeps, ...recorder };
}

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
    const { client, requests } = make(() =>
      json([
        listedWebhook("a"),
        listedWebhook("b", { status: "PASSIVE", subscribedStatuses: null }),
      ]),
    );
    const list = await client.webhooks.list();
    expect(requests[0]).toMatchObject({ method: "GET", url: base });
    expect(list.map((w) => [w.id, w.status, w.subscribedStatuses])).toEqual([
      ["a", "ACTIVE", ["CREATED", "SHIPPED"]],
      ["b", "PASSIVE", []],
    ]);
    expect(JSON.stringify(list)).not.toMatch(/SECRET|invalid|fake-user|username|url/);
  });

  it("parses the stage capture", async () => {
    const { client } = make(() => json(webhookListCapture));
    const list = await client.webhooks.list();
    expect(list).toHaveLength(2);
    expect(list[1]).toMatchObject({ authenticationType: "API_KEY", status: "PASSIVE" });
  });

  it("returns an empty list for an empty body and fails on a non-list", async () => {
    const empties = make(() => empty());
    expect(await empties.client.webhooks.list()).toEqual([]);
    const bad = make(() => json({ content: [] }));
    await expect(bad.client.webhooks.list()).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
  });

  it("is what the deprecated seller.getWebhooks returns", async () => {
    const { client, requests } = make(() => json([listedWebhook("a")]));
    expect(await client.seller.getWebhooks()).toEqual(await client.webhooks.list());
    expect(requests.map((r) => r.url)).toEqual([base, base]);
  });
});

describe("webhooks.create", () => {
  it("posts basic credentials and returns the id", async () => {
    const { client, requests } = make(() =>
      json(webhookWriteOutcomes.create.body, webhookWriteOutcomes.create.status),
    );
    const result = await client.webhooks.create({ ...basic, subscribedStatuses: ["CREATED"] });
    expect(result).toEqual({ id: "00000000-0000-4000-8000-000000000003" });
    expect(requests[0]).toMatchObject({ method: "POST", url: base });
    expect(JSON.parse(requests[0]?.body as string)).toEqual({
      ...basic,
      subscribedStatuses: ["CREATED"],
    });
  });

  it("posts an API key webhook without a statuses list", async () => {
    const { client, requests } = make(() => json(createdAnswer, 201));
    await client.webhooks.create(apiKey);
    expect(JSON.parse(requests[0]?.body as string)).toEqual(apiKey);
  });

  it("sends only the documented fields", async () => {
    const { client, requests } = make(() => json(createdAnswer, 201));
    await client.webhooks.create({ ...apiKey, extra: "x" } as never);
    expect(Object.keys(JSON.parse(requests[0]?.body as string))).toEqual([
      "url",
      "authenticationType",
      "apiKey",
    ]);
  });

  it("rejects invalid input before sending, without echoing any value", async () => {
    const { client, requests } = make();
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
    expect(requests).toHaveLength(0);
  });

  it("fails on an answer without an id", async () => {
    const { client } = make(() => json({}, 201));
    await expect(client.webhooks.create(apiKey)).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });

  it("surfaces Trendyol's 400 without credentials in the error", async () => {
    const { client } = make(() =>
      json(webhookErrorCaptures.limitReached.body, webhookErrorCaptures.limitReached.status),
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
    const serverError = make(() => new Response("boom", { status: 500 }));
    await expect(serverError.client.webhooks.create(apiKey)).rejects.toBeInstanceOf(
      TrendyolApiError,
    );
    expect(serverError.requests).toHaveLength(1);
    const down = make(() => {
      throw new TypeError("network down");
    });
    const error = await down.client.webhooks.create(apiKey).catch((e: unknown) => e);
    expect((error as { outcomeUnknown?: boolean }).outcomeUnknown).toBe(true);
    expect(down.requests).toHaveLength(1);
  });
});

describe("webhooks.update", () => {
  it("puts the full replacement to the id path and resolves with nothing", async () => {
    const { client, requests } = make(() => empty());
    const result = await client.webhooks.update(webhookId, {
      ...apiKey,
      subscribedStatuses: ["PICKING"],
    });
    expect(result).toBeUndefined();
    expect(requests[0]).toMatchObject({ method: "PUT", url: `${base}/${webhookId}` });
    expect(JSON.parse(requests[0]?.body as string)).toEqual({
      ...apiKey,
      subscribedStatuses: ["PICKING"],
    });
  });

  it("accepts a body without credentials, which keeps the stored ones", async () => {
    const { client, requests } = make(() => empty());
    await client.webhooks.update(webhookId, {
      url: FAKE_URL,
      authenticationType: "API_KEY",
      subscribedStatuses: [],
    });
    expect(JSON.parse(requests[0]?.body as string)).toEqual({
      url: FAKE_URL,
      authenticationType: "API_KEY",
      subscribedStatuses: [],
    });
  });

  it("requires subscribedStatuses, because omitting it would widen the subscription to all", async () => {
    const { client, requests } = make(() => empty());
    await expect(client.webhooks.update(webhookId, apiKey as never)).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
  });

  it("validates the body and the id before sending", async () => {
    const { client, requests } = make(() => empty());
    const full = { ...apiKey, subscribedStatuses: [] };
    await expect(
      client.webhooks.update(webhookId, { ...full, url: "http://hooks.example.invalid" }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(client.webhooks.update("..", full)).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(client.webhooks.update("", full)).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(0);
  });

  it("encodes the id as one path segment", async () => {
    const { client, requests } = make(() => empty());
    await client.webhooks.update("a/b?c", { ...apiKey, subscribedStatuses: [] });
    expect(requests[0]?.url).toBe(`${base}/a%2Fb%3Fc`);
  });
});

describe("webhooks.delete, activate and deactivate", () => {
  it("call the documented methods and paths", async () => {
    const { client, requests } = make(() => empty());
    await client.webhooks.delete(webhookId);
    await client.webhooks.activate(webhookId);
    await client.webhooks.deactivate(webhookId);
    expect(requests.map((r) => [r.method, r.url.slice(base.length), r.body])).toEqual([
      ["DELETE", `/${webhookId}`, undefined],
      ["PUT", `/${webhookId}/activate`, undefined],
      ["PUT", `/${webhookId}/deactivate`, undefined],
    ]);
  });

  it("accepts the text/plain 200 OK the docs describe", async () => {
    const { client } = make(() => new Response("200 OK", { status: 200 }));
    await expect(client.webhooks.activate(webhookId)).resolves.toBeUndefined();
  });

  it("rejects an invalid id before sending", async () => {
    const { client, requests } = make(() => empty());
    for (const fn of [
      client.webhooks.delete,
      client.webhooks.activate,
      client.webhooks.deactivate,
    ]) {
      await expect(fn.call(client.webhooks, "..")).rejects.toBeInstanceOf(TrendyolRequestError);
    }
    expect(requests).toHaveLength(0);
  });

  it("turn Trendyol's 404 into a TrendyolApiError with the body", async () => {
    const { client } = make(() => json(notFoundError, 404));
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
    const { client, requests } = make(() => json(createdAnswer, 201));
    const url = "https://user:pw@hooks.example.invalid/a%20b?x=1#f";
    await client.webhooks.create({ ...apiKey, url });
    expect(JSON.parse(requests[0]?.body as string).url).toBe(url);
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
    const { client, requests, sleeps } = make(() =>
      ++n === 1
        ? new Response(null, { status: 429, headers: { "retry-after": "2" } })
        : name === "create"
          ? json(createdAnswer, 201)
          : empty(),
    );
    await call(client);
    expect(requests).toHaveLength(2);
    expect(sleeps).toContain(2000);
  });

  it.each(writes)(
    "%s: retry:false throws TrendyolRateLimitError after one request",
    async (_n, call) => {
      const { client, requests } = make(() => empty(429));
      await expect(call(client, { retry: false })).rejects.toBeInstanceOf(TrendyolRateLimitError);
      expect(requests).toHaveLength(1);
    },
  );

  it.each(writes)(
    "%s: a 5xx is not retried and a network failure has outcomeUnknown",
    async (_n, call) => {
      const five = make(() => new Response("x", { status: 503 }));
      await expect(call(five.client)).rejects.toBeInstanceOf(TrendyolApiError);
      expect(five.requests).toHaveLength(1);
      const down = make(() => {
        throw new TypeError("network down");
      });
      await expect(call(down.client)).rejects.toMatchObject({ outcomeUnknown: true });
      expect(down.requests).toHaveLength(1);
    },
  );

  it.each(writes)("%s: an aborted signal stops the call", async (_n, call) => {
    const { client, requests } = make(() => empty());
    const controller = new AbortController();
    controller.abort();
    await expect(call(client, { signal: controller.signal })).rejects.toBeDefined();
    expect(requests).toHaveLength(0);
  });

  it("list passes the signal on and aborts too", async () => {
    const { client, requests } = make(() => json([]));
    const controller = new AbortController();
    controller.abort();
    await expect(client.webhooks.list({ signal: controller.signal })).rejects.toBeDefined();
    expect(requests).toHaveLength(0);
  });

  it("paces all six methods in one shared group", async () => {
    const { client, sleeps } = make(() => json([]), {
      rateLimit: { limit: 50, windowMs: 10_000 },
      pacing: { groups: { webhooks: { limit: 1, windowMs: 5000 } } },
    });
    await client.webhooks.list();
    for (const [, call] of writes) {
      sleeps.length = 0;
      await call(client).catch(() => undefined);
      expect(sleeps, "waits for the shared window").toEqual([5000]);
    }
  });

  it("paces by default with the documented per-endpoint rate", async () => {
    const { client, sleeps } = make(() => json([]), { rateLimit: { limit: 50, windowMs: 10_000 } });
    for (let i = 0; i < 51; i++) await client.webhooks.list();
    expect(sleeps.length).toBeGreaterThan(0);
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
      const { client } = make((request) => new Response(String(request.body), { status }));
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
    const { client } = make();
    const error = await client.webhooks
      .create({ ...input, url: `http://x.invalid/?token=${TOKEN}` })
      .catch((e: unknown) => e);
    for (const secret of [FAKE_PASSWORD, FAKE_API_KEY, TOKEN]) {
      expect(dump(error)).not.toContain(secret);
    }
  });
});
