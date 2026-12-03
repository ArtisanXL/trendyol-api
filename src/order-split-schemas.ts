import * as z from "zod/mini";
import { anyId } from "./schemas.ts";

/**
 * Package ids a split answer may carry. The docs show `{ newPackageId }`, `{ results: [{ newPackageId }] }`
 * and `{ newPackageIds }` depending on the variant; stage answers 200 with an empty body for all four.
 * The fields are read one by one so a malformed entry cannot hide the valid ids next to it.
 */
const SplitBody = z.object({
  newPackageId: z.optional(z.unknown()),
  newPackageIds: z.optional(z.unknown()),
  results: z.optional(z.unknown()),
});

export interface TrendyolSplitResult {
  /** Ids Trendyol reported; empty when it sent none (stage always does). Read the order stream for the new packages. */
  newPackageIds: string[];
}

function idOf(value: unknown): string[] {
  const parsed = anyId.safeParse(value);
  return parsed.success ? [parsed.data] : [];
}

function idsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.flatMap(idOf) : [];
}

/** Never throws: a split already happened by the time the body is read, so an odd body must not look like a failure. */
export function parseSplitResult(payload: unknown): TrendyolSplitResult {
  const parsed = SplitBody.safeParse(payload);
  if (!parsed.success) return { newPackageIds: [] };
  const { newPackageId, newPackageIds, results } = parsed.data;
  const resultIds = Array.isArray(results)
    ? results.flatMap((result: unknown) =>
        typeof result === "object" && result !== null
          ? idOf((result as { newPackageId?: unknown }).newPackageId)
          : [],
      )
    : [];
  return {
    newPackageIds: [...new Set([...idOf(newPackageId), ...idsOf(newPackageIds), ...resultIds])],
  };
}
