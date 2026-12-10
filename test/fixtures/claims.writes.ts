// Hand-built fixtures for claim writes: field names and types follow Trendyol's reference pages
// (docs/endpoints.md); every value is fabricated and nothing here maps to a real customer.

/** `createClaim` answer as the reference shows it, with the tracking number as a string. */
export const createdClaim = {
  claimId: "claim-1",
  cargoTrackingNumber: "7330000000",
  claimItemIds: ["item-1", "item-2"],
};

/** The same answer with the number typed int64, as the reference schema says. */
export const createdClaimNumericTracking = { ...createdClaim, cargoTrackingNumber: 7330000000 };
