import * as z from "zod/mini";
import { lenient, listOf } from "./schemas.ts";

/**
 * One common label. The docs say `label` is a ZPL string, and stage (2026-12-07) agrees: `format: "ZPL"`,
 * plus an extra `labelType: "CARGO"` for Aras packages. `label` stays an opaque string and `format` an open
 * string.
 */
export const TrendyolCommonLabel = z.object({
  label: z.string(),
  format: lenient(z.string()),
  labelType: lenient(z.string()),
});
export type TrendyolCommonLabel = z.infer<typeof TrendyolCommonLabel>;

export const TrendyolCommonLabelResponse = z.object({ data: listOf(TrendyolCommonLabel) });
