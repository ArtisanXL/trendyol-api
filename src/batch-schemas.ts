// Batch request: the acknowledgement of an asynchronous product write and the per-item result read later.
import * as z from "zod/mini";
import { finite } from "./input.ts";
import { anyId, lenient, listOf } from "./schemas.ts";

/** Answer of every accepted asynchronous product write. */
export const TrendyolBatchAccepted = z.object({ batchRequestId: anyId });
export type TrendyolBatchAccepted = z.infer<typeof TrendyolBatchAccepted>;

export const TrendyolBatchItem = z.object({
  /** The item as it was sent. Kept as a loose record: its shape depends on the batch type. */
  requestItem: lenient(z.record(z.string(), z.unknown())),
  /** `SUCCESS` or `FAILED`; the docs' examples also show `IN_PROGRESS`, so the set is open. */
  status: lenient(z.string()),
  failureReasons: listOf(z.string()),
});
export type TrendyolBatchItem = z.infer<typeof TrendyolBatchItem>;

export const TrendyolBatchResult = z.object({
  batchRequestId: lenient(z.string()),
  /** `IN_PROGRESS` or `COMPLETED`. There is no failed value: failures live on the items. */
  status: lenient(z.string()),
  creationDate: lenient(z.number()),
  lastModification: lenient(z.number()),
  sourceType: lenient(z.string()),
  itemCount: lenient(z.int()),
  failedItemCount: lenient(z.int()),
  batchRequestType: lenient(z.string()),
  items: listOf(TrendyolBatchItem),
  /** Only in the guide's examples. */
  notes: lenient(z.string()),
});
export type TrendyolBatchResult = z.infer<typeof TrendyolBatchResult>;

/** The poll interval and timeout of `waitForBatch`: positive milliseconds. */
export const pollDurationRule = finite({ min: 1 });
