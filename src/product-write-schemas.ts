import * as z from "zod/mini";
import { lenient, listOf } from "./schemas.ts";

/** Answer of every accepted asynchronous product write. */
export const TrendyolBatchAccepted = z.object({
  batchRequestId: z.pipe(
    z.union([z.string().check(z.minLength(1)), z.number()]),
    z.transform(String),
  ),
});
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

export const TrendyolBuyboxInfo = z.object({
  barcode: z.string().check(z.minLength(1)),
  buyboxOrder: lenient(z.number()),
  buyboxPrice: lenient(z.number()),
  hasMultipleSeller: lenient(z.boolean()),
});
export type TrendyolBuyboxInfo = z.infer<typeof TrendyolBuyboxInfo>;

export const TrendyolBuyboxResponse = z.object({ buyboxInfo: listOf(TrendyolBuyboxInfo) });
