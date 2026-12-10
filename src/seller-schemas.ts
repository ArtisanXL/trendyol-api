// Seller address: the seller's own addresses, reduced to ids and type flags.
import * as z from "zod/mini";
import type { HeaderLimit } from "./input.ts";
import { forgivingBoolean, forgivingList, forgivingString, identity, nested } from "./schemas.ts";

// Only ids and type flags are kept: address lines, city and district, postal code, contact persons and tax
// details are the seller's private data and never leave the client.
// Leniency follows the one rule in schemas.ts: only the address `id` is checked.
const addressShape = {
  id: identity(z.int()),
  addressType: forgivingString,
  isDefault: forgivingBoolean,
  isShipmentAddress: forgivingBoolean,
  isReturningAddress: forgivingBoolean,
  isInvoiceAddress: forgivingBoolean,
};

export const TrendyolSellerAddress = z.object(addressShape);
export type TrendyolSellerAddress = z.infer<typeof TrendyolSellerAddress>;

export const TrendyolSellerAddresses = z.object({
  supplierAddresses: forgivingList(TrendyolSellerAddress),
  // A malformed default must not hide the address list: as a nested object it reads as undefined.
  defaultShipmentAddress: nested(addressShape),
  defaultInvoiceAddress: nested(addressShape),
  defaultReturningAddress: nested({ present: forgivingBoolean }),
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
