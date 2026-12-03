import { describe, expect, it } from "vitest";
import {
  DEFAULT_BASE_URL,
  TrendyolApiError,
  TrendyolClient,
  TrendyolConfigError,
  TrendyolMalformedResponseError,
  TrendyolRequestError,
  TrendyolUnauthorizedError,
} from "../src/index.ts";
import { StageApi, TEST_ORDER_STATUSES } from "../src/stage.ts";
import { createRecordingFetch, stageTestOrderCaptures } from "../src/testing.ts";
import {
  createTestOrderInput,
  missingSellerError,
  statusInput,
  testOrderCreated,
} from "./fixtures/stage.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const STAGE = "https://stage.example.test/integration";

function make(
  respond?: Parameters<typeof createRecordingFetch>[0],
  options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {},
) {
  const recorder = createRecordingFetch(respond);
  const client = new TrendyolClient({
    sellerId: 12345,
    apiKey: "key",
    apiSecret: "secret",
    baseUrl: STAGE,
    fetch: recorder.fetch,
    sleep: async () => {},
    random: () => 0,
    ...options,
  });
  return { stage: new StageApi(client), requests: recorder.requests };
}

describe("production refusal", () => {
  it.each([
    ["the default base URL", undefined],
    ["the production host", "https://apigw.trendyol.com/integration"],
    ["a differently cased production host", "https://APIGW.Trendyol.com/integration/"],
    ["the legacy production host", "https://api.trendyol.com/sapigw"],
    ["the production host with a port", "https://apigw.trendyol.com:443/integration"],
  ])("refuses %s before any request", (_name, baseUrl) => {
    const recorder = createRecordingFetch();
    const client = new TrendyolClient({
      sellerId: 12345,
      apiKey: "key",
      apiSecret: "secret",
      ...(baseUrl !== undefined && { baseUrl }),
      fetch: recorder.fetch,
    });
    expect(() => new StageApi(client)).toThrow(TrendyolConfigError);
    expect(recorder.requests).toHaveLength(0);
  });

  it("knows the default base URL is production", () => {
    expect(new URL(DEFAULT_BASE_URL).hostname).toBe("apigw.trendyol.com");
  });

  it("accepts the stage host and any forwarder host", () => {
    for (const baseUrl of [
      "https://stageapigw.trendyol.com/integration",
      "https://forwarder.example.test/integration",
    ]) {
      const client = new TrendyolClient({ sellerId: 1, apiKey: "k", apiSecret: "s", baseUrl });
      expect(() => new StageApi(client)).not.toThrow();
    }
  });
});

describe("createTestOrder", () => {
  it("posts the order with the sellerID header and the client's seller id in the body", async () => {
    const { stage, requests } = make(() => json(testOrderCreated));
    const created = await stage.createTestOrder(createTestOrderInput() as never);
    expect(created).toEqual({ orderNumber: "10000000001" });
    const [request] = requests;
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe(`${STAGE}/test/order/orders/core`);
    expect(request?.headers.sellerid).toBe("12345");
    expect(request?.headers.authorization).toMatch(/^Basic /);
    const body = JSON.parse(request?.body as string);
    expect(body.seller).toEqual({ sellerId: 12345 });
    expect(body.lines).toEqual([{ barcode: "BC-0001", quantity: 2, discountPercentage: 10 }]);
    expect(body.commercial).toBeUndefined();
    expect(body.microRegion).toBeUndefined();
  });

  it("normalizes a numeric orderNumber and ignores unknown fields", async () => {
    const { stage } = make(() => json({ orderNumber: 10000000002, extra: "x" }));
    expect(await stage.createTestOrder(createTestOrderInput() as never)).toEqual({
      orderNumber: "10000000002",
    });
  });

  it("sends commercial and microRegion, and requires the company fields for a commercial order", async () => {
    const { stage, requests } = make(() => json(testOrderCreated));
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
    const body = JSON.parse(requests[0]?.body as string);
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

  it("throws TrendyolMalformedResponseError for a body without an order number", async () => {
    for (const body of [{}, "OK", { orderNumber: "" }]) {
      const { stage } = make(() => json(body));
      await expect(stage.createTestOrder(createTestOrderInput() as never)).rejects.toThrow(
        TrendyolMalformedResponseError,
      );
    }
  });

  it("surfaces a 401 from a missing sellerID as TrendyolUnauthorizedError", async () => {
    const { stage } = make(() => json(missingSellerError, 401));
    await expect(stage.createTestOrder(createTestOrderInput() as never)).rejects.toThrow(
      TrendyolUnauthorizedError,
    );
  });

  it("does not retry a 5xx and marks nothing as sent twice", async () => {
    const { stage, requests } = make(() => json({ message: "boom" }, 500));
    await expect(stage.createTestOrder(createTestOrderInput() as never)).rejects.toThrow(
      TrendyolApiError,
    );
    expect(requests).toHaveLength(1);
  });
});

describe("updateTestOrderStatus", () => {
  it("puts the status and lines to the package path and accepts an empty or text answer", async () => {
    for (const reply of [() => new Response("", { status: 200 }), () => new Response("200 OK")]) {
      const { stage, requests } = make(reply);
      await expect(stage.updateTestOrderStatus("777", statusInput)).resolves.toBeUndefined();
      const [request] = requests;
      expect(request?.method).toBe("PUT");
      expect(request?.headers.sellerid).toBe("12345");
      expect(request?.url).toBe(`${STAGE}/test/order/sellers/12345/shipment-packages/777/status`);
      expect(JSON.parse(request?.body as string)).toEqual({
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
    expect(JSON.parse(requests[0]?.body as string)).toEqual({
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
    ["non-string params", 1, { ...statusInput, params: { a: 1 } }],
  ])("rejects %s without a request", async (_name, packageId, input) => {
    const { stage, requests } = make();
    await expect(stage.updateTestOrderStatus(packageId, input as never)).rejects.toThrow(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
  });

  it("surfaces a 4xx as TrendyolApiError", async () => {
    const { stage } = make(() => json({ message: "bad transition" }, 400));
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
    expect(request?.url).toBe(`${STAGE}/test/order/sellers/12345/claims/waiting-in-action`);
    expect(JSON.parse(request?.body as string)).toEqual({ shipmentPackageId: 888 });
  });

  it("rejects a non-numeric package id without a request", async () => {
    const { stage, requests } = make();
    await expect(stage.moveTestClaimToWaitingInAction("x")).rejects.toThrow(TrendyolRequestError);
    expect(requests).toHaveLength(0);
  });
});

describe("sanitized stage captures", () => {
  const { createTestOrder, updateTestOrderStatus, moveTestClaimToWaitingInAction, errors } =
    stageTestOrderCaptures;
  const reply = (capture: { status: number; body: unknown }) =>
    new Response(capture.body === null ? "" : JSON.stringify(capture.body), {
      status: capture.status,
    });

  it("parses the real createTestOrder answer", async () => {
    const { stage } = make(() => reply(createTestOrder));
    expect(await stage.createTestOrder(createTestOrderInput() as never)).toEqual({
      orderNumber: "1000000001",
    });
  });

  it("accepts the empty 200 bodies of the PUT endpoints", async () => {
    const { stage } = make(() => reply(updateTestOrderStatus));
    await expect(stage.updateTestOrderStatus(1, statusInput)).resolves.toBeUndefined();
    const claim = make(() => reply(moveTestClaimToWaitingInAction));
    await expect(claim.stage.moveTestClaimToWaitingInAction(1)).resolves.toBeUndefined();
  });

  it("maps the real error answers to typed errors, once each", async () => {
    const cases = [
      [errors.missingSellerHeader, TrendyolUnauthorizedError],
      [errors.unknownPackage, TrendyolApiError],
      [errors.unknownBarcode, TrendyolApiError],
    ] as const;
    for (const [capture, errorClass] of cases) {
      const { stage, requests } = make(() => reply(capture));
      const call = stage.createTestOrder(createTestOrderInput() as never);
      await expect(call).rejects.toBeInstanceOf(errorClass);
      await expect(call).rejects.toMatchObject({ status: capture.status });
      expect(requests).toHaveLength(1);
    }
  });
});
