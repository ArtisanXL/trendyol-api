import * as z from "zod/mini";
import { anyId, lenient, listOf } from "./schemas.ts";

/**
 * Package ids a split answer may carry. The docs show `{ newPackageId }`, `{ results: [{ newPackageId }] }`
 * and `{ newPackageIds }` depending on the variant; stage answers 200 with an empty body for all four.
 */
export const TrendyolSplitResponse = z.object({
  newPackageId: lenient(anyId),
  newPackageIds: listOf(anyId),
  results: listOf(z.object({ newPackageId: lenient(anyId) })),
});

export interface TrendyolSplitResult {
  /** Ids Trendyol reported; empty when it sent none (stage always does). Read the order stream for the new packages. */
  newPackageIds: string[];
}

/** Never throws: a split already happened by the time the body is read, so an odd body must not look like a failure. */
export function parseSplitResult(payload: unknown): TrendyolSplitResult {
  const parsed = TrendyolSplitResponse.safeParse(payload);
  if (!parsed.success) return { newPackageIds: [] };
  const { newPackageId, newPackageIds, results } = parsed.data;
  const ids = [
    ...(newPackageId === undefined ? [] : [newPackageId]),
    ...newPackageIds,
    ...results.flatMap((result) =>
      result.newPackageId === undefined ? [] : [result.newPackageId],
    ),
  ];
  return { newPackageIds: [...new Set(ids)] };
}
