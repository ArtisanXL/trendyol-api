import * as z from "zod/mini";
import { lenient } from "./schemas.ts";

/** Answer of `createTestOrder`. Trendyol documents only `orderNumber`; anything else is dropped. */
export const TrendyolTestOrderCreated = z.object({
  orderNumber: z.pipe(z.union([z.string().check(z.minLength(1)), z.number()]), z.transform(String)),
  /** Not documented; kept when Trendyol sends it. */
  message: lenient(z.string()),
});
export type TrendyolTestOrderCreated = z.infer<typeof TrendyolTestOrderCreated>;
