import { afterEach, describe, expect, it } from "vitest";
import {
  TrendyolApiError,
  TrendyolClient,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRequestError,
} from "../src/index.ts";
import { splitDeliveryOutcomes } from "../src/testing/captures/split-delivery-outcomes.ts";
import {
  createFakeTrendyol,
  type FakeTrendyol,
  jsonResponse,
  networkError,
  type Reply,
  rateLimited,
  status,
} from "../src/testing.ts";
import {
  splitMultiResponse,
  splitQuantityResponse,
  splitSingleResponse,
} from "./fixtures/order-splits.ts";

const PKG = "https://apigw.trendyol.com/integration/order/sellers/12345/shipment-packages/777";
const SELLER = "https://apigw.trendyol.com/integration/order/sellers/12345";
const NOW = 1_800_000_000_000;

const PACKAGE = "/order/sellers/{sellerId}/shipment-packages/{packageId}";
const SPLIT = `POST ${PACKAGE}/split`;
const MULTI_SPLIT = `POST ${PACKAGE}/multi-split`;
const SPLIT_PACKAGES = `POST ${PACKAGE}/split-packages`;
const QUANTITY_SPLIT = `POST ${PACKAGE}/quantity-split`;
const DELIVERED_BY_SERVICE = `PUT ${PACKAGE}/delivered-by-service`;
const ALTERNATIVE_DELIVERY = `PUT ${PACKAGE}/alternative-delivery`;
const MANUAL_DELIVER = `PUT ${PACKAGE}/manual-deliver`;
const MANUAL_RETURN = `PUT ${PACKAGE}/manual-return`;
const MANUAL_DELIVER_TRACKING =
  "PUT /order/sellers/{sellerId}/manual-deliver/{cargoTrackingNumber}";
const MANUAL_RETURN_TRACKING = "PUT /order/sellers/{sellerId}/manual-return/{cargoTrackingNumber}";
const MANUAL = [MANUAL_DELIVER, MANUAL_RETURN, MANUAL_DELIVER_TRACKING, MANUAL_RETURN_TRACKING];

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

function make(options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {}) {
  const fake = createFakeTrendyol({ sellerId: 12345, clock: { start: NOW } });
  fakes.push(fake);
  const client = new TrendyolClient({ ...fake.clientOptions(), ...options });
  return { fake, client, requests: fake.requests };
}

/** A fake whose `routes` always answer `reply` (a raw `Response` is cloned per request). */
function answering(
  routes: string | readonly string[],
  reply: Reply | Response,
  options?: Parameters<typeof make>[0],
) {
  const made = make(options);
  for (const route of typeof routes === "string" ? [routes] : routes) {
    made.fake.route(route, () => (reply instanceof Response ? reply.clone() : reply));
  }
  return made;
}

/** Virtual send times, relative to the first request. */
const sendTimes = (fake: FakeTrendyol) =>
  fake.requests.map((request) => request.at - (fake.requests[0]?.at ?? 0));

const rejectsLocally = async (call: (c: TrendyolClient) => Promise<unknown>) => {
  const { client, requests } = make();
  await expect(call(client)).rejects.toBeInstanceOf(TrendyolRequestError);
  expect(requests).toEqual([]);
};

const body = (request: { body: unknown } | undefined) => request?.body as Record<string, unknown>;

describe("orders.splitPackageByLines", () => {
  it("sends one group to /split", async () => {
    const { client, requests } = answering(SPLIT, jsonResponse(splitSingleResponse));
    const result = await client.orders.splitPackageByLines(777, [[11, 12]]);
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.href).toBe(`${PKG}/split`);
    expect(body(requests[0])).toEqual({ orderLineIds: [11, 12] });
    expect(result).toEqual({ newPackageIds: ["9001"] });
  });

  it("sends several groups to /multi-split", async () => {
    const { client, requests } = answering(MULTI_SPLIT, jsonResponse(splitMultiResponse));
    const result = await client.orders.splitPackageByLines("777", [[11], [12, 13]]);
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.href).toBe(`${PKG}/multi-split`);
    expect(body(requests[0])).toEqual({
      splitGroups: [{ orderLineIds: [11] }, { orderLineIds: [12, 13] }],
    });
    expect(result.newPackageIds).toEqual(["9001", "9002"]);
  });

  it("resolves with no ids when the body is empty, as on stage, or unusable", async () => {
    for (const reply of [
      status(200),
      jsonResponse({}),
      jsonResponse([1, 2]),
      new Response("not json"),
    ]) {
      const { client } = answering(SPLIT, reply);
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
      const { client } = answering(SPLIT, jsonResponse(payload));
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
    const { client, requests } = answering(SPLIT_PACKAGES, status(200));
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
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.href).toBe(`${PKG}/split-packages`);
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
    const { client, requests } = answering(QUANTITY_SPLIT, jsonResponse(splitQuantityResponse));
    const result = await client.orders.splitPackageByQuantity(777, {
      lineQuantities: [{ lineId: 11, quantities: [1, 1] }],
    });
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.href).toBe(`${PKG}/quantity-split`);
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
    const { client, requests } = answering(DELIVERED_BY_SERVICE, status(200));
    await expect(client.orders.deliveredByService(777)).resolves.toBeUndefined();
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.url.href).toBe(`${PKG}/delivered-by-service`);
    expect(requests[0]?.body).toBeUndefined();
  });

  it("rejects a bad package id", async () => {
    await rejectsLocally((c) => c.orders.deliveredByService("../1"));
    await rejectsLocally((c) => c.orders.deliveredByService("a b"));
  });
});

describe("orders.processAlternativeDelivery", () => {
  it("puts the phone variant to /alternative-delivery with empty params", async () => {
    const { client, requests } = answering(ALTERNATIVE_DELIVERY, status(200));
    await client.orders.processAlternativeDelivery(777, {
      isPhoneNumber: true,
      trackingInfo: "5550000000",
    });
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.url.href).toBe(`${PKG}/alternative-delivery`);
    expect(JSON.stringify(requests[0]?.body)).toBe(
      '{"isPhoneNumber":true,"trackingInfo":"5550000000","params":{}}',
    );
  });

  it("sends a link with boxQuantity and deci, and isPhoneNumber false", async () => {
    const { client, requests } = answering(ALTERNATIVE_DELIVERY, status(200));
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
    const { client, requests } = answering(ALTERNATIVE_DELIVERY, status(200));
    await client.orders.processAlternativeDelivery(777, {
      isPhoneNumber: true,
      trackingInfo: "5550000000",
      digitalCode: "ABC123",
    });
    expect(requests[0]?.url.href).toBe(`${PKG}/alternative-delivery`);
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
    const { client, requests } = answering(MANUAL, status(200));
    await client.orders.manualDeliverByPackageId(777);
    await client.orders.manualReturnByPackageId("777");
    await client.orders.manualDeliverByTrackingNumber("7320000000000001");
    await client.orders.manualReturnByTrackingNumber(7320000000000001);
    expect(requests.map((r) => [r.method, r.url.href])).toEqual([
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
    const { client, requests } = answering(MANUAL_DELIVER_TRACKING, status(200));
    await client.orders.manualDeliverByTrackingNumber("7320000000000001999");
    expect(requests[0]?.url.href).toBe(`${SELLER}/manual-deliver/7320000000000001999`);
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

const calls: [string, string, string, (c: TrendyolClient, o?: object) => Promise<unknown>][] = [
  [
    "splitPackageByLines (one group)",
    SPLIT,
    "order-split",
    (c, o) => c.orders.splitPackageByLines(777, [[1]], o),
  ],
  [
    "splitPackageByLines (many groups)",
    MULTI_SPLIT,
    "order-split",
    (c, o) => c.orders.splitPackageByLines(777, [[1], [2]], o),
  ],
  [
    "splitPackageByQuantity (packages)",
    SPLIT_PACKAGES,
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
    QUANTITY_SPLIT,
    "order-split",
    (c, o) =>
      c.orders.splitPackageByQuantity(777, { lineQuantities: [{ lineId: 1, quantities: [1] }] }, o),
  ],
  [
    "deliveredByService",
    DELIVERED_BY_SERVICE,
    "order-split",
    (c, o) => c.orders.deliveredByService(777, o),
  ],
  [
    "processAlternativeDelivery",
    ALTERNATIVE_DELIVERY,
    "order-package-status",
    (c, o) =>
      c.orders.processAlternativeDelivery(777, { isPhoneNumber: true, trackingInfo: "555" }, o),
  ],
  [
    "manualDeliverByPackageId",
    MANUAL_DELIVER,
    "order-alt-delivery-final",
    (c, o) => c.orders.manualDeliverByPackageId(777, o),
  ],
  [
    "manualDeliverByTrackingNumber",
    MANUAL_DELIVER_TRACKING,
    "order-alt-delivery-final",
    (c, o) => c.orders.manualDeliverByTrackingNumber(1, o),
  ],
  [
    "manualReturnByPackageId",
    MANUAL_RETURN,
    "order-alt-delivery-final",
    (c, o) => c.orders.manualReturnByPackageId(777, o),
  ],
  [
    "manualReturnByTrackingNumber",
    MANUAL_RETURN_TRACKING,
    "order-alt-delivery-final",
    (c, o) => c.orders.manualReturnByTrackingNumber(1, o),
  ],
];

describe("write behaviour of every method", () => {
  it.each(calls)("%s: a 429 is retried once, then succeeds", async (_name, route, _group, call) => {
    const { fake, client, requests } = make();
    fake.script(route, rateLimited({ retryAfter: 1 }), status(200));
    await call(client);
    expect(requests).toHaveLength(2);
    expect(sendTimes(fake)).toEqual([0, 1000]);
  });

  it.each(calls)("%s: retry false throws on the first 429", async (_name, route, _group, call) => {
    const { client, requests } = answering(route, rateLimited());
    await expect(call(client, { retry: false })).rejects.toBeInstanceOf(TrendyolRateLimitError);
    expect(requests).toHaveLength(1);
  });

  it.each(calls)(
    "%s: a 5xx is never retried and surfaces as TrendyolApiError",
    async (_name, route, _group, call) => {
      const { client, requests } = answering(route, status(503, {}));
      await expect(call(client)).rejects.toBeInstanceOf(TrendyolApiError);
      expect(requests).toHaveLength(1);
    },
  );

  it.each(calls)(
    "%s: a network error marks the outcome unknown and is not retried",
    async (_name, route, _group, call) => {
      const { client, requests } = answering(route, networkError());
      const error = await call(client).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TrendyolNetworkError);
      expect(error).toMatchObject({ outcomeUnknown: true });
      expect(requests).toHaveLength(1);
    },
  );

  it.each(calls)("%s: an aborted signal stops the call", async (_name, _route, _group, call) => {
    const { client, requests } = make();
    const controller = new AbortController();
    controller.abort(new Error("stop"));
    await expect(call(client, { signal: controller.signal })).rejects.toThrow("stop");
    expect(requests).toEqual([]);
  });

  it.each(calls)("%s: is paced by its own service group", async (_name, route, group, call) => {
    const { fake, client } = answering(route, status(200), {
      pacing: { groups: { [group]: { limit: 1, windowMs: 5000 } } },
    });
    await call(client);
    await call(client);
    expect(sendTimes(fake)).toEqual([0, 5000]);
  });

  it("keeps the three groups apart", async () => {
    const { fake, client } = answering(
      [DELIVERED_BY_SERVICE, MANUAL_DELIVER, ALTERNATIVE_DELIVERY],
      status(200),
      { pacing: { groups: { "order-split": { limit: 1, windowMs: 5000 } } } },
    );
    await client.orders.deliveredByService(777);
    await client.orders.manualDeliverByPackageId(777);
    await client.orders.processAlternativeDelivery(777, { isPhoneNumber: true, trackingInfo: "5" });
    expect(sendTimes(fake)).toEqual([0, 0, 0]);
  });

  it("never lets request values reach error.message, url or String(error)", async () => {
    const secrets = ["+905551234567", "SECRET-CODE-123", "https://example.com/secret-link"];
    const { fake, client } = make();
    for (const route of [ALTERNATIVE_DELIVERY, QUANTITY_SPLIT]) {
      fake.route(route, (request) => status(400, { echoed: request.body ?? null }));
    }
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
    const forCall: Record<string, [string, (c: TrendyolClient) => Promise<unknown>]> = {
      splitPackageByLines: [SPLIT, (c) => c.orders.splitPackageByLines(777, [[1]])],
      splitPackageByQuantity: [
        QUANTITY_SPLIT,
        (c) =>
          c.orders.splitPackageByQuantity(777, {
            lineQuantities: [{ lineId: 1, quantities: [1] }],
          }),
      ],
      deliveredByService: [DELIVERED_BY_SERVICE, (c) => c.orders.deliveredByService(777)],
      processAlternativeDelivery: [
        ALTERNATIVE_DELIVERY,
        (c) =>
          c.orders.processAlternativeDelivery(777, { isPhoneNumber: true, trackingInfo: "555" }),
      ],
      manualDeliverByPackageId: [MANUAL_DELIVER, (c) => c.orders.manualDeliverByPackageId(777)],
      manualDeliverByTrackingNumber: [
        MANUAL_DELIVER_TRACKING,
        (c) => c.orders.manualDeliverByTrackingNumber(1),
      ],
      manualReturnByPackageId: [MANUAL_RETURN, (c) => c.orders.manualReturnByPackageId(777)],
      manualReturnByTrackingNumber: [
        MANUAL_RETURN_TRACKING,
        (c) => c.orders.manualReturnByTrackingNumber(1),
      ],
    };
    let routed = 0;
    for (const outcome of splitDeliveryOutcomes) {
      const entry = forCall[outcome.call.split(" ")[0] as string];
      if (!entry) continue;
      const [route, call] = entry;
      routed++;
      const { client } = answering(route, status(outcome.status, outcome.body));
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
    const { fake, client } = answering(
      [SPLIT, MULTI_SPLIT, SPLIT_PACKAGES, QUANTITY_SPLIT, DELIVERED_BY_SERVICE],
      status(200),
      { pacing: { groups: { "order-split": { limit: 1, windowMs: 5000 } } } },
    );
    await client.orders.splitPackageByLines(777, [[1]]);
    await client.orders.splitPackageByLines(777, [[1], [2]]);
    await client.orders.splitPackageByQuantity(777, {
      packages: [{ lines: [{ lineId: 1, quantity: 1 }] }],
    });
    await client.orders.splitPackageByQuantity(777, {
      lineQuantities: [{ lineId: 1, quantities: [1] }],
    });
    await client.orders.deliveredByService(777);
    expect(sendTimes(fake)).toEqual([0, 5000, 10_000, 15_000, 20_000]);
  });
});
