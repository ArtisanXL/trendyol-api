import * as z from "zod/mini";
import { anyId, lenient, listOf } from "./schemas.ts";

// Only ids and type flags are kept: address lines, city and district, postal code, contact persons and tax
// details are the seller's private data and never leave the client.
export const TrendyolSellerAddress = z.object({
  id: z.int(),
  addressType: lenient(z.string()),
  isDefault: lenient(z.boolean()),
  isShipmentAddress: lenient(z.boolean()),
  isReturningAddress: lenient(z.boolean()),
  isInvoiceAddress: lenient(z.boolean()),
});
export type TrendyolSellerAddress = z.infer<typeof TrendyolSellerAddress>;

export const TrendyolSellerAddresses = z.object({
  supplierAddresses: listOf(TrendyolSellerAddress),
  defaultShipmentAddress: lenient(TrendyolSellerAddress),
  defaultInvoiceAddress: lenient(TrendyolSellerAddress),
  defaultReturningAddress: lenient(z.object({ present: lenient(z.boolean()) })),
});
export type TrendyolSellerAddresses = z.infer<typeof TrendyolSellerAddresses>;

// The callback URL can embed secrets and the credentials are secrets: neither is listed here.
export const TrendyolWebhook = z.object({
  id: anyId,
  createdDate: lenient(z.number()),
  lastModifiedDate: lenient(z.number()),
  authenticationType: lenient(z.string()),
  status: lenient(z.string()),
  subscribedStatuses: listOf(z.string()),
});
export type TrendyolWebhook = z.infer<typeof TrendyolWebhook>;

export const TrendyolWebhookList = listOf(TrendyolWebhook);
