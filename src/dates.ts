// Internal (ADR-0012): callers write their own day length; only `orderDateToUtc` is public here.
export const DAY_MS = 86_400_000;
/** Default for how far back a window may start; the client's `maxLookbackDays` option overrides it. */
export const MAX_LOOKBACK_DAYS = 85;

const ISTANBUL_OFFSET_MS = 3 * 3_600_000;

/**
 * Trendyol's `orderDate` is Istanbul wall-clock time encoded as if it were UTC, so it runs three hours
 * ahead of the real instant. This returns the real epoch milliseconds. Other timestamps, such as
 * `packageHistories[].createdDate`, are already true UTC.
 */
export function orderDateToUtc(orderDate: number): number {
  return orderDate - ISTANBUL_OFFSET_MS;
}
