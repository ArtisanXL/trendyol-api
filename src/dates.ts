import { TrendyolRequestError } from "./errors.ts";

export const DAY_MS = 86_400_000;
/** Default for how far back a window may start; the client's `maxLookbackDays` option overrides it. */
export const MAX_LOOKBACK_DAYS = 85;

const ISTANBUL_OFFSET_MS = 3 * 3_600_000;

/** Epoch milliseconds; both ends are inclusive. */
export interface DateWindow {
  startDate: number;
  endDate: number;
}

export function assertWindow(
  { startDate, endDate }: DateWindow,
  limits: { maxDays?: number; maxLookbackDays?: number; now: number },
): void {
  if (!Number.isSafeInteger(startDate) || !Number.isSafeInteger(endDate)) {
    throw new TrendyolRequestError("`startDate` and `endDate` must be epoch milliseconds");
  }
  if (endDate < startDate) {
    throw new TrendyolRequestError("`endDate` must not be before `startDate`");
  }
  if (limits.maxDays !== undefined && endDate - startDate > limits.maxDays * DAY_MS) {
    throw new TrendyolRequestError(`the date window must not exceed ${limits.maxDays} days`);
  }
  const lookbackDays = limits.maxLookbackDays ?? MAX_LOOKBACK_DAYS;
  if (startDate < limits.now - lookbackDays * DAY_MS) {
    throw new TrendyolRequestError(
      `\`startDate\` must not be more than ${lookbackDays} days in the past`,
    );
  }
}

/**
 * Trendyol's `orderDate` is Istanbul wall-clock time encoded as if it were UTC, so it runs three hours
 * ahead of the real instant. This returns the real epoch milliseconds. Other timestamps, such as
 * `packageHistories[].createdDate`, are already true UTC.
 */
export function orderDateToUtc(orderDate: number): number {
  return orderDate - ISTANBUL_OFFSET_MS;
}
