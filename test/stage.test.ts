import { afterEach, describe, expect, it } from "vitest";
import type { WriteOptions } from "../src/endpoint.ts";
import {
  DEFAULT_BASE_URL,
  TrendyolApiError,
  TrendyolClient,
  TrendyolConfigError,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRequestError,
  TrendyolTimeoutError,
  TrendyolUnauthorizedError,
} from "../src/index.ts";
import { StageApi, TEST_ORDER_STATUSES } from "../src/stage.ts";
import {
  createFakeTrendyol,
  type FakeTrendyol,
  hang,
  jsonResponse,
  networkError,
  type Reply,
  rateLimited,
  type StageCapture,
  stageError,
  stageTestOrderCaptures,
  status,
} from "../src/testing.ts";
import {
  createTestOrderInput,
  missingSellerError,
  statusInput,
  testOrderCreated,
} from "./fixtures/stage.ts";

const STAGE = "https://stage.example.test/integration";
const CREATE_TEST_ORDER = "POST /test/order/orders/core";
const TEST_ORDER_STATUS = "PUT /test/order/sellers/{sellerId}/shipment-packages/{packageId}/status";
const WAITING_IN_ACTION = "PUT /test/order/sellers/{sellerId}/claims/waiting-in-action";

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

function fakeTrendyol(options: Parameters<typeof createFakeTrendyol>[0] = {}) {
  const fake = createFakeTrendyol({ sellerId: 12345, ...options });
  fakes.push(fake);
  return fake;
}

function make(options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {}) {
  const fake = fakeTrendyol({ baseUrl: STAGE });
  const client = new TrendyolClient({ ...fake.clientOptions(), ...options });
  return { fake, stage: new StageApi(client), requests: fake.requests };
}

/** A stage client whose `route` always answers `reply` (a raw `Response` is cloned per request). */
function answering(route: string, reply: Reply | Response, options?: Parameters<typeof make>[0]) {
  const made = make(options);
  made.fake.route(route, () => (reply instanceof Response ? reply.clone() : reply));
  return made;
}

describe("production refusal", () => {
  it.each([
    ["the default base URL", undefined],
    ["the production host", "https://apigw.trendyol.com/integration"],
    ["a differently cased production host", "https://APIGW.Trendyol.com/integration/"],
    ["the legacy production host", "https://api.trendyol.com/sapigw"],
    ["the production host with a port", "https://apigw.trendyol.com:443/integration"],
    ["a trailing dot", "https://apigw.trendyol.com./integration"],
    ["a trailing dot on the legacy host", "https://api.trendyol.com./x"],
    ["a percent-encoded trailing dot", "https://apigw.trendyol.com%2e/x"],
    ["several trailing dots", "https://apigw.trendyol.com../x"],
    ["the public site", "https://public.trendyol.com/x"],
    ["the www host", "https://www.trendyol.com/x"],
    ["the bare domain", "https://trendyol.com/x"],
    ["any other trendyol.com subdomain", "https://anything.trendyol.com/x"],
    ["userinfo naming the stage host", "https://stageapigw.trendyol.com@apigw.trendyol.com/x"],
  ])("refuses %s before any request", (_name, baseUrl) => {
    const fake = fakeTrendyol();
    const { baseUrl: _default, ...options } = fake.clientOptions();
    const client = new TrendyolClient({ ...options, ...(baseUrl !== undefined && { baseUrl }) });
    expect(() => new StageApi(client)).toThrow(TrendyolConfigError);
    expect(fake.requests).toHaveLength(0);
  });

  it("knows the default base URL is production", () => {
    expect(new URL(DEFAULT_BASE_URL).hostname).toBe("apigw.trendyol.com");
  });

  it("accepts the stage host and any host outside trendyol.com", () => {
    for (const baseUrl of [
      "https://stageapigw.trendyol.com/integration",
      "https://STAGEAPIGW.trendyol.com./integration",
      "https://forwarder.example.test/integration",
      "https://apigw.trendyol.com.evil.com/integration",
      "https://nottrendyol.com/integration",
    ]) {
      const client = new TrendyolClient({ sellerId: 1, apiKey: "k", apiSecret: "s", baseUrl });
      expect(() => new StageApi(client)).not.toThrow();
    }
  });
});

describe("guard cannot be steered after construction", () => {
  const prod = () => {
    const { baseUrl: _default, ...options } = fakeTrendyol().clientOptions();
    return new TrendyolClient(options);
  };

  it("cannot be changed by assigning or redefining baseUrl", () => {
    const client = prod();
    expect(() => {
      (client as { baseUrl: string }).baseUrl = STAGE;
    }).toThrow();
    // an own property shadows the prototype getter for `client.baseUrl`; the guard must not read that
    Object.defineProperty(client, "baseUrl", { value: STAGE });
    expect(client.baseUrl).toBe(STAGE);
    expect(() => new StageApi(client)).toThrow(TrendyolConfigError);
  });

  it("reads the same value the requests are built from", async () => {
    const fake = fakeTrendyol({ baseUrl: STAGE, strictHost: true });
    const client = new TrendyolClient(fake.clientOptions());
    await new StageApi(client).moveTestClaimToWaitingInAction(1);
    expect(fake.requests[0]?.url.href.startsWith(client.baseUrl)).toBe(true);
  });

  it("refuses a lookalike that is not a TrendyolClient", () => {
    const fake = { baseUrl: STAGE, sellerId: "1" };
    expect(() => new StageApi(fake as never)).toThrow(TrendyolConfigError);
  });

  it("is not exported from the main entry", async () => {
    const main = (await import("../src/index.ts")) as Record<string, unknown>;
    expect(main.StageApi).toBeUndefined();
    expect(main.PRODUCTION_HOSTS).toBeUndefined();
    expect((await import("../src/stage.ts")).StageApi).toBeDefined();
  });
});

describe("createTestOrder", () => {
  it("posts the order with the sellerID header and the client's seller id in the body", async () => {
    const { stage, requests } = answering(CREATE_TEST_ORDER, jsonResponse(testOrderCreated));
    const created = await stage.createTestOrder(createTestOrderInput() as never);
    expect(created).toEqual({ orderNumber: "10000000001" });
    const [request] = requests;
    expect(request?.method).toBe("POST");
    expect(request?.url.href).toBe(`${STAGE}/test/order/orders/core`);
    expect(request?.headers.sellerid).toBe("12345");
    expect(request?.headers.authorization).toMatch(/^Basic /);
    const body = request?.body as Record<string, unknown>;
    expect(body.seller).toEqual({ sellerId: 12345 });
    expect(body.lines).toEqual([{ barcode: "BC-0001", quantity: 2, discountPercentage: 10 }]);
    expect(body.commercial).toBeUndefined();
    expect(body.microRegion).toBeUndefined();
  });

  it("normalizes a numeric orderNumber and ignores unknown fields", async () => {
    const { stage } = answering(
      CREATE_TEST_ORDER,
      jsonResponse({ orderNumber: 10000000002, extra: "x" }),
    );
    expect(await stage.createTestOrder(createTestOrderInput() as never)).toEqual({
      orderNumber: "10000000002",
    });
  });

  it("sends commercial and microRegion, and requires the company fields for a commercial order", async () => {
    const { stage, requests } = answering(CREATE_TEST_ORDER, jsonResponse(testOrderCreated));
    const input = createTestOrderInput();
    await expect(stage.createTestOrder({ ...input, commercial: true } as never)).rejects.toThrow(
      /invoiceAddress\.company/,
    );
    expect(requests).toHaveLength(0);
    await stage.createTestOrder({
      ...input,
      commercial: true,
      microRegion: "GULF",
      invoiceAddress: {
        ...input.invoiceAddress,
        company: "Test Co",
        invoiceTaxNumber: "1234567890",
        invoiceTaxOffice: "Test Office",
      },
    } as never);
    const body = requests[0]?.body as {
      commercial: unknown;
      microRegion: unknown;
      invoiceAddress: { company: unknown };
    };
    expect(body.commercial).toBe(true);
    expect(body.microRegion).toBe("GULF");
    expect(body.invoiceAddress.company).toBe("Test Co");
  });

  it.each([
    ["no customer", { customer: undefined }],
    ["an empty first name", { customer: { customerFirstName: " ", customerLastName: "B" } }],
    ["no lines", { lines: [] }],
    ["a zero quantity", { lines: [{ barcode: "A", quantity: 0 }] }],
    ["a fractional quantity", { lines: [{ barcode: "A", quantity: 1.5 }] }],
    ["an empty barcode", { lines: [{ barcode: "", quantity: 1 }] }],
    ["a discount above 100", { lines: [{ barcode: "A", quantity: 1, discountPercentage: 101 }] }],
    ["an unknown micro region", { microRegion: "EU" }],
    ["a non-boolean commercial", { commercial: "yes" }],
  ])("rejects %s without a request", async (_name, over) => {
    const { stage, requests } = make();
    await expect(stage.createTestOrder(createTestOrderInput(over) as never)).rejects.toThrow(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
  });

  it("surfaces a 401 from a missing sellerID as TrendyolUnauthorizedError", async () => {
    const { stage } = answering(CREATE_TEST_ORDER, stageError(missingSellerError, { status: 401 }));
    await expect(stage.createTestOrder(createTestOrderInput() as never)).rejects.toThrow(
      TrendyolUnauthorizedError,
    );
  });

  it("does not retry a 5xx: one request, a TrendyolApiError with status 500", async () => {
    const { stage, requests } = answering(CREATE_TEST_ORDER, status(500, { message: "boom" }));
    const error = await stage.createTestOrder(createTestOrderInput() as never).catch((e) => e);
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect(error.status).toBe(500);
    expect(requests).toHaveLength(1);
  });
});

type Call = {
  name: string;
  route: string;
  run: (stage: StageApi, options?: WriteOptions) => Promise<unknown>;
  reply: Reply;
};
const calls: Call[] = [
  {
    name: "createTestOrder",
    route: CREATE_TEST_ORDER,
    run: (stage, options) => stage.createTestOrder(createTestOrderInput() as never, options),
    reply: jsonResponse(testOrderCreated),
  },
  {
    name: "updateTestOrderStatus",
    route: TEST_ORDER_STATUS,
    run: (stage, options) => stage.updateTestOrderStatus(1, statusInput, options),
    reply: status(200),
  },
  {
    name: "moveTestClaimToWaitingInAction",
    route: WAITING_IN_ACTION,
    run: (stage, options) => stage.moveTestClaimToWaitingInAction(1, options),
    reply: status(200),
  },
];

describe.each(calls)("write options of $name", ({ route, run, reply }) => {
  it("retries a 429 once and sends the successful attempt", async () => {
    const { fake, stage, requests } = make();
    fake.script(route, rateLimited(), reply);
    await run(stage);
    expect(requests).toHaveLength(2);
  });

  it("with retry: false the first 429 throws TrendyolRateLimitError and is sent once", async () => {
    const { stage, requests } = answering(route, rateLimited());
    await expect(run(stage, { retry: false })).rejects.toBeInstanceOf(TrendyolRateLimitError);
    expect(requests).toHaveLength(1);
  });

  it("honours an aborted signal without sending", async () => {
    const { stage, requests } = answering(route, reply);
    const controller = new AbortController();
    controller.abort();
    await expect(run(stage, { signal: controller.signal })).rejects.toThrow();
    expect(requests).toHaveLength(0);
  });

  it("marks a network error as outcomeUnknown and does not resend", async () => {
    const { stage, requests } = answering(route, networkError("socket closed"));
    const error = (await run(stage).catch((e) => e)) as { outcomeUnknown?: boolean };
    expect(error).toBeInstanceOf(TrendyolNetworkError);
    expect(error.outcomeUnknown).toBe(true);
    expect(requests).toHaveLength(1);
  });

  it("marks a timeout as outcomeUnknown", async () => {
    const { stage } = answering(route, hang(), { timeoutMs: 5 });
    const error = (await run(stage).catch((e) => e)) as { outcomeUnknown?: boolean };
    expect(error).toBeInstanceOf(TrendyolTimeoutError);
    expect(error.outcomeUnknown).toBe(true);
  });
});

describe("updateTestOrderStatus", () => {
  it("puts the status and lines to the package path and accepts an empty or text answer", async () => {
    for (const reply of [status(200), new Response("200 OK")]) {
      const { stage, requests } = answering(TEST_ORDER_STATUS, reply);
      await expect(stage.updateTestOrderStatus("777", statusInput)).resolves.toBeUndefined();
      const [request] = requests;
      expect(request?.method).toBe("PUT");
      expect(request?.headers.sellerid).toBe("12345");
      expect(request?.url.href).toBe(
        `${STAGE}/test/order/sellers/12345/shipment-packages/777/status`,
      );
      expect(request?.body).toEqual({
        lines: [{ lineId: 500001, quantity: 1 }],
        status: "Shipped",
      });
    }
  });

  it("passes params through and coerces numeric string line ids", async () => {
    const { stage, requests } = make();
    await stage.updateTestOrderStatus(777, {
      status: "Delivered",
      lines: [{ lineId: "500001", quantity: 2 }],
      params: { a: "b" },
    });
    expect(requests[0]?.body).toEqual({
      lines: [{ lineId: 500001, quantity: 2 }],
      status: "Delivered",
      params: { a: "b" },
    });
  });

  it("accepts every documented status", async () => {
    const { stage, requests } = make();
    for (const status of TEST_ORDER_STATUSES) {
      await stage.updateTestOrderStatus(1, { ...statusInput, status });
    }
    expect(requests).toHaveLength(TEST_ORDER_STATUSES.length);
  });

  it.each([
    ["a non-numeric package id", "../x", statusInput],
    ["an unknown status", 1, { ...statusInput, status: "Cancelled" }],
    ["no lines", 1, { ...statusInput, lines: [] }],
    ["a zero quantity", 1, { ...statusInput, lines: [{ lineId: 1, quantity: 0 }] }],
    ["a non-numeric line id", 1, { ...statusInput, lines: [{ lineId: "x", quantity: 1 }] }],
    ["an unsafe package id", "9007199254740993", statusInput],
    [
      "an unsafe line id",
      1,
      { ...statusInput, lines: [{ lineId: "9007199254740993", quantity: 1 }] },
    ],
    ["a zero package id", 0, statusInput],
    ["non-string params", 1, { ...statusInput, params: { a: 1 } }],
  ])("rejects %s without a request", async (_name, packageId, input) => {
    const { stage, requests } = make();
    await expect(stage.updateTestOrderStatus(packageId, input as never)).rejects.toThrow(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
  });

  it("surfaces a 4xx as TrendyolApiError", async () => {
    const { stage } = answering(TEST_ORDER_STATUS, status(400, { message: "bad transition" }));
    await expect(stage.updateTestOrderStatus(1, statusInput)).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe("moveTestClaimToWaitingInAction", () => {
  it("puts the package id", async () => {
    const { stage, requests } = make();
    await expect(stage.moveTestClaimToWaitingInAction("888")).resolves.toBeUndefined();
    const [request] = requests;
    expect(request?.method).toBe("PUT");
    expect(request?.headers.sellerid).toBe("12345");
    expect(request?.url.href).toBe(`${STAGE}/test/order/sellers/12345/claims/waiting-in-action`);
    expect(request?.body).toEqual({ shipmentPackageId: 888 });
  });

  it.each([["x"], ["9007199254740993"], [Number.MAX_SAFE_INTEGER + 2], [0], [-1], [1.5]])(
    "rejects the package id %s without a request",
    async (id) => {
      const { stage, requests } = make();
      await expect(stage.moveTestClaimToWaitingInAction(id as never)).rejects.toThrow(
        TrendyolRequestError,
      );
      expect(requests).toHaveLength(0);
    },
  );
});

describe("sanitized stage captures", () => {
  const { createTestOrder, updateTestOrderStatus, moveTestClaimToWaitingInAction, errors } =
    stageTestOrderCaptures;
  /** A captured happy path: its status, and its body unless stage sent an empty one. */
  const reply = (capture: StageCapture<unknown>) =>
    status(capture.status, capture.body === null ? undefined : capture.body);

  it("parses the real createTestOrder answer", async () => {
    const { stage } = answering(CREATE_TEST_ORDER, reply(createTestOrder));
    expect(await stage.createTestOrder(createTestOrderInput() as never)).toEqual({
      orderNumber: "1000000001",
    });
  });

  it("accepts the empty 200 bodies of the PUT endpoints", async () => {
    const { stage } = answering(TEST_ORDER_STATUS, reply(updateTestOrderStatus));
    await expect(stage.updateTestOrderStatus(1, statusInput)).resolves.toBeUndefined();
    const claim = answering(WAITING_IN_ACTION, reply(moveTestClaimToWaitingInAction));
    await expect(claim.stage.moveTestClaimToWaitingInAction(1)).resolves.toBeUndefined();
  });

  it("maps the real error answers to typed errors, once each, through the endpoint that sent them", async () => {
    const cases = [
      [errors.missingSellerHeader, TrendyolUnauthorizedError, "createTestOrder"],
      [errors.unknownPackage, TrendyolApiError, "updateTestOrderStatus"],
      [errors.unknownPackage, TrendyolApiError, "moveTestClaimToWaitingInAction"],
      [errors.unknownBarcode, TrendyolApiError, "createTestOrder"],
    ] as const;
    for (const [capture, errorClass, name] of cases) {
      const run = calls.find((c) => c.name === name);
      const { stage, requests } = answering(
        run?.route ?? "",
        stageError(capture.body, { status: capture.status }),
      );
      const call = run?.run(stage) as Promise<unknown>;
      await expect(call).rejects.toBeInstanceOf(errorClass);
      await expect(call).rejects.toMatchObject({ status: capture.status });
      expect(requests).toHaveLength(1);
    }
  });
});
