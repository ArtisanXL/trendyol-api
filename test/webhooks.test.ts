import { describe, expect, it } from "vitest";
import {
  TrendyolApiError,
  TrendyolClient,
  TrendyolMalformedResponseError,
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

function make(respond?: Parameters<typeof createRecordingFetch>[0]) {
  const recorder = createRecordingFetch(respond);
  const client = new TrendyolClient({
    sellerId: 12345,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    fetch: recorder.fetch,
  });
  return { client, ...recorder };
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
    await client.webhooks.update(webhookId, { url: FAKE_URL, authenticationType: "API_KEY" });
    expect(JSON.parse(requests[0]?.body as string)).toEqual({
      url: FAKE_URL,
      authenticationType: "API_KEY",
    });
  });

  it("validates the body and the id before sending", async () => {
    const { client, requests } = make(() => empty());
    await expect(
      client.webhooks.update(webhookId, { ...apiKey, url: "http://hooks.example.invalid" }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(client.webhooks.update("..", apiKey)).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(client.webhooks.update("", apiKey)).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(0);
  });

  it("encodes the id as one path segment", async () => {
    const { client, requests } = make(() => empty());
    await client.webhooks.update("a/b?c", apiKey);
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
      () => client.webhooks.update(webhookId, apiKey),
    ]) {
      const error = await call().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TrendyolApiError);
      expect((error as TrendyolApiError).status).toBe(404);
      expect((error as TrendyolApiError).body).toEqual(notFoundError);
    }
  });
});
