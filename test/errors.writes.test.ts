import { afterEach, describe, expect, it } from "vitest";
import {
  TrendyolApiError,
  TrendyolClient,
  TrendyolConfigError,
  TrendyolForbiddenError,
  TrendyolMalformedResponseError,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRedirectError,
  TrendyolRequestError,
  TrendyolResponseTooLargeError,
  TrendyolTimeoutError,
  TrendyolUnauthorizedError,
  writeOutcome,
} from "../src/index.ts";
import {
  createFakeTrendyol,
  type FakeTrendyol,
  hang,
  jsonResponse,
  status,
} from "../src/testing.ts";

// `writeOutcome` classifies an error thrown by a write (#108, ADR-0002): "accepted" never resends, "unknown"
// reads back first, "rejected" may fix the input and send again.

const init = { method: "POST", url: "https://apigw.trendyol.com/integration/x", body: undefined };
const apiError = (status: number) => new TrendyolApiError({ ...init, status });

describe("writeOutcome", () => {
  it.each<[string, unknown]>([
    ["a malformed write answer", new TrendyolMalformedResponseError({ writeAccepted: true })],
    [
      "an oversized write answer with both flags",
      new TrendyolResponseTooLargeError(1000, { writeAccepted: true, outcomeUnknown: true }),
    ],
    [
      "an oversized write answer with only writeAccepted (after #109)",
      new TrendyolResponseTooLargeError(1000, { writeAccepted: true }),
    ],
  ])("is accepted for %s", (_label, error) => {
    expect(writeOutcome(error)).toBe("accepted");
  });

  it.each<[string, unknown]>([
    ["a 400", apiError(400)],
    ["a 401", new TrendyolUnauthorizedError(init)],
    ["a 403", new TrendyolForbiddenError(init)],
    ["a 404", apiError(404)],
    ["a 429 after its retries", new TrendyolRateLimitError(init)],
    ["a 499", apiError(499)],
    ["a TrendyolRequestError", new TrendyolRequestError("bad input")],
    ["a TrendyolConfigError", new TrendyolConfigError("bad options")],
  ])("is rejected for %s", (_label, error) => {
    expect(writeOutcome(error)).toBe("rejected");
  });

  it.each<[string, unknown]>([
    ["a write timeout", new TrendyolTimeoutError(1000, { outcomeUnknown: true })],
    ["a read timeout", new TrendyolTimeoutError(1000)],
    ["a write network error", new TrendyolNetworkError(new Error("x"), { outcomeUnknown: true })],
    ["a read network error", new TrendyolNetworkError(new Error("x"))],
    ["a 500", apiError(500)],
    ["a 502", apiError(502)],
    ["a 504", apiError(504)],
    ["a 399", apiError(399)],
    ["a TrendyolRedirectError", new TrendyolRedirectError(302)],
    ["a malformed read answer", new TrendyolMalformedResponseError({ writeAccepted: false })],
    [
      "an oversized answer without writeAccepted",
      new TrendyolResponseTooLargeError(1000, { writeAccepted: false, outcomeUnknown: true }),
    ],
    ["an AbortError", new DOMException("aborted", "AbortError")],
    ["a plain Error", new Error("boom")],
    ["undefined", undefined],
    ["null", null],
    ["a string", "boom"],
    ["a lookalike with writeAccepted", { writeAccepted: true }],
    ["a lookalike with a 4xx status", { status: 400 }],
    [
      "an Error lookalike from another copy",
      Object.assign(new Error("x"), { name: "TrendyolApiError", status: 400, code: "http_error" }),
    ],
  ])("is unknown for %s", (_label, error) => {
    expect(writeOutcome(error)).toBe("unknown");
  });
});

describe("writeOutcome on errors from a real write", () => {
  const fakes: FakeTrendyol[] = [];
  afterEach(() => {
    for (const fake of fakes.splice(0)) fake.assertDone();
  });

  const ROUTE = "POST /inventory/sellers/{sellerId}/products/price-and-inventory";

  function make() {
    const fake = createFakeTrendyol({ sellerId: 12345 });
    fakes.push(fake);
    return { fake, client: new TrendyolClient({ ...fake.clientOptions(), maxRetries: 0 }) };
  }

  const write = (client: TrendyolClient, signal?: AbortSignal) =>
    client.products
      .updatePriceAndInventory([{ barcode: "A", quantity: 1 }], signal ? { signal } : {})
      .then(
        () => {
          throw new Error("expected the write to fail");
        },
        (error: unknown) => error,
      );

  it.each([
    ["accepted", "a malformed 2xx answer", () => jsonResponse({})],
    ["rejected", "a 400", () => status(400, { errors: [] })],
    ["rejected", "a 429 with retries off", () => status(429)],
    ["unknown", "a 500", () => status(500)],
  ] as const)("is %s after %s", async (expected, _label, reply) => {
    const { fake, client } = make();
    fake.route(ROUTE, [reply()]);
    expect(writeOutcome(await write(client))).toBe(expected);
  });

  it("is unknown when the caller aborts a write in flight", async () => {
    const { fake, client } = make();
    const controller = new AbortController();
    fake.route(ROUTE, async () => {
      controller.abort(new DOMException("stop", "AbortError"));
      return hang();
    });
    const error = await write(client, controller.signal);
    expect(error).not.toBeInstanceOf(TrendyolApiError);
    expect(writeOutcome(error)).toBe("unknown");
    expect(fake.requests).toHaveLength(1);
  });
});
