import * as z from "zod/mini";
import { anyId as id, lenient, listOf } from "./schemas.ts";

/** Answer of `createClaim`. The docs type `cargoTrackingNumber` as int64 but show a string; both become a string. */
export const TrendyolCreatedClaim = z.object({
  claimId: lenient(id),
  cargoTrackingNumber: lenient(id),
  claimItemIds: listOf(id),
});
export type TrendyolCreatedClaim = z.infer<typeof TrendyolCreatedClaim>;
