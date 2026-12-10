// Batch completion (ADR-0006): when a polled batch result counts as done, and the loop that polls for it.
// Knows nothing about HTTP: `waitForBatch` hands in one poll as a function and the client's clock.
import type { TrendyolBatchResult } from "./batch-schemas.ts";
import type { Clock } from "./clock.ts";
import { TrendyolTimeoutError } from "./errors.ts";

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
  /** Handed to every poll and sleep; aborting rejects with its reason. */
  signal?: AbortSignal | undefined;
}

/**
 * Calls `poll` until its result {@link isBatchDone}, sleeping `intervalMs` on `clock` between two polls. A
 * COMPLETED result whose item count stays unchanged for `COMPLETED_STALE_POLLS` polls in a row is returned as
 * is. Throws `TrendyolTimeoutError` when the next sleep would pass `timeoutMs`, and the signal's reason when it
 * aborts.
 */
export async function pollBatch(
  clock: Pick<Clock, "now" | "sleep">,
  poll: (signal: AbortSignal | undefined) => Promise<TrendyolBatchResult>,
  { intervalMs, timeoutMs, signal }: PollBatchOptions,
): Promise<TrendyolBatchResult> {
  const deadline = clock.now() + timeoutMs;
  let stalePolls = 0;
  /** Items listed by the previous COMPLETED poll; -1 before the first one. */
  let lastListed = -1;
  for (;;) {
    const result = await poll(signal);
    if (isBatchDone(result)) return result;
    if (result.status === "COMPLETED") {
      stalePolls = result.items.length === lastListed ? stalePolls + 1 : 0;
      lastListed = result.items.length;
      if (stalePolls >= COMPLETED_STALE_POLLS) return result;
    }
    if (clock.now() + intervalMs > deadline) throw new TrendyolTimeoutError(timeoutMs);
    await clock.sleep(intervalMs, signal);
  }
}
