import { describe, expect, it } from "vitest";
import {
  TrendyolApiError,
  TrendyolClient,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRequestError,
} from "../src/index.ts";
import { splitDeliveryOutcomes } from "../src/testing/captures/split-delivery-outcomes.ts";
import { createRecordingFetch } from "../src/testing.ts";
import {
  splitMultiResponse,
  splitQuantityResponse,
  splitSingleResponse,
} from "./fixtures/order-splits.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const empty = (status = 200) => new Response(null, { status });
const PKG = "https://apigw.trendyol.com/integration/order/sellers/12345/shipment-packages/777";
const SELLER = "https://apigw.trendyol.com/integration/order/sellers/12345";
const NOW = 1_800_000_000_000;

function make(
  respond?: Parameters<typeof createRecordingFetch>[0],
  options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {},
) {
  const recorder = createRecordingFetch(respond);
  const sleeps: number[] = [];
  let clock = NOW;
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
    ...options,
  });
  return { client, sleeps, ...recorder };
}

const rejectsLocally = async (call: (c: TrendyolClient) => Promise<unknown>) => {
  const { client, requests } = make();
  await expect(call(client)).rejects.toBeInstanceOf(TrendyolRequestError);
  expect(requests).toEqual([]);
};

const body = (request: { body: unknown } | undefined) => JSON.parse(request?.body as string);

describe("orders.splitPackageByLines", () => {
  it("sends one group to /split", async () => {
    const { client, requests } = make(() => json(splitSingleResponse));
    const result = await client.orders.splitPackageByLines(777, [[11, 12]]);
    expect(requests[0]).toMatchObject({ method: "POST", url: `${PKG}/split` });
    expect(body(requests[0])).toEqual({ orderLineIds: [11, 12] });
    expect(result).toEqual({ newPackageIds: ["9001"] });
  });

  it("sends several groups to /multi-split", async () => {
    const { client, requests } = make(() => json(splitMultiResponse));
    const result = await client.orders.splitPackageByLines("777", [[11], [12, 13]]);
    expect(requests[0]).toMatchObject({ method: "POST", url: `${PKG}/multi-split` });
    expect(body(requests[0])).toEqual({
      splitGroups: [{ orderLineIds: [11] }, { orderLineIds: [12, 13] }],
    });
    expect(result.newPackageIds).toEqual(["9001", "9002"]);
  });

  it("resolves with no ids when the body is empty, as on stage, or unusable", async () => {
    for (const response of [empty(), json({}), json([1, 2]), new Response("not json")]) {
      const { client } = make(() => response.clone());
      await expect(client.orders.splitPackageByLines(777, [[11]])).resolves.toEqual({
        newPackageIds: [],
      });
    }
  });

  it("keeps the valid ids when other entries are malformed, and never throws", async () => {
    const cases: [unknown, string[]][] = [
      [{ newPackageIds: [9001, null, {}] }, ["9001"]],
      [{ results: [{ newPackageId: "" }, { newPackageId: 9002 }, null, "x", {}] }, ["9002"]],
      [{ newPackageId: {}, newPackageIds: [9003] }, ["9003"]],
      [{ newPackageId: 9001, newPackageIds: [9001, 9002] }, ["9001", "9002"]],
      [{ newPackageIds: "9001", results: {} }, []],
    ];
    for (const [payload, ids] of cases) {
      const { client } = make(() => json(payload));
      await expect(client.orders.splitPackageByLines(777, [[11]])).resolves.toEqual({
        newPackageIds: ids,
      });
    }
  });

  it("rejects invalid input before sending anything", async () => {
    const bad: [unknown, unknown][] = [
      [777, []],
      [777, [[]]],
      [777, [[0]]],
      [777, [[1.5]]],
      [777, [["11"]]],
      [777, [[11], []]],
      [777, "11"],
      [777, null],
      ["../777", [[11]]],
      ["7/8", [[11]]],
      [null, [[11]]],
    ];
    for (const [id, groups] of bad) {
      await rejectsLocally((c) => c.orders.splitPackageByLines(id as number, groups as never));
    }
  });
});

describe("orders.splitPackageByQuantity", () => {
  it("sends packages to /split-packages with one integer quantity per line", async () => {
    const { client, requests } = make(() => empty());
    await client.orders.splitPackageByQuantity(777, {
      packages: [
        {
          lines: [
            { lineId: 11, quantity: 2 },
            { lineId: 12, quantity: 1 },
          ],
        },
        { lines: [{ lineId: 11, quantity: 1 }] },
      ],
    });
    expect(requests[0]).toMatchObject({ method: "POST", url: `${PKG}/split-packages` });
    expect(body(requests[0])).toEqual({
      splitPackages: [
        {
          packageDetails: [
            { orderLineId: 11, quantities: 2 },
            { orderLineId: 12, quantities: 1 },
          ],
        },
        { packageDetails: [{ orderLineId: 11, quantities: 1 }] },
      ],
    });
  });

  it("sends lineQuantities to /quantity-split with a quantity array per line", async () => {
    const { client, requests } = make(() => json(splitQuantityResponse));
    const result = await client.orders.splitPackageByQuantity(777, {
      lineQuantities: [{ lineId: 11, quantities: [1, 1] }],
    });
    expect(requests[0]).toMatchObject({ method: "POST", url: `${PKG}/quantity-split` });
    expect(body(requests[0])).toEqual({
      quantitySplit: [{ orderLineId: 11, quantities: [1, 1] }],
    });
    expect(result.newPackageIds).toEqual(["9001", "9002"]);
  });

  it("rejects invalid input before sending anything", async () => {
    const lines = [{ lineId: 11, quantity: 1 }];
    const bad: unknown[] = [
      null,
      {},
      { packages: [{ lines }], lineQuantities: [{ lineId: 11, quantities: [1] }] },
      { packages: [] },
      { packages: [{}] },
      { packages: [{ lines: [] }] },
      { packages: [{ lines: [{ lineId: 11, quantity: 0 }] }] },
      { packages: [{ lines: [{ lineId: 0, quantity: 1 }] }] },
      { packages: [{ lines: [{ lineId: 11, quantity: [1] }] }] },
      { lineQuantities: [] },
      { lineQuantities: [{ lineId: 11, quantities: [] }] },
      { lineQuantities: [{ lineId: 11, quantities: [0, 2] }] },
      { lineQuantities: [{ lineId: 11, quantities: [1.5] }] },
      { lineQuantities: [{ lineId: 11, quantities: 2 }] },
      { lineQuantities: [{ lineId: "11", quantities: [1] }] },
    ];
    for (const input of bad) {
      await rejectsLocally((c) => c.orders.splitPackageByQuantity(777, input as never));
    }
    await rejectsLocally((c) => c.orders.splitPackageByQuantity("../1", { packages: [{ lines }] }));
  });
});

describe("orders.deliveredByService", () => {
  it("puts to /delivered-by-service without a body", async () => {
    const { client, requests } = make(() => empty());
    await expect(client.orders.deliveredByService(777)).resolves.toBeUndefined();
    expect(requests[0]).toMatchObject({ method: "PUT", url: `${PKG}/delivered-by-service` });
    expect(requests[0]?.body).toBeUndefined();
  });

  it("rejects a bad package id", async () => {
    await rejectsLocally((c) => c.orders.deliveredByService("../1"));
    await rejectsLocally((c) => c.orders.deliveredByService("a b"));
  });
});

describe("orders.processAlternativeDelivery", () => {
  it("puts the phone variant to /alternative-delivery with empty params", async () => {
    const { client, requests } = make(() => empty());
    await client.orders.processAlternativeDelivery(777, {
      isPhoneNumber: true,
      trackingInfo: "5550000000",
    });
    expect(requests[0]).toMatchObject({ method: "PUT", url: `${PKG}/alternative-delivery` });
    expect(requests[0]?.body).toBe(
      '{"isPhoneNumber":true,"trackingInfo":"5550000000","params":{}}',
    );
  });

  it("sends a link with boxQuantity and deci, and isPhoneNumber false", async () => {
    const { client, requests } = make(() => empty());
    await client.orders.processAlternativeDelivery(777, {
      isPhoneNumber: false,
      trackingInfo: "https://example.com/track/1",
      boxQuantity: 2,
      deci: 3.5,
    });
    expect(body(requests[0])).toEqual({
      isPhoneNumber: false,
      trackingInfo: "https://example.com/track/1",
      params: {},
      boxQuantity: 2,
      deci: 3.5,
    });
  });

  it("sends digitalCode in params on the same path", async () => {
    const { client, requests } = make(() => empty());
    await client.orders.processAlternativeDelivery(777, {
      isPhoneNumber: true,
      trackingInfo: "5550000000",
      digitalCode: "ABC123",
    });
    expect(requests[0]?.url).toBe(`${PKG}/alternative-delivery`);
    expect(body(requests[0]).params).toEqual({ digitalCode: "ABC123" });
    await client.orders.processAlternativeDelivery(777, {
      isPhoneNumber: true,
      trackingInfo: "5550000000",
      digitalCode: "x".repeat(120),
    });
    expect(requests).toHaveLength(2);
  });

  it("rejects invalid input before sending anything", async () => {
    const ok = { isPhoneNumber: true, trackingInfo: "5550000000" };
    const bad: unknown[] = [
      null,
      {},
      { trackingInfo: "5550000000" },
      { isPhoneNumber: "true", trackingInfo: "5550000000" },
      { isPhoneNumber: true },
      { isPhoneNumber: true, trackingInfo: "" },
      { isPhoneNumber: true, trackingInfo: "  " },
      { isPhoneNumber: true, trackingInfo: 5550000000 },
      { ...ok, boxQuantity: 0 },
      { ...ok, boxQuantity: 1.5 },
      { ...ok, deci: -1 },
      { ...ok, deci: Number.NaN },
      { ...ok, deci: "3" },
      { ...ok, digitalCode: "12345" },
      { ...ok, digitalCode: "x".repeat(121) },
      { ...ok, digitalCode: 123456 },
      { ...ok, isPhoneNumber: false, digitalCode: "123456" },
    ];
    for (const input of bad) {
      await rejectsLocally((c) => c.orders.processAlternativeDelivery(777, input as never));
    }
    await rejectsLocally((c) => c.orders.processAlternativeDelivery("../1", ok));
  });
});

describe("manual delivery and return", () => {
  it("addresses packages and tracking numbers on the paths stage accepts", async () => {
    const { client, requests } = make(() => empty());
    await client.orders.manualDeliverByPackageId(777);
    await client.orders.manualReturnByPackageId("777");
    await client.orders.manualDeliverByTrackingNumber("7320000000000001");
    await client.orders.manualReturnByTrackingNumber(7320000000000001);
    expect(requests.map((r) => [r.method, r.url])).toEqual([
      ["PUT", `${PKG}/manual-deliver`],
      ["PUT", `${PKG}/manual-return`],
      ["PUT", `${SELLER}/manual-deliver/7320000000000001`],
      ["PUT", `${SELLER}/manual-return/7320000000000001`],
    ]);
    expect(requests.every((r) => r.body === undefined)).toBe(true);
  });

  it("refuses a tracking number given as an unsafe number and accepts the string form", async () => {
    await rejectsLocally((c) => c.orders.manualDeliverByTrackingNumber(2 ** 53));
    await rejectsLocally((c) => c.orders.manualReturnByTrackingNumber(2 ** 60));
    const { client, requests } = make(() => empty());
    await client.orders.manualDeliverByTrackingNumber("7320000000000001999");
    expect(requests[0]?.url).toBe(`${SELLER}/manual-deliver/7320000000000001999`);
  });

  it("rejects ids that are not path-safe numeric ids for tracking numbers", async () => {
    for (const value of ["", "../1", "12/3", "12 3", "abc", "1".repeat(20)]) {
      await rejectsLocally((c) => c.orders.manualDeliverByTrackingNumber(value));
      await rejectsLocally((c) => c.orders.manualReturnByTrackingNumber(value));
    }
    await rejectsLocally((c) => c.orders.manualDeliverByPackageId(".."));
    await rejectsLocally((c) => c.orders.manualReturnByPackageId("a/b"));
  });
});

const calls: [string, string, (c: TrendyolClient, o?: object) => Promise<unknown>][] = [
  [
    "splitPackageByLines (one group)",
    "order-split",
    (c, o) => c.orders.splitPackageByLines(777, [[1]], o),
  ],
  [
    "splitPackageByLines (many groups)",
    "order-split",
    (c, o) => c.orders.splitPackageByLines(777, [[1], [2]], o),
  ],
  [
    "splitPackageByQuantity (packages)",
    "order-split",
    (c, o) =>
      c.orders.splitPackageByQuantity(
        777,
        { packages: [{ lines: [{ lineId: 1, quantity: 1 }] }] },
        o,
      ),
  ],
  [
    "splitPackageByQuantity (lineQuantities)",
    "order-split",
    (c, o) =>
      c.orders.splitPackageByQuantity(777, { lineQuantities: [{ lineId: 1, quantities: [1] }] }, o),
  ],
  ["deliveredByService", "order-split", (c, o) => c.orders.deliveredByService(777, o)],
  [
    "processAlternativeDelivery",
    "order-package-status",
    (c, o) =>
      c.orders.processAlternativeDelivery(777, { isPhoneNumber: true, trackingInfo: "555" }, o),
  ],
  [
    "manualDeliverByPackageId",
    "order-alt-delivery-final",
    (c, o) => c.orders.manualDeliverByPackageId(777, o),
  ],
  [
    "manualDeliverByTrackingNumber",
    "order-alt-delivery-final",
    (c, o) => c.orders.manualDeliverByTrackingNumber(1, o),
  ],
  [
    "manualReturnByPackageId",
    "order-alt-delivery-final",
    (c, o) => c.orders.manualReturnByPackageId(777, o),
  ],
  [
    "manualReturnByTrackingNumber",
    "order-alt-delivery-final",
    (c, o) => c.orders.manualReturnByTrackingNumber(1, o),
  ],
];

describe("write behaviour of every method", () => {
  it.each(calls)("%s: a 429 is retried once, then succeeds", async (_name, _group, call) => {
    let n = 0;
    const { client, requests, sleeps } = make(() =>
      ++n === 1 ? new Response(null, { status: 429, headers: { "retry-after": "1" } }) : empty(),
    );
    await call(client);
    expect(requests).toHaveLength(2);
    expect(sleeps).toContain(1000);
  });

  it.each(calls)("%s: retry false throws on the first 429", async (_name, _group, call) => {
    const { client, requests } = make(() => empty(429));
    await expect(call(client, { retry: false })).rejects.toBeInstanceOf(TrendyolRateLimitError);
    expect(requests).toHaveLength(1);
  });

  it.each(calls)(
    "%s: a 5xx is never retried and surfaces as TrendyolApiError",
    async (_name, _group, call) => {
      const { client, requests } = make(() => json({}, 503));
      await expect(call(client)).rejects.toBeInstanceOf(TrendyolApiError);
      expect(requests).toHaveLength(1);
    },
  );

  it.each(calls)(
    "%s: a network error marks the outcome unknown and is not retried",
    async (_name, _group, call) => {
      const { client, requests } = make(() => {
        throw new TypeError("fetch failed");
      });
      const error = await call(client).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TrendyolNetworkError);
      expect(error).toMatchObject({ outcomeUnknown: true });
      expect(requests).toHaveLength(1);
    },
  );

  it.each(calls)("%s: an aborted signal stops the call", async (_name, _group, call) => {
    const { client, requests } = make(() => empty());
    const controller = new AbortController();
    controller.abort(new Error("stop"));
    await expect(call(client, { signal: controller.signal })).rejects.toThrow("stop");
    expect(requests).toEqual([]);
  });

  it.each(calls)("%s: is paced by its own service group", async (_name, group, call) => {
    const { client, sleeps } = make(() => empty(), {
      pacing: { groups: { [group]: { limit: 1, windowMs: 5000 } } },
    });
    await call(client);
    await call(client);
    expect(sleeps).toEqual([5000]);
  });

  it("keeps the three groups apart", async () => {
    const { client, sleeps } = make(() => empty(), {
      pacing: { groups: { "order-split": { limit: 1, windowMs: 5000 } } },
    });
    await client.orders.deliveredByService(777);
    await client.orders.manualDeliverByPackageId(777);
    await client.orders.processAlternativeDelivery(777, { isPhoneNumber: true, trackingInfo: "5" });
    expect(sleeps).toEqual([]);
  });

  it("never lets request values reach error.message, url or String(error)", async () => {
    const secrets = ["+905551234567", "SECRET-CODE-123", "https://example.com/secret-link"];
    const echo = (request: { body: unknown }) =>
      json({ echoed: JSON.parse((request.body as string) ?? "null") }, 400);
    const { client } = make((request) => echo(request));
    const errors = await Promise.all([
      client.orders
        .processAlternativeDelivery(777, {
          isPhoneNumber: true,
          trackingInfo: secrets[0] as string,
          digitalCode: secrets[1] as string,
        })
        .catch((e: unknown) => e),
      client.orders
        .processAlternativeDelivery(777, {
          isPhoneNumber: false,
          trackingInfo: secrets[2] as string,
        })
        .catch((e: unknown) => e),
      client.orders
        .splitPackageByQuantity(777, { lineQuantities: [{ lineId: 424242, quantities: [1] }] })
        .catch((e: unknown) => e),
    ]);
    for (const error of errors) {
      expect(error).toBeInstanceOf(TrendyolApiError);
      const e = error as TrendyolApiError;
      const dump = [e.message, e.url, String(e), e.stack].join("\n");
      for (const secret of [...secrets, "424242"]) expect(dump).not.toContain(secret);
    }
  });

  it("routes every captured stage outcome through the method it was captured from", async () => {
    const forCall: Record<string, (c: TrendyolClient) => Promise<unknown>> = {
      splitPackageByLines: (c) => c.orders.splitPackageByLines(777, [[1]]),
      splitPackageByQuantity: (c) =>
        c.orders.splitPackageByQuantity(777, { lineQuantities: [{ lineId: 1, quantities: [1] }] }),
      deliveredByService: (c) => c.orders.deliveredByService(777),
      processAlternativeDelivery: (c) =>
        c.orders.processAlternativeDelivery(777, { isPhoneNumber: true, trackingInfo: "555" }),
      manualDeliverByPackageId: (c) => c.orders.manualDeliverByPackageId(777),
      manualDeliverByTrackingNumber: (c) => c.orders.manualDeliverByTrackingNumber(1),
      manualReturnByPackageId: (c) => c.orders.manualReturnByPackageId(777),
      manualReturnByTrackingNumber: (c) => c.orders.manualReturnByTrackingNumber(1),
    };
    let routed = 0;
    for (const outcome of splitDeliveryOutcomes) {
      const call = forCall[outcome.call.split(" ")[0] as string];
      if (!call) continue;
      routed++;
      const { client } = make(() =>
        outcome.body === undefined ? empty(outcome.status) : json(outcome.body, outcome.status),
      );
      if (outcome.status < 300) {
        await expect(call(client), outcome.call).resolves.not.toThrow();
      } else {
        await expect(call(client), outcome.call).rejects.toMatchObject({
          name: "TrendyolApiError",
          status: outcome.status,
          body: outcome.body,
        });
      }
    }
    expect(routed).toBe(splitDeliveryOutcomes.length - 2);
  });

  it("shares one order-split group between the four split variants and deliveredByService", async () => {
    const { client, sleeps } = make(() => empty(), {
      pacing: { groups: { "order-split": { limit: 1, windowMs: 5000 } } },
    });
    await client.orders.splitPackageByLines(777, [[1]]);
    await client.orders.splitPackageByLines(777, [[1], [2]]);
    await client.orders.splitPackageByQuantity(777, {
      packages: [{ lines: [{ lineId: 1, quantity: 1 }] }],
    });
    await client.orders.splitPackageByQuantity(777, {
      lineQuantities: [{ lineId: 1, quantities: [1] }],
    });
    await client.orders.deliveredByService(777);
    expect(sleeps).toEqual([5000, 5000, 5000, 5000]);
  });
});
