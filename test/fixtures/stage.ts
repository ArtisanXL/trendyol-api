// Hand-built fixtures for the stage-only test-order endpoints: field names follow Trendyol's reference pages
// and guides (docs/endpoints.md); every value is fabricated.

export function createTestOrderInput(over: Record<string, unknown> = {}) {
  return {
    customer: { customerFirstName: "Test", customerLastName: "Buyer" },
    invoiceAddress: {
      addressText: "Test address 1",
      city: "Istanbul",
      district: "Kadikoy",
      invoiceFirstName: "Test",
      invoiceLastName: "Buyer",
      phone: "5551112233",
      email: "test@example.com",
    },
    shippingAddress: {
      addressText: "Test address 1",
      city: "Istanbul",
      district: "Kadikoy",
      phone: "5551112233",
      shippingFirstName: "Test",
      shippingLastName: "Buyer",
      email: "test@example.com",
    },
    lines: [{ barcode: "BC-0001", quantity: 2, discountPercentage: 10 }],
    ...over,
  };
}

/** The documented answer. */
export const testOrderCreated = { orderNumber: "10000000001" };

export const statusInput = {
  status: "Shipped" as const,
  lines: [{ lineId: 500001, quantity: 1 }],
};

/** The auth failure stage answers when it does not see the `sellerID` header. */
export const missingSellerError = {
  timestamp: 1_700_000_000_000,
  exception: "TrendyolAuthorizationException",
  message: "Authorization error occurred: SellerID or Authorization can not be empty on header ",
  errors: [],
};
