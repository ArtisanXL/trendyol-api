// Hand-built fixtures: field names, types and nullability follow the V2 responses; every value is
// fabricated and nothing here maps to a real item.
export const approvedProductsPage = {
  totalElements: 2,
  totalPages: 1,
  page: 0,
  size: 50,
  nextPageToken: "fake-page-token-0001",
  someUnknownEnvelopeField: "dropped",
  content: [
    {
      contentId: 1000001,
      productMainId: "MAIN-001",
      title: "Sample T-Shirt",
      description: "<p>Sample description</p>",
      brand: { id: 11, name: "Sample Brand", logo: "dropped" },
      category: { id: 22, name: "T-Shirt" },
      images: [{ url: "https://cdn.example.test/img/1.jpg", order: 1 }],
      attributes: [
        { attributeId: 47, attributeName: "Color", attributeValueId: 9, attributeValue: "Blue" },
      ],
      creationDate: 1_700_000_000_000,
      lastModifiedDate: 1_700_000_100_000,
      lastModifiedBy: "fake-user",
      internalNote: "dropped",
      variants: [
        {
          variantId: 5001,
          supplierId: 123456,
          barcode: "BARCODE-001",
          stockCode: "STK-001",
          vatRate: 10,
          onSale: true,
          archived: false,
          locked: false,
          blacklisted: false,
          price: { salePrice: 199.9, listPrice: 249.9, extra: "dropped" },
          stock: { quantity: 7, lastModifiedDate: 1_700_000_100_000 },
          commission: 12.5,
          productUrl: "https://www.example.test/p/fake-1",
        },
        {
          variantId: 5002,
          supplierId: 123456,
          barcode: "BARCODE-002",
          stockCode: null,
          vatRate: 10,
          onSale: false,
          archived: true,
          locked: false,
          blacklisted: false,
          price: { salePrice: 100, listPrice: 120 },
          stock: { quantity: 0 },
        },
      ],
    },
  ],
};

export const inventoryAndPricePage = {
  totalElements: 1,
  totalPages: 1,
  page: 0,
  size: 50,
  content: [
    {
      contentId: 1000001,
      productMainId: "MAIN-001",
      variants: [
        {
          variantId: 5001,
          barcode: "BARCODE-001",
          stockCode: "STK-001",
          quantity: 7,
          salePrice: 199.9,
          listPrice: 249.9,
          lastUpdateDate: 1_700_000_100_000,
        },
      ],
    },
  ],
};
