import { TrendyolRequestError } from "./errors.ts";

export const DAY_MS = 86_400_000;
/** Trendyol serves nothing older than this, so a window reaching further back is refused. */
export const MAX_LOOKBACK_DAYS = 85;

const ISTANBUL_OFFSET_MS = 3 * 3_600_000;

/** Epoch milliseconds; both ends are inclusive. */
export interface DateWindow {
  startDate: number;
  endDate: number;
}

export function assertWindow(
  { startDate, endDate }: DateWindow,
  limits: { maxDays?: number; now: number },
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
  if (startDate < limits.now - MAX_LOOKBACK_DAYS * DAY_MS) {
    throw new TrendyolRequestError(
      `\`startDate\` must not be more than ${MAX_LOOKBACK_DAYS} days in the past`,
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
