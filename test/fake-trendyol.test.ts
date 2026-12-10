import { describe, expect, it } from "vitest";
import { stripTrailingSlashes } from "../src/base-urls.ts";
import { DAY_MS } from "../src/dates.ts";
import {
  TrendyolApiError,
  TrendyolClient,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRedirectError,
  TrendyolTimeoutError,
} from "../src/index.ts";
import { categoryTreeReads } from "../src/testing/captures/category-tree.ts";
import { stageSplitSamePackage } from "../src/testing/captures/stage-errors.ts";
import {
  batchResultCaptures,
  claimCaptures,
  createFakeTrendyol,
  delay,
  hang,
  hangBody,
  jsonResponse,
  networkError,
  paymentOrderCaptures,
  rateLimited,
  stageError,
  stageTestOrderCaptures,
  status,
} from "../src/testing.ts";

const BOX_INFO = "PUT /order/sellers/{sellerId}/shipment-packages/{packageId}/box-info";
const QUESTION = "GET /qna/sellers/{sellerId}/questions/{id}";

function setup(options: Parameters<typeof createFakeTrendyol>[0] = {}) {
  const fake = createFakeTrendyol(options);
  const client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
  return { fake, client };
}

describe("fake Trendyol routing", () => {
  it("answers a write route with 200 {} by default and logs the request", async () => {
    const fake = createFakeTrendyol();
    const client = new TrendyolClient(fake.clientOptions());

    await client.orders.updateBoxInfo(7, { boxQuantity: 2, deci: 3 });

    expect(fake.requests).toHaveLength(1);
    const [request] = fake.requests;
    expect(request).toMatchObject({
      method: "PUT",
      route: BOX_INFO,
      params: { sellerId: "1111", packageId: "7" },
      query: {},
      body: { boxQuantity: 2, deci: 3 },
      at: fake.clock.now(),
      outcome: "answered",
    });
    expect(request?.url.pathname).toBe(
      "/integration/order/sellers/1111/shipment-packages/7/box-info",
    );
    expect(request?.headers["user-agent"]).toBe("1111 - SelfIntegration");
    fake.assertDone();
  });

  it("refuses an unknown route with a descriptive error and logs it as unmatched", async () => {
    const { fake, client } = setup();

    const error = await client.post("/no/such/path").catch((e: unknown) => e);

    // The client wraps whatever fetch throws, so assertDone is what makes the miss visible.
    expect(error).toBeInstanceOf(TrendyolNetworkError);
    expect(String((error as TrendyolNetworkError).cause)).toContain(
      "no route for POST /integration/no/such/path",
    );
    expect(fake.requests[0]).toMatchObject({ route: undefined, outcome: "unmatched" });
    expect(() => fake.assertDone()).toThrow(/no route for POST \/integration\/no\/such\/path/);
  });

  it("matches the stage host and paths without the /integration prefix", async () => {
    const fake = createFakeTrendyol();
    for (const base of [
      "https://stageapigw.trendyol.com/integration",
      "https://apigw.trendyol.com",
      "https://forwarder.example/integration",
    ]) {
      const client = new TrendyolClient({ ...fake.clientOptions(), baseUrl: base });
      await client.orders.updateBoxInfo(7, { deci: 1 });
    }
    expect(fake.requests.map((r) => r.route)).toEqual([BOX_INFO, BOX_INFO, BOX_INFO]);
    fake.assertDone();
  });

  it("drops trailing slashes from its base URL", () => {
    const fake = createFakeTrendyol({ baseUrl: "https://forwarder.example/integration///" });
    expect(fake.clientOptions().baseUrl).toBe("https://forwarder.example/integration");
  });

  it("strips trailing slashes in linear time, even after a long run of slashes", () => {
    expect(stripTrailingSlashes("https://x.example/integration//")).toBe(
      "https://x.example/integration",
    );
    expect(stripTrailingSlashes("///")).toBe("");
    const long = `${"/".repeat(100_000)}x`;
    const start = performance.now();
    expect(stripTrailingSlashes(long)).toBe(long);
    expect(stripTrailingSlashes(`${long}${"/".repeat(100_000)}`)).toBe(long);
    // The loop takes well under 1 ms here; the polynomial regex it replaced (/\/+$/) takes
    // seconds on this input. The wide bound keeps slow CI machines green and still catches it.
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("matches only its own base URL with strictHost", async () => {
    const fake = createFakeTrendyol({
      baseUrl: "https://stageapigw.trendyol.com/integration",
      strictHost: true,
    });
    await new TrendyolClient(fake.clientOptions()).orders.updateBoxInfo(7, { deci: 1 });
    const production = new TrendyolClient({
      ...fake.clientOptions(),
      baseUrl: "https://apigw.trendyol.com/integration",
    });
    await expect(production.orders.updateBoxInfo(7, { deci: 1 })).rejects.toThrow(
      TrendyolNetworkError,
    );
    expect(fake.requests.map((r) => r.outcome)).toEqual(["answered", "unmatched"]);
  });

  it("prefers a literal segment over a path parameter", async () => {
    const { fake } = setup();
    const answered: string[] = [];
    fake.route("GET /member/countries/domestic/TR/cities", () => {
      answered.push("TR");
      return jsonResponse([]);
    });
    fake.route("GET /member/countries/{countryCode}/cities", () => {
      answered.push("by code");
      return jsonResponse([]);
    });
    const client = new TrendyolClient(fake.clientOptions());
    await client.location.getTurkeyCities();
    await client.location.getCitiesByCountry("AE");
    expect(answered).toEqual(["TR", "by code"]);
  });

  it("lets a route handler replace the built-in default and adds unknown routes", async () => {
    const { fake, client } = setup();
    fake.route(BOX_INFO, (request) => status(400, { echoed: request.params.packageId }));
    fake.route("GET /custom/{id}", (request) => jsonResponse({ id: request.params.id }));

    await expect(client.orders.updateBoxInfo(9, { deci: 1 })).rejects.toMatchObject({
      status: 400,
      body: { echoed: "9" },
    });
    await expect(client.get("/custom/42")).resolves.toEqual({ id: "42" });
  });

  it("serves a route's reply queue in order, then treats the request as unmatched", async () => {
    const { fake, client } = setup();
    fake.route(BOX_INFO, [status(200), status(400, { errors: [] })]);

    await client.orders.updateBoxInfo(1, { deci: 1 });
    await expect(client.orders.updateBoxInfo(1, { deci: 1 })).rejects.toBeInstanceOf(
      TrendyolApiError,
    );
    await expect(client.orders.updateBoxInfo(1, { deci: 1 })).rejects.toBeInstanceOf(
      TrendyolNetworkError,
    );
    expect(fake.requests.map((r) => r.outcome)).toEqual(["answered", "answered", "unmatched"]);
    expect(() => fake.assertDone()).toThrow(/no replies left/);
  });

  it("passes a raw Response through untouched", async () => {
    const { fake, client } = setup();
    const opaque = Object.assign(new Response(null, { status: 200 }), {});
    Object.defineProperty(opaque, "type", { value: "opaqueredirect" });
    fake.route(BOX_INFO, () => opaque);

    await expect(client.orders.updateBoxInfo(1, { deci: 1 })).rejects.toBeInstanceOf(
      TrendyolRedirectError,
    );
  });
});

describe("fake Trendyol scripts", () => {
  it("serves scripted steps before the route's answer, calling function steps once", async () => {
    const { fake, client } = setup();
    fake.script(BOX_INFO, stageError(stageSplitSamePackage), (request) =>
      jsonResponse({ packageId: request.params.packageId }),
    );

    await expect(client.orders.updateBoxInfo(5, { deci: 1 })).rejects.toMatchObject({
      status: 400,
      body: stageSplitSamePackage,
    });
    await expect(client.put("/order/sellers/1111/shipment-packages/6/box-info")).resolves.toEqual({
      packageId: "6",
    });
    await expect(client.put("/order/sellers/1111/shipment-packages/7/box-info")).resolves.toEqual(
      {},
    );
    fake.assertDone();
  });

  it("fails assertDone while a scripted step is unused", async () => {
    const { fake, client } = setup();
    fake.script(BOX_INFO, status(200), status(200));
    await client.orders.updateBoxInfo(1, { deci: 1 });
    expect(() => fake.assertDone()).toThrow(/1 scripted step\(s\) on PUT \/order\/sellers/);
  });

  it("fails assertDone while a route's reply queue still holds replies", async () => {
    const { fake, client } = setup();
    fake.route(BOX_INFO, [status(200), status(200), status(200)]);
    await client.orders.updateBoxInfo(1, { deci: 1 });
    expect(() => fake.assertDone()).toThrow(/2 queued reply\(ies\) on PUT \/order\/sellers/);

    await client.orders.updateBoxInfo(1, { deci: 1 });
    await client.orders.updateBoxInfo(1, { deci: 1 });
    fake.assertDone();
  });

  it("serves stage capture bodies with their status", async () => {
    const { fake, client } = setup();
    const { unknownPackage } = stageTestOrderCaptures.errors;
    fake.script(BOX_INFO, stageError(unknownPackage.body, { status: unknownPackage.status }));
    await expect(client.orders.updateBoxInfo(1, { deci: 1 })).rejects.toMatchObject({
      status: 404,
      body: unknownPackage.body,
    });
  });
});

describe("fake Trendyol on the virtual clock", () => {
  it("lets the client retry a 429 after its Retry-After in virtual time", async () => {
    const { fake, client } = setup();
    fake.script(BOX_INFO, rateLimited({ retryAfter: 7 }));

    await client.orders.updateBoxInfo(1, { deci: 1 });

    const [first, second] = fake.requests;
    expect((second?.at ?? 0) - (first?.at ?? 0)).toBe(7_000);
    fake.assertDone();
  });

  it("gives up with TrendyolRateLimitError when every attempt is a 429", async () => {
    const fake = createFakeTrendyol();
    const client = new TrendyolClient({ ...fake.clientOptions(), maxRetries: 1 });
    fake.route(BOX_INFO, () => rateLimited());
    await expect(client.orders.updateBoxInfo(1, { deci: 1 })).rejects.toBeInstanceOf(
      TrendyolRateLimitError,
    );
    expect(fake.requests).toHaveLength(2);
  });

  it("logs concurrent calls on one pacing window at their virtual send times", async () => {
    const fake = createFakeTrendyol();
    const client = new TrendyolClient({
      ...fake.clientOptions(),
      rateLimit: { limit: 1, windowMs: 1_000 },
    });
    fake.route("PUT /custom/{id}", () => status(200));
    const start = fake.clock.now();
    // Raw calls pace by resolved path, so all three share the "PUT /custom/7" window.
    await Promise.all([1, 2, 3].map(() => client.put("/custom/7")));
    expect(fake.requests.map((r) => r.at - start)).toEqual([0, 1_000, 2_000]);
    fake.assertDone();
  });

  it("does not retry a 5xx", async () => {
    const { fake, client } = setup();
    fake.script(BOX_INFO, status(503));
    await expect(client.orders.updateBoxInfo(1, { deci: 1 })).rejects.toMatchObject({
      status: 503,
    });
    expect(fake.requests).toHaveLength(1);
  });

  it.each([
    ["hang", hang()],
    ["hangBody", hangBody()],
  ])("turns %s into TrendyolTimeoutError at the client's timeout", async (_, reply) => {
    const fake = createFakeTrendyol();
    const client = new TrendyolClient({ ...fake.clientOptions(), timeoutMs: 5_000 });
    fake.script(BOX_INFO, reply);
    const start = fake.clock.now();

    const error = await client.orders.updateBoxInfo(1, { deci: 1 }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TrendyolTimeoutError);
    expect((error as TrendyolTimeoutError).outcomeUnknown).toBe(true);
    expect(fake.clock.now() - start).toBe(5_000);
    expect(fake.requests[0]?.outcome).toBe("aborted");
  });

  it("rejects fetch with a TypeError for networkError", async () => {
    const { fake, client } = setup();
    fake.script(BOX_INFO, networkError());
    const error = await client.orders.updateBoxInfo(1, { deci: 1 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolNetworkError);
    expect((error as TrendyolNetworkError).cause).toBeInstanceOf(TypeError);
  });

  it("answers a delayed reply after that much virtual time", async () => {
    const { fake, client } = setup();
    fake.script(BOX_INFO, delay(2_000, status(200)));
    const start = fake.clock.now();
    await client.orders.updateBoxInfo(1, { deci: 1 });
    expect(fake.clock.now() - start).toBe(2_000);
    expect(fake.requests[0]?.outcome).toBe("answered");
  });

  it("aborts a reply delayed past the client's timeout", async () => {
    const fake = createFakeTrendyol();
    const client = new TrendyolClient({ ...fake.clientOptions(), timeoutMs: 1_000 });
    fake.script(BOX_INFO, delay(2_000, status(200)));
    await expect(client.orders.updateBoxInfo(1, { deci: 1 })).rejects.toBeInstanceOf(
      TrendyolTimeoutError,
    );
    expect(fake.requests[0]?.outcome).toBe("aborted");
  });

  it.each([
    ["hang", hang()],
    ["hangBody", hangBody()],
  ])("settles %s when the signal aborted while the handler ran", async (_, reply) => {
    const fake = createFakeTrendyol();
    const controller = new AbortController();
    const reason = new Error("stop");
    fake.route("PUT /custom", async () => {
      controller.abort(reason);
      return reply;
    });

    await expect(
      fake.fetch("https://apigw.trendyol.com/integration/custom", {
        method: "PUT",
        signal: controller.signal,
      }),
    ).rejects.toBe(reason);
    expect(fake.requests[0]?.outcome).toBe("aborted");
    fake.assertDone();
  });

  it("rejects with the abort reason when the signal aborts while an async handler runs", async () => {
    const fake = createFakeTrendyol();
    const controller = new AbortController();
    const reason = new Error("stop");
    void fake.clock.sleep(50).then(() => controller.abort(reason));
    fake.route("PUT /custom", async () => {
      await fake.clock.sleep(100);
      return status(200);
    });

    await expect(
      fake.fetch("https://apigw.trendyol.com/integration/custom", {
        method: "PUT",
        signal: controller.signal,
      }),
    ).rejects.toBe(reason);
    expect(fake.requests[0]?.outcome).toBe("aborted");
  });

  it.each([
    ["hang", hang()],
    ["hangBody", hangBody()],
    ["a delayed hang", delay(100, hang())],
  ])("refuses %s on a request without a signal, which could never settle", async (_, reply) => {
    const fake = createFakeTrendyol();
    fake.route("PUT /custom", () => reply);

    await expect(
      fake.fetch("https://apigw.trendyol.com/integration/custom", { method: "PUT" }),
    ).rejects.toThrow(/without a signal/);
    expect(fake.requests[0]?.outcome).toBe("unmatched");
    expect(() => fake.assertDone()).toThrow(/without a signal/);
  });
});

describe("fake Trendyol captures", () => {
  it("pages a capture by the page query parameter", async () => {
    const { fake, client } = setup();
    const [capture] = paymentOrderCaptures;
    const seen: unknown[] = [];
    for await (const { page } of client.finance.iteratePaymentOrders({ size: 10 })) {
      seen.push(page.content.map((order) => order.id));
    }
    expect(capture?.pages.length).toBe(3);
    expect(seen).toEqual(
      capture?.pages.map((page) => page.content?.map((order) => String(order.id))),
    );
    expect(fake.requests.map((r) => r.query.page)).toEqual(["0", "1", "2"]);
    fake.assertDone();
  });

  it("serves a capture only for the query it was captured with", async () => {
    const window = claimCaptures[0];
    if (!window) throw new Error("no claim capture");
    const fake = createFakeTrendyol({ clock: { start: Number(window.params.endDate) + DAY_MS } });
    const client = new TrendyolClient(fake.clientOptions());
    const query = {
      startDate: Number(window.params.startDate),
      endDate: Number(window.params.endDate),
    };

    let claims = 0;
    for await (const { page } of client.claims.iterateClaims(query)) claims += page.content.length;
    expect(claims).toBe(window.pages.reduce((n, page) => n + (page.content?.length ?? 0), 0));
    fake.assertDone();

    await expect(
      client.claims.getClaims({ ...query, claimItemStatus: "Created" }, { page: 0, size: 200 }),
    ).rejects.toBeInstanceOf(TrendyolNetworkError);
    expect(() => fake.assertDone()).toThrow(/no capture covers GET/);
  });

  it("serves a capture only for the headers it was captured with", async () => {
    const { fake, client } = setup();
    const [all] = categoryTreeReads.all ?? [];
    const [ae] = categoryTreeReads.ae ?? [];
    const rootNames = (page: unknown) =>
      (page as { categories: { name: string }[] }).categories.map((root) => root.name);

    const tree = await client.catalog.getCategoryTree();
    const aeTree = await client.catalog.getCategoryTree({ storefrontCode: "AE" });

    expect(tree.map((root) => root.name)).toEqual(rootNames(all?.pages[0]));
    expect(aeTree.map((root) => root.name)).toEqual(rootNames(ae?.pages[0]));
    expect(aeTree.map((root) => root.name)).not.toEqual(tree.map((root) => root.name));
    fake.assertDone();

    await expect(client.catalog.getCategoryTree({ storefrontCode: "SA" })).rejects.toBeInstanceOf(
      TrendyolNetworkError,
    );
    expect(() => fake.assertDone()).toThrow(/no capture covers GET/);
  });

  it("serves a capture keyed by a path parameter and refuses an uncaptured one", async () => {
    const { fake, client } = setup();
    await expect(client.questions.getQuestionById(9002)).resolves.toMatchObject({ id: "9002" });
    await expect(client.questions.getQuestionById(1)).rejects.toBeInstanceOf(TrendyolNetworkError);
    expect(fake.requests.map((r) => r.outcome)).toEqual(["answered", "unmatched"]);
  });

  it("stops serving captures once a route answer replaces them", async () => {
    const { fake, client } = setup();
    fake.route(QUESTION, () => status(404));
    await expect(client.questions.getQuestionById(9002)).rejects.toMatchObject({ status: 404 });
  });

  it("answers successive batch result polls with successive captured pages", async () => {
    const { client } = setup();
    const capture = batchResultCaptures.find((c) => c.parentId === "BATCH-0001");
    if (!capture) throw new Error("no batch capture");
    const polls = [];
    for (let i = 0; i <= capture.pages.length; i++) {
      polls.push(await client.products.getBatchRequestResult("BATCH-0001"));
    }
    const last = capture.pages.at(-1);
    expect(polls[0]?.items).toEqual([]);
    // Past the last captured poll, the final state repeats.
    expect(polls.at(-1)).toEqual(polls.at(-2));
    expect(polls.at(-1)?.items).toHaveLength((last?.items as unknown[] | undefined)?.length ?? -1);
  });
});

describe("README example", () => {
  it("retries a 429 after Retry-After, then times out on a hanging request", async () => {
    const fake = createFakeTrendyol();
    const client = new TrendyolClient({ ...fake.clientOptions(), timeoutMs: 5_000 });

    fake.script(BOX_INFO, rateLimited({ retryAfter: 7 }), jsonResponse({}));
    const start = fake.clock.now();
    await client.orders.updateBoxInfo(7, { deci: 3 });

    expect(fake.requests.map((request) => request.at)).toEqual([start, start + 7_000]);
    expect(fake.requests[1]?.body).toEqual({ deci: 3 });

    fake.script(BOX_INFO, hang());
    await expect(client.orders.updateBoxInfo(7, { deci: 3 })).rejects.toThrow(TrendyolTimeoutError);

    fake.script(BOX_INFO, stageError({ errors: [{ key: "x", message: "y" }] }, { status: 400 }));
    await expect(client.orders.updateBoxInfo(7, { deci: 3 })).rejects.toMatchObject({
      status: 400,
    });

    fake.assertDone();
  });
});
