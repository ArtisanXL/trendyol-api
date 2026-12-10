import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { orderDateToUtc } from "../src/dates.ts";
import {
  DAY_MS,
  MAX_LOOKBACK_DAYS,
  TrendyolClient,
  TrendyolConfigError,
  TrendyolRequestError,
} from "../src/index.ts";
import { createFakeTrendyol, type FakeTrendyol, jsonResponse } from "../src/testing.ts";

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

  it("names the configured limit in the error", async () => {
    await expect(
      clientWith(400).claims.getClaims(windowAt(401), { page: 0, size: 50 }),
    ).rejects.toThrowError("`query.startDate` must not be more than 400 days in the past");
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])("rejects %s at construction", (value) => {
    expect(() => clientWith(value)).toThrow(TrendyolConfigError);
  });
});

describe("date windows on the endpoints", () => {
  const now = Date.UTC(2026, 11, 3);
  let fake: FakeTrendyol;
  let client: TrendyolClient;

  beforeEach(() => {
    fake = createFakeTrendyol({ sellerId: 123456, clock: { start: now } });
    client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
  });

  afterEach(() => {
    expect(fake.requests).toHaveLength(0);
  });

  it.each<[string, () => Promise<unknown>, string]>([
    [
      "orders stream, over the 14-day span",
      () =>
        client.orders.getPackagesStream({
          lastModifiedStartDate: now - 15 * DAY_MS,
          lastModifiedEndDate: now,
        }),
      "`query.lastModifiedEndDate` must be at most 14 days after `lastModifiedStartDate`",
    ],
    [
      "orders stream, a missing end",
      () =>
        client.orders.getPackagesStream({
          lastModifiedStartDate: now,
        } as never),
      "`query.lastModifiedEndDate` must be a whole number",
    ],
    [
      "claims, over the look-back",
      () =>
        client.claims.getClaims(
          { startDate: now - 90 * DAY_MS, endDate: now - 89 * DAY_MS },
          { page: 0, size: 50 },
        ),
      "`query.startDate` must not be more than 85 days in the past",
    ],
    [
      "compensation tickets, inverted",
      () =>
        client.claims.getCompensationTickets(
          { startDate: now, endDate: now - 1 },
          { page: 0, size: 50 },
        ),
      "`query.endDate` must not be before `startDate`",
    ],
    [
      "settlements, a missing half",
      () =>
        client.finance.getSettlements(
          { transactionType: "Sale", startDate: now },
          { page: 0, size: 500 },
        ),
      "`query.endDate` must be given together with `startDate`",
    ],
  ])("%s names the field", async (_, call, message) => {
    await expect(Promise.resolve().then(call)).rejects.toThrow(message);
  });
});
