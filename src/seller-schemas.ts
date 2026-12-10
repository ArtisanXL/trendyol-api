// Seller address: the seller's own addresses, reduced to ids and type flags.
import * as z from "zod/mini";
import type { HeaderLimit } from "./input.ts";
import { lenient, listOf } from "./schemas.ts";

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
  // A malformed default must not hide the address list, so it falls back to undefined.
  defaultShipmentAddress: z.catch(lenient(TrendyolSellerAddress), undefined),
  defaultInvoiceAddress: z.catch(lenient(TrendyolSellerAddress), undefined),
  defaultReturningAddress: lenient(z.object({ present: lenient(z.boolean()) })),
});
export type TrendyolSellerAddresses = z.infer<typeof TrendyolSellerAddresses>;

/** An empty or `null` body (no addresses) reads as an empty result, not as a malformed response. */
export const TrendyolSellerAddressesBody = z.pipe(
  z.transform((payload) => payload ?? undefined),
  z.prefault(TrendyolSellerAddresses, {}),
);

export const ADDRESSES_STOREFRONT: HeaderLimit = {
  pattern: /^[A-Z]{2}$/,
  expectation: "two uppercase letters, like TR",
};
