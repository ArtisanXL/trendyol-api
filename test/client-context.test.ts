import { describe, expect, it } from "vitest";
import { contextOf, tryContextOf } from "../src/client-context.ts";
import { TrendyolClient, TrendyolConfigError } from "../src/index.ts";
import { createVirtualClock } from "../src/testing.ts";

const credentials = { sellerId: 12345, apiKey: "key", apiSecret: "secret" };

describe("client context", () => {
  it("holds the client's own clock, look-back and base URL from construction on", () => {
    const clock = createVirtualClock();
    const client = new TrendyolClient({
      ...credentials,
      clock,
      maxLookbackDays: 30,
      baseUrl: "http://localhost:8080/integration/",
    });
    const context = contextOf(client);
    expect(context.clock).toBe(clock);
    expect(context.lookbackDays).toBe(30);
    expect(context.baseUrl).toBe("http://localhost:8080/integration");
    expect(Object.isFrozen(context)).toBe(true);
  });

  it("throws TrendyolConfigError for an object this copy did not create", () => {
    expect(() => contextOf({})).toThrow(TrendyolConfigError);
    expect(() => contextOf({})).toThrow("not created by this copy");
  });

  it("answers undefined instead of throwing when asked to try", () => {
    expect(tryContextOf({})).toBeUndefined();
    expect(tryContextOf(null)).toBeUndefined();
    expect(tryContextOf("client")).toBeUndefined();
    expect(tryContextOf(new TrendyolClient(credentials))).toBeDefined();
  });
});
