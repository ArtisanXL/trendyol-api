import { describe, expect, it } from "vitest";
import { assertWindow, orderDateToUtc } from "../src/dates.ts";
import { DAY_MS, TrendyolRequestError } from "../src/index.ts";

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
