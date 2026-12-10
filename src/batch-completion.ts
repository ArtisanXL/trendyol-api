// Batch completion (ADR-0006): when a polled batch result counts as done, and the loop that polls for it.
// Knows nothing about HTTP: `waitForBatch` hands in one poll as a function and the client's clock.
import type { TrendyolBatchResult } from "./batch-schemas.ts";
import type { Clock } from "./clock.ts";
import { TrendyolTimeoutError } from "./errors.ts";

/** The documented defaults of `waitForBatch`. */
export const DEFAULT_WAIT_INTERVAL_MS = 2000;
export const DEFAULT_WAIT_TIMEOUT_MS = 120_000;
/** Unchanged polls of a COMPLETED batch with missing items after which the loop stops waiting. */
const COMPLETED_STALE_POLLS = 5;

/**
 * `COMPLETED` is the documented signal, but stage can answer it while `items` is still empty, so a COMPLETED
 * batch that announces `itemCount` items is only done once they are all listed ({@link pollBatch} gives up on
 * that after a few unchanged polls). Stage can also answer without any top-level `status`: such a batch counts
 * as done once it lists `itemCount` items and none of them is still `IN_PROGRESS`.
 */
export function isBatchDone(result: TrendyolBatchResult): boolean {
  const { itemCount, items } = result;
  if (result.status !== undefined) {
    return result.status === "COMPLETED" && (itemCount === undefined || items.length >= itemCount);
  }
  return (
    itemCount !== undefined &&
    itemCount > 0 &&
    items.length >= itemCount &&
    items.every((item) => item.status !== undefined && item.status !== "IN_PROGRESS")
  );
}

export interface PollBatchOptions {
  /** Gap between two polls, already checked by the caller. */
  intervalMs: number;
  /** Deadline from the first poll, already checked by the caller. */
  timeoutMs: number;
  /** Aborts a pending sleep with its reason; `poll` is expected to honour it as well. */
  signal?: AbortSignal | undefined;
}

/**
 * Calls `poll` until its result {@link isBatchDone}, sleeping `intervalMs` on `clock` between two polls. A
 * COMPLETED result whose item count stays unchanged for 5 polls in a row is returned as is. Throws
 * `TrendyolTimeoutError` when the next sleep would pass `timeoutMs`, and the signal's reason when it aborts.
 */
export async function pollBatch(
  clock: Pick<Clock, "now" | "sleep">,
  poll: () => Promise<TrendyolBatchResult>,
  { intervalMs, timeoutMs, signal }: PollBatchOptions,
): Promise<TrendyolBatchResult> {
  const deadline = clock.now() + timeoutMs;
  let stalePolls = 0;
  let listed = -1;
  for (;;) {
    const result = await poll();
    if (isBatchDone(result)) return result;
    if (result.status === "COMPLETED") {
      stalePolls = result.items.length === listed ? stalePolls + 1 : 0;
      listed = result.items.length;
      if (stalePolls >= COMPLETED_STALE_POLLS) return result;
    }
    if (clock.now() + intervalMs > deadline) throw new TrendyolTimeoutError(timeoutMs);
    await clock.sleep(intervalMs, signal);
  }
}
