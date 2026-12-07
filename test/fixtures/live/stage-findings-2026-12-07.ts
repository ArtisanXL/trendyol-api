// Error bodies Trendyol STAGE answered on 2026-12-07 (issues #37, #38, #39), cut down to the key and the
// message (or the title). No ids, links, numbers or personal data: placeholders such as `<id>` stand where
// stage echoed one. Messages are Trendyol's own, mostly Turkish.

const orderErrors = (key: string, message: string) => ({ errors: [{ key, message }] });
const requestFailed = { exception: "Request Failed", errors: null };

export const stageSplitSamePackage = orderErrors(
  "fulfillment.api.split.is.not.valid.request.generated.the.same.package",
  "Paket bölme isteğindeki sipariş kalemleri zaten ayrı bir pakette bulunmaktadır.",
);
export const stageSplitRecurringLineIds = orderErrors(
  "fulfillment.api.split.is.not.valid.request.contains.recurring.order.line.item.ids",
  "Paket bölme isteğinde mükerrer sipariş kalem numarası bulunamaz.",
);
export const stageSplitNotAvailable = orderErrors(
  "fulfillment.api.split.is.not.valid.shipment.package.not.available.for.split",
  "Paket statüsü bölmeye uygun değildir.",
);
export const stageSplitLineIdEmpty = orderErrors(
  "fulfillment.api.split.request.order.line.id.empty",
  "Paketi bölmek için bölünecek ürünleri seçmeniz gerekmektedir.",
);
export const stageSplitUnknownLine = orderErrors("orders.not.found", "Order not found");

export const stageLaborCostNotEligible = orderErrors(
  "product.category.is.not.eligible.for.labor.cost.status.invalid",
  "product category is eligible for labor cost",
);
export const stageDigitalBusinessUnit = orderErrors(
  "digital.good.business.unit.not.valid",
  "Business unit is not Digital Goods for orderId: <id>, orderLineItemId: <id>, businessUnit: Temizlik",
);
export const stageManualDeliverTooEarly = orderErrors(
  "shipment.package.date.is.unavailable.to.be.delivered",
  "Paketin statüsünün teslim edildi olması için en az altı saat geçmelidir. Shipment package id: <id>",
);
export const stageManualDeliverStatus = orderErrors(
  "shipment.package.status.is.unavailable.to.be.delivered",
  "Paketin statüsü teslim edilmeye uygun değildir. Shipment package id: <id>",
);
export const stageCargoProviderTex = {
  exception: "DeliveryApiClientBusinessException",
  errors: [
    {
      key: "delivery.internal.api.client.error",
      errorCode: "CPE007",
      message:
        "Trendyol Express Marketplace ile taşınamadığı için kargo firması değiştirilememektedir.",
    },
  ],
};

/** Invoice errors use `{ errors: [{ statusCode, message }] }`. The 409 message echoes the submitted link. */
export const stageInvoiceLinkExists = {
  errors: [
    {
      statusCode: 409,
      message:
        "InvoiceLinkSaveRequest is already exist, ShipmentPackageId: <id>, InvoiceLink: <link>",
    },
  ],
};
export const stageInvoiceLinkUsed = {
  errors: [
    {
      statusCode: 400,
      message:
        "Yüklemiş olduğunuz faturaya ait link <id> numaralı paket için önceden gönderilmiştir.",
    },
  ],
};

/** Common label errors use `{ error: { status, errors: [{ code, type, title }] } }`. */
export const stageLabelPackageStatusNotValid = {
  error: {
    status: 400,
    errors: [
      {
        code: 400,
        type: "PACKAGE_STATUS_NOT_VALID",
        title:
          "Statüsü uygun olmayan bir gönderi için barkod oluşturulamaz. Paketin durumunu kontrol ediniz.",
      },
    ],
  },
};

export const stageCreatedClaim = {
  claimId: "claim-1",
  cargoTrackingNumber: 7_330_000_000,
  claimItemIds: ["item-1"],
};
export const stageClaimShipmentCompanyInvalid = {
  exception: "Validation error: %v",
  errors: [
    {
      key: "create.claim.shipmentCompanyId.invalid",
      message:
        "ShipmentCompanyId: 0 hatalıdır. Firmanıza tanımlı shipmentCompanyId bilgisini iletmeniz gerekmektedir.",
      errorCode: "SELLER_INTEGRATION_API-000001",
    },
  ],
};
export const stageClaimReasonNotFound = {
  exception: "DomainNotFoundException",
  errors: [{ key: "claim.item.reason.not.found", message: "<id> Geçersiz iade sebebi" }],
};
export const stageClaimNotClaimable = {
  exception: "OrderLineNotClaimableException",
  errors: [
    { key: "order.line.not.claimable", message: "İade açılabilecek bir ürün bulunamamıştır." },
  ],
};
export const stageClaimQuantityExceeded = {
  exception: "ClaimItemQuantityExceededException",
  errors: [
    {
      key: "order.line.item.quantity.exceed",
      message: "Iade edilmek istenen urun sayisi var olan urun sayisindan fazla olamaz.",
    },
  ],
};
/** Reason 1651 of `createClaimIssue` (always 400), an unknown reason (404) and a list over 1000 (500). */
export const stageClaimRequestFailed = requestFailed;

export const stageUpdateAuditsNoStatus = orderErrors("internal.error", "Internal server error");
export const stageBrandInvalidStorefront = orderErrors(
  "invalid.storefrontcode",
  "Invalid store front code.",
);

/** `getUpdateAudits?status=FAIL` for an approved product that is not for sale (ids and dates replaced). */
export const stageUpdateAuditFail = {
  page: 1,
  size: 50,
  totalPage: 1,
  content: [
    {
      barcode: "BC-0001",
      contentId: 5001,
      batchRequestId: "BATCH-0001",
      requestDate: "2026-12-07T10:00:00Z",
      updates: [
        {
          status: "FAIL",
          completedDate: "2026-12-07T10:00:05Z",
          type: "TITLE",
          changedTitle: "New title",
          existingTitle: "Old title",
          rejectReasons: [
            {
              type: "LISTING_NOT_SALEABLE",
              reason: "Product Not Found",
              detail:
                "The product you are trying to update cannot be found in the system. Please make sure the product is active and available.",
            },
          ],
        },
      ],
    },
  ],
};

/** A `ProductV2Update` batch whose title-only content item failed. */
export const stageContentUpdateFailed = {
  batchRequestId: "BATCH-0002",
  status: "COMPLETED",
  itemCount: 1,
  failedItemCount: 1,
  batchRequestType: "ProductV2Update",
  items: [
    {
      requestItem: { updateRequest: { contentId: 5001, title: "New title" } },
      status: "FAILED",
      failureReasons: ["Açıklama veya HTML açıklama alanlarından en az biri dolu olmalıdır."],
    },
  ],
};

/** An unlock batch of a real locked product: accepted, then stuck `IN_PROGRESS` without items. */
export const stageUnlockStuck = {
  batchRequestId: "BATCH-0003",
  status: "IN_PROGRESS",
  itemCount: 1,
  batchRequestType: "ProductUnlockUpdate",
  items: [],
};
