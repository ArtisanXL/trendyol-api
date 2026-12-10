// Batch request: the acknowledgement of an asynchronous product write and the per-item result read later.
import * as z from "zod/mini";
import { finite } from "./input.ts";
import {
  anyId,
  forgivingId,
  forgivingInt,
  forgivingList,
  forgivingRecord,
  forgivingString,
  forgivingStringList,
  identity,
} from "./schemas.ts";

/** Answer of every accepted asynchronous product write; `batchRequestId` is its own key and is checked. */
export const TrendyolBatchAccepted = z.object({ batchRequestId: identity(anyId) });
export type TrendyolBatchAccepted = z.infer<typeof TrendyolBatchAccepted>;

export const TrendyolBatchItem = z.object({
  /** The item as it was sent. Kept as a loose record: its shape depends on the batch type. */
  requestItem: forgivingRecord,
  /** `SUCCESS` or `FAILED`; the docs' examples also show `IN_PROGRESS`, so the set is open. */
  status: forgivingString,
  failureReasons: forgivingStringList,
});
export type TrendyolBatchItem = z.infer<typeof TrendyolBatchItem>;

/** The answer of a poll. It echoes the id that was asked for, so every field is forgiving. */
export const TrendyolBatchResult = z.object({
  batchRequestId: forgivingId,
  /** `IN_PROGRESS` or `COMPLETED`. There is no failed value: failures live on the items. */
  status: forgivingString,
  creationDate: forgivingInt,
  lastModification: forgivingInt,
  sourceType: forgivingString,
  itemCount: forgivingInt,
  failedItemCount: forgivingInt,
  batchRequestType: forgivingString,
  items: forgivingList(TrendyolBatchItem),
  /** Only in the guide's examples. */
  notes: forgivingString,
});
export type TrendyolBatchResult = z.infer<typeof TrendyolBatchResult>;

/** The poll interval and timeout of `waitForBatch`: positive milliseconds. */
export const pollDurationRule = finite({ min: 1 });
