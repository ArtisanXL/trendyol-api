// Hand-built fixtures for the product write endpoints: field names and types follow Trendyol's reference
// pages and guides (docs/endpoints.md); every value is fabricated and nothing here maps to a real item.

/** Answer of an accepted asynchronous write. */
export const batchAccepted = { batchRequestId: "batch-1" };

/** A finished batch as the docs describe it: top-level `COMPLETED`, one item succeeded, one failed. */
export function batchResult(over: Record<string, unknown> = {}) {
  return {
    batchRequestId: "batch-1",
    status: "COMPLETED",
    creationDate: 1_700_000_000_000,
    lastModification: 1_700_000_001_000,
    sourceType: "API",
    itemCount: 2,
    failedItemCount: 1,
    batchRequestType: "ProductInventoryUpdate",
    items: [
      { requestItem: { barcode: "A", quantity: 1 }, status: "SUCCESS", failureReasons: [] },
      {
        requestItem: { barcode: "B", quantity: 1 },
        status: "FAILED",
        failureReasons: ["Barcode not found"],
      },
    ],
    ...over,
  };
}

/** The same batch as stage answers it: no top-level `status` at all. */
export function batchResultWithoutStatus(over: Record<string, unknown> = {}) {
  const { status: _status, ...rest } = batchResult();
  return { ...rest, ...over };
}

/** A batch Trendyol has accepted but not processed: counts and items still empty. */
export const batchResultPending = {
  batchRequestId: "batch-1",
  items: [],
  itemCount: null,
  failedItemCount: null,
};

export const buyboxResponse = {
  buyboxInfo: [
    { barcode: "A", buyboxOrder: 1, buyboxPrice: 99.9, hasMultipleSeller: true },
    { barcode: "B", buyboxOrder: null, buyboxPrice: null },
  ],
};

/** The 400 body Trendyol sends for a request over a hard limit (shape from the product endpoints' 400). */
export const limitError = {
  errors: [{ key: "some.limit.error", message: "Limit exceeded", errorCode: "" }],
};
