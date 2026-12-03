// Hand-built fixtures for the split, alternative delivery and manual delivery writes: field names follow
// Trendyol's reference pages (docs/endpoints.md); every value is fabricated.

/** Documented answer of `splitShipmentPackage`. */
export const splitSingleResponse = { newPackageId: 9001 };

/** Documented answer of `multiSplitShipmentPackage`. */
export const splitMultiResponse = { results: [{ newPackageId: 9001 }, { newPackageId: 9002 }] };

/** Documented answer of `splitShipmentPackageByQuantity`. */
export const splitQuantityResponse = { newPackageIds: [9001, "9002"] };
