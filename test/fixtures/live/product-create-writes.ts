// Sanitized captures of live Trendyol STAGE responses to the product create/update writes and getUpdateAudits
// (taken 2026-12-03 by hand-run throwaway scripts that are not kept in the repo). Kept as observed: field
// names, statuses, the Turkish failure texts, the `requestItem` echo shape per batch type, the late-filled
// `items`, the ISO-8601 audit dates. Changed: batch ids, barcodes, product main ids and content ids are
// pseudonymized, the supplier id is 1111, the brand id is 1001, image URLs are example.com, trace ids are
// replaced, and every timestamp is shifted back by exactly 104 weeks.

export const stageAccepted = { batchRequestId: "BATCH-W-0001" };

const productEcho = (over: Record<string, unknown>) => ({
  barcode: "BC-W-0001",
  title: "Test Aksesuar 1",
  productMainId: "PM-W-0001",
  brandId: 1001,
  categoryId: 2002,
  stockCode: "BC-W-0001",
  origin: null,
  dimensionalWeight: 1,
  specialConsumptionTax: null,
  sgrPrice: null,
  channels: null,
  description: "Test product",
  htmlDescription: null,
  vatRate: 20,
  images: [{ url: "https://cdn.example.com/img-1.jpg" }],
  attributes: [],
  cargoCompanyId: null,
  shipmentAddressId: null,
  returningAddressId: null,
  lotNumber: null,
  customizationDetail: null,
  cargoProviders: null,
  ...over,
});

const batch = (over: Record<string, unknown>) => ({
  batchRequestId: "BATCH-W-0001",
  status: "COMPLETED",
  creationDate: 1_733_418_337_000,
  lastModification: 1_733_418_338_000,
  sourceType: "API",
  itemCount: 1,
  failedItemCount: 0,
  ...over,
});

/** Right after a create is accepted: status `IN_PROGRESS` with the count already known and no items. */
export const stageCreateInProgress = batch({
  status: "IN_PROGRESS",
  lastModification: 1_733_418_337_000,
  batchRequestType: null,
  items: [],
});

/** Stage answers `COMPLETED` while `items` is still empty, for several polls (seen on product creation). */
export const stageCreateCompletedWithoutItems = batch({ batchRequestType: null, items: [] });

export const stageCreateDone = batch({
  batchRequestType: "ProductV2OnBoarding",
  items: [
    {
      requestItem: {
        product: productEcho({ quantity: 5, listPrice: 600, salePrice: 489.9, currencyType: null }),
        barcode: "BC-W-0001",
      },
      status: "SUCCESS",
      failureReasons: [],
    },
  ],
});

/** A two-item create where the second item has a category that does not exist. */
export const stageCreateOneFailed = batch({
  itemCount: 2,
  failedItemCount: 1,
  batchRequestType: "ProductV2OnBoarding",
  items: [
    {
      requestItem: {
        product: productEcho({ quantity: 3, listPrice: 600, salePrice: 489.9 }),
        barcode: "BC-W-0001",
      },
      status: "SUCCESS",
      failureReasons: [],
    },
    {
      requestItem: {
        product: productEcho({
          barcode: "BC-W-0002",
          productMainId: "PM-W-0002",
          categoryId: 999999999,
          quantity: 3,
          listPrice: 600,
          salePrice: 489.9,
        }),
        barcode: "BC-W-0002",
      },
      status: "FAILED",
      failureReasons: [
        "Girilen kategori bilgisi geçerli değildir. Kategori id: 999999999 Güncel kategori listesini kontrol etmelisiniz.",
      ],
    },
  ],
});

export const stageUnapprovedUpdateDone = batch({
  batchRequestType: "ProductUpdate",
  items: [
    {
      requestItem: {
        product: productEcho({
          title: "Test Aksesuar renamed",
          description: "updated desc",
          deliveryDuration: null,
          deliveryOption: null,
          contentId: null,
          locationBasedDelivery: null,
          customizeIds: null,
        }),
        barcode: "BC-W-0001",
      },
      status: "SUCCESS",
      failureReasons: [],
    },
  ],
});

/** Fields left out of an unapproved update come back as null in the echo, and the item is rejected. */
export const stageUnapprovedUpdateFailed = batch({
  failedItemCount: 1,
  batchRequestType: "ProductUpdate",
  items: [
    {
      requestItem: {
        product: productEcho({
          brandId: 1002,
          stockCode: null,
          dimensionalWeight: null,
          description: null,
          images: [],
          deliveryDuration: null,
          deliveryOption: { deliveryDuration: 2 },
          contentId: null,
          locationBasedDelivery: null,
          customizeIds: null,
        }),
        barcode: "BC-W-0001",
      },
      status: "FAILED",
      failureReasons: [
        "Açıklama alanı boş olamaz. Bütün satırların zorunlu alanlarını doldurunuz.",
      ],
    },
  ],
});

export const stageContentUpdateDone = batch({
  batchRequestType: "ApprovedProductContentUpdate",
  items: [
    {
      requestItem: {
        updateRequest: {
          contentId: 5001,
          categoryId: 2002,
          brandId: 1001,
          title: "Test Aksesuar api",
          description: "Test Aksesuar",
          htmlDescription: null,
          images: [{ url: "https://cdn.example.com/img-1.jpg" }],
          attributes: [],
        },
        supplierId: 1111,
      },
      status: "SUCCESS",
      failureReasons: [],
    },
  ],
});

export const stageVariantUpdateDone = batch({
  batchRequestType: "ApprovedProductVariantUpdate",
  items: [
    {
      requestItem: {
        updateRequest: {
          barcode: "BC-W-0003",
          stockCode: "BC-W-0003",
          vatRate: 20,
          dimensionalWeight: 1,
        },
        supplierId: 1111,
      },
      status: "SUCCESS",
      failureReasons: [],
    },
  ],
});

export const stageDeliveryUpdateDone = batch({
  batchRequestType: "ProductDeliveryOptionUpdate",
  items: [
    {
      requestItem: {
        storeFrontId: 1,
        request: { barcode: "BC-W-0003", deliveryOption: { deliveryDuration: 2 } },
        supplierId: 1111,
        storeFrontCode: "TR",
        barcode: "BC-W-0003",
      },
      status: "SUCCESS",
      failureReasons: [],
    },
  ],
});

/** getUpdateAudits: stage counts pages from 1, dates are ISO strings, `contentId` is a number. */
export const stageUpdateAudits = {
  page: 1,
  size: 10,
  totalPage: 1,
  content: [
    {
      barcode: "BC-W-0003",
      contentId: 5001,
      batchRequestId: "BATCH-W-0003",
      requestDate: "2024-12-05T16:05:37.385Z",
      updates: [
        {
          status: "FAIL",
          completedDate: "2024-12-05T16:05:42.485293495Z",
          rejectReasons: [
            {
              type: "LISTING_NOT_SALEABLE",
              reason: "Product Not Found",
              detail:
                "The product you are trying to update cannot be found in the system. Please make sure the product is active and available.",
            },
          ],
          type: "TITLE",
          changedTitle: "Test Aksesuar api",
          existingTitle: "Test Aksesuar",
        },
      ],
    },
  ],
};

/** A `status=SUCCESS` filter with no match. */
export const stageUpdateAuditsEmpty = { page: 1, size: 10, totalPage: 0, content: [] };

/** 400 of an unapproved update that omits required fields. */
export const stageBusinessError = {
  path: "/sellers/1111/products/unapproved-bulk-update",
  exception: "ClientApiBusinessException",
  traceId: "TRACE-0001",
  timestamp: 1_733_418_337_000,
  errors: [
    {
      key: "productRequest.vatRate.null",
      message: "KDV oranı alanı boş olamaz. Bütün satırların zorunlu alanlarını doldurunuz.",
      errorCode: "",
    },
    {
      key: "productRequest.title.size",
      message: "Ürün Adı 3 karakterden kısa olmamalıdır ve 200 karakterden uzun olmamalıdır.",
      errorCode: "",
    },
  ],
};

/** 500 of a create or an unapproved update whose `attributes` key is missing. */
export const stageMissingAttributesError = {
  path: "/sellers/1111/v2/products",
  exception: "TrendyolSystemException",
  traceId: "TRACE-0002",
  timestamp: 1_733_418_337_000,
  errors: [
    { key: "internal.server.error", message: "Sunucu hatası oluştu", errorCode: "TypeError" },
  ],
};

/** 400 for more than 8 images. */
export const stageImageLimitError = {
  path: "/sellers/1111/products/unapproved-bulk-update",
  exception: "ClientApiBusinessException",
  traceId: "TRACE-0003",
  timestamp: 1_733_418_337_000,
  errors: [
    {
      key: "productRequest.images.size.exceed",
      message: "Gönderilen görsel sayısı 8'den fazla olamaz.",
      errorCode: "BAD_REQUEST",
    },
  ],
};
