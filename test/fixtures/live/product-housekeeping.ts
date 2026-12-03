// Sanitized captures of live Trendyol STAGE responses to archiveProducts, unlockProducts, deleteProducts and
// createBrand (taken 2026-12-03 by hand-run throwaway scripts that are not kept in the repo). Kept as observed:
// field names, statuses, the Turkish failure texts, the `requestItem` echo per batch type (the archive echo
// adds `supplierId`, the delete echo adds `storeFrontId` and `storeFrontCode`), the batch type `ProductDelete`.
// Changed: batch ids, barcodes and brand ids are pseudonymized, the supplier id is 1111, trace ids are replaced,
// and every timestamp is shifted back by exactly 104 weeks.

export const stageArchiveAccepted = { batchRequestId: "BATCH-H-0001" };

const batch = (over: Record<string, unknown>) => ({
  batchRequestId: "BATCH-H-0001",
  status: "COMPLETED",
  creationDate: 1_733_423_005_704,
  lastModification: 1_733_423_008_368,
  sourceType: "API",
  itemCount: 1,
  failedItemCount: 0,
  ...over,
});

export const stageArchiveDone = batch({
  batchRequestType: "ProductArchiveUpdate",
  items: [
    {
      requestItem: { archived: true, supplierId: 1111, barcode: "BC-H-0001" },
      status: "SUCCESS",
      failureReasons: [],
    },
  ],
});

export const stageArchiveMissingProduct = batch({
  failedItemCount: 1,
  batchRequestType: "ProductArchiveUpdate",
  items: [
    {
      requestItem: { archived: true, supplierId: 1111, barcode: "BC-H-0404" },
      status: "FAILED",
      failureReasons: ["1111  tedarikçi id si ve BC-H-0404 barkod ile ürün bulunamadı."],
    },
  ],
});

/** Unlocking a product that is not locked: stage fails the item with "no rule found". */
export const stageUnlockNotLocked = batch({
  itemCount: 2,
  failedItemCount: 2,
  batchRequestType: "ProductUnlockUpdate",
  items: [
    {
      requestItem: { barcode: "BC-H-0404" },
      status: "FAILED",
      failureReasons: ["1111  tedarikçi id si ve BC-H-0404 barkod ile ürün bulunamadı."],
    },
    {
      requestItem: { barcode: "BC-H-0001" },
      status: "FAILED",
      failureReasons: ["Kural bulunamadı."],
    },
  ],
});

export const stageDeleteDone = batch({
  batchRequestType: "ProductDelete",
  items: [
    {
      requestItem: { storeFrontId: 1, storeFrontCode: "TR", barcode: "BC-H-0002" },
      status: "SUCCESS",
      failureReasons: [],
    },
  ],
});

/** An approved product, even when archived, is refused with this text. */
export const stageDeleteRefused = batch({
  failedItemCount: 1,
  batchRequestType: "ProductDelete",
  items: [
    {
      requestItem: { storeFrontId: 1, storeFrontCode: "TR", barcode: "BC-H-0001" },
      status: "FAILED",
      failureReasons: [
        "Silmek istediğiniz ürünün satışta olmaması, satıştan kaldırılmamış olması ve önceden arşivlenmiş olması gerekmektedir. Lütfen silmek istediğiniz ürünü arşivledikten sonra silme işlemini gerçekleştirin.",
      ],
    },
  ],
});

/** Stage answers 400 `errors[]` to a repeated delete request of the same supplier. */
export const stageDeleteRepeated = {
  path: "/sellers/1111/products",
  exception: "ClientApiBusinessException",
  traceId: "trace-h-0001",
  timestamp: 1_733_423_100_000,
  errors: [
    {
      key: "batchRequest.recurring.product.delete.not.allowed",
      message: "'1111' ID'li tedarikçi için tekrarlı ürün silme isteği atılamaz.",
      errorCode: "",
    },
  ],
};

export const stageEmptyItems = {
  path: "/sellers/1111/products/archive-state",
  exception: "ClientApiBusinessException",
  traceId: "trace-h-0002",
  timestamp: 1_733_423_200_000,
  errors: [
    { key: "batchRequest.items.empty", message: "Gönderilen items bilgisi boş.", errorCode: "" },
  ],
};

export const stageArchivedNotBoolean = {
  path: "/sellers/1111/products/archive-state",
  exception: "ClientApiBusinessException",
  traceId: "trace-h-0003",
  timestamp: 1_733_423_201_000,
  errors: [
    {
      key: "archived must be a boolean value",
      message: "items.0: archived must be a boolean value",
      errorCode: "BAD_REQUEST",
    },
  ],
};

export const stageBrandCreated = { brandId: 5001 };

export const stageBrandExists = {
  path: "/sellers/1111/brands",
  exception: "ClientApiBusinessException",
  traceId: "trace-h-0004",
  timestamp: 1_733_423_300_000,
  errors: [
    {
      key: "axl20.error",
      message: "AXL20 Test ABC123 marka adına sahip bir marka zaten tanımlıdır.",
      errorCode: "brandAlreadyExists",
    },
  ],
};

export const stageBrandNotAnImage = {
  path: "/sellers/1111/brands",
  exception: "ClientApiBusinessException",
  traceId: "trace-h-0005",
  timestamp: 1_733_423_301_000,
  errors: [
    {
      key: "brand.image.mimetype.invalid",
      message: "Uploaded file must be an image",
      errorCode: "",
    },
  ],
};

export const stageBrandNoExtension = {
  path: "/sellers/1111/brands",
  exception: "ClientApiBusinessException",
  traceId: "trace-h-0006",
  timestamp: 1_733_423_302_000,
  errors: [
    {
      key: "storage.validation.fileExtension.missing",
      message: "File extension is missing",
      errorCode: "",
    },
  ],
};
