import * as z from "zod/mini";
import { anyId } from "./schemas.ts";

/** Answer of `createWebhook`: only the new webhook's id. */
export const TrendyolWebhookCreated = z.object({ id: anyId });
export type TrendyolWebhookCreated = z.infer<typeof TrendyolWebhookCreated>;
