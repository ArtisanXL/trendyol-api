import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assertWindow, orderDateToUtc } from "../src/dates.ts";
import {
  DAY_MS,
  MAX_LOOKBACK_DAYS,
  TrendyolClient,
  TrendyolConfigError,
  TrendyolRequestError,
} from "../src/index.ts";
import { createFakeTrendyol, type FakeTrendyol, jsonResponse } from "../src/testing.ts";

const now = Date.UTC(2026, 0, 1);

describe("assertWindow", () => {
  it("accepts a window at the size and lookback limits", () => {
    expect(() =>
      assertWindow(
        { startDate: now - 85 * DAY_MS, endDate: now - 71 * DAY_MS },
        { maxDays: 14, now },
      ),
    ).not.toThrow();
  });

  it.each([
    ["non-integer", { startDate: 1.5, endDate: now }],
    ["reversed", { startDate: now, endDate: now - 1 }],
    ["too long", { startDate: now - 15 * DAY_MS, endDate: now }],
    ["too old", { startDate: now - 85 * DAY_MS - 1, endDate: now - 80 * DAY_MS }],
  ])("rejects a %s window", (_, window) => {
    expect(() => assertWindow(window, { maxDays: 14, now })).toThrow(TrendyolRequestError);
  });

  it("does not limit the size when no maximum is given", () => {
    expect(() =>
      assertWindow({ startDate: now - 80 * DAY_MS, endDate: now }, { now }),
    ).not.toThrow();
  });
});

describe("orderDateToUtc", () => {
  it("removes the three hour Istanbul offset", () => {
    expect(orderDateToUtc(Date.UTC(2026, 0, 1, 15))).toBe(Date.UTC(2026, 0, 1, 12));
  });
});

describe("maxLookbackDays", () => {
  const now = Date.UTC(2026, 11, 3);

  let fake: FakeTrendyol;

  beforeEach(() => {
    fake = createFakeTrendyol({ sellerId: 123456, clock: { start: now } });
    const empty = () => jsonResponse({ content: [], hasMore: false, totalPages: 0 });
    for (const route of [
      "GET /order/sellers/{sellerId}/orders/stream",
      "GET /order/sellers/{sellerId}/claims",
      "GET /finance/che/sellers/{sellerId}/settlements",
      "GET /finance/che/sellers/{sellerId}/otherfinancials",
    ]) {
      fake.route(route, empty);
    }
  });

  afterEach(() => fake.assertDone());

  function clientWith(maxLookbackDays?: number) {
    return new TrendyolClient({
      ...fake.clientOptions(),
      rateLimit: false,
      ...(maxLookbackDays === undefined ? {} : { maxLookbackDays }),
    });
  }

  const windowAt = (daysBack: number) => ({
    startDate: now - daysBack * DAY_MS,
    endDate: now - (daysBack - 5) * DAY_MS,
  });

  const calls = {
    "orders stream": (client: TrendyolClient, daysBack: number) => {
      const { startDate, endDate } = windowAt(daysBack);
      return client.orders.getPackagesStream({
        lastModifiedStartDate: startDate,
        lastModifiedEndDate: endDate,
      });
    },
    claims: (client: TrendyolClient, daysBack: number) =>
      client.claims.getClaims(windowAt(daysBack), { page: 0, size: 50 }),
    getSettlements: (client: TrendyolClient, daysBack: number) =>
      client.finance.getSettlements(
        { transactionType: "Sale", ...windowAt(daysBack) },
        { page: 0, size: 500 },
      ),
    getOtherFinancials: (client: TrendyolClient, daysBack: number) =>
      client.finance.getOtherFinancials(
        { transactionType: "DeductionInvoices", ...windowAt(daysBack) },
        { page: 0, size: 500 },
      ),
  };

  it("defaults to 85", () => {
    expect(clientWith().maxLookbackDays).toBe(MAX_LOOKBACK_DAYS);
    expect(MAX_LOOKBACK_DAYS).toBe(85);
  });

  it.each(Object.entries(calls))(
    "%s: the default still rejects a window older than 85 days",
    async (_, call) => {
      const client = clientWith();

      await expect(call(client, 90)).rejects.toBeInstanceOf(TrendyolRequestError);
      expect(fake.requests).toHaveLength(0);
    },
  );

  it.each(Object.entries(calls))(
    "%s: a larger limit lets an older window through",
    async (_, call) => {
      const client = clientWith(400);

      await call(client, 150);
      expect(fake.requests).toHaveLength(1);
    },
  );

  it.each(Object.entries(calls))(
    "%s: a window older than the configured limit is still rejected",
    async (_, call) => {
      const client = clientWith(400);

      await expect(call(client, 401)).rejects.toBeInstanceOf(TrendyolRequestError);
      expect(fake.requests).toHaveLength(0);
    },
  );

  it("keeps the other window rules when the limit is raised", async () => {
    const client = clientWith(400);
    const old = windowAt(150);

    await expect(
      client.orders.getPackagesStream({
        lastModifiedStartDate: old.startDate,
        lastModifiedEndDate: old.startDate + 15 * DAY_MS,
      }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(
      client.claims.getClaims(
        { startDate: old.endDate, endDate: old.startDate },
        { page: 0, size: 50 },
      ),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(fake.requests).toHaveLength(0);
  });

  it("names the configured limit in the error", () => {
    expect(() => assertWindow(windowAt(401), { maxLookbackDays: 400, now })).toThrowError(
      /more than 400 days/,
    );
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("rejects %s at construction", (value) => {
    expect(() => clientWith(value)).toThrow(TrendyolConfigError);
  });
});
