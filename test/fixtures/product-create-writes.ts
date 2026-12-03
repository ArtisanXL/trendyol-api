// Hand-built fixtures for the product create/update writes and getUpdateAudits: field names and types follow
// Trendyol's reference pages and guides (docs/endpoints.md); every value is fabricated.

export const createItem = {
  barcode: "BC-1",
  title: "Test product",
  productMainId: "PM-1",
  brandId: 1001,
  categoryId: 2002,
  quantity: 10,
  stockCode: "SC-1",
  dimensionalWeight: 2,
  description: "<p>Test</p>",
  listPrice: 120,
  salePrice: 99.9,
  vatRate: 20,
  images: [{ url: "https://cdn.example.com/1.jpg" }],
  attributes: [
    { attributeId: 47, attributeValueIds: [5] },
    { attributeId: 91, attributeValue: "Free text" },
  ],
  deliveryOption: { deliveryDuration: 2, fastDeliveryType: "FAST_DELIVERY" },
  lotNumber: null,
  shipmentAddressId: 11,
  returningAddressId: 12,
};

/** The documented shape: numeric dates, update `type` and `status` from the documented sets. */
export const auditPage = {
  page: 0,
  size: 10,
  totalPage: 1,
  content: [
    {
      barcode: "BC-1",
      contentId: 5001,
      batchRequestId: "batch-1",
      requestDate: 1_700_000_000_000,
      updates: [
        { type: "TITLE", status: "SUCCESS", completedDate: 1_700_000_001_000, rejectReasons: [] },
        {
          type: "MEDIA",
          status: "FAIL",
          completedDate: 1_700_000_002_000,
          rejectReasons: [
            { type: "IMAGE", reason: "Bad image", detail: "Too small", parameters: { min: 500 } },
          ],
        },
      ],
    },
  ],
};
