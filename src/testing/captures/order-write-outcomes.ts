// What live Trendyol STAGE answered to the order, invoice and common label writes (captured 2026-12-03 by
// hand). Only the status, the error body and the success shape are kept; package ids, line ids and the
// seller id are replaced and timestamps are fixed. Used by tests to prove the error handling accepts the
// bodies Trendyol really sends, which differ from the documented `{ error, message }` shape.
export interface WriteOutcome {
  call: string;
  status: number;
  /** `undefined` means an empty body. */
  body?: unknown;
}

const business = (exception: string, key: string, message: string, errorCode = "") => ({
  timestamp: 1_700_000_000_000,
  exception,
  errors: [{ key, message, errorCode, args: null }],
});

const orderWriteOutcomesRaw = [
  { call: "updatePackageStatus", status: 200 },
  {
    call: "updatePackageStatus without lines",
    status: 404,
    body: business(
      "SellerIntegrationApiDomainNotFoundException",
      "order.filter.request.can.not.be.empty",
      "Order filter request is empty",
    ),
  },
  { call: "cancelOrderPackageItem", status: 200 },
  {
    call: "cancelOrderPackageItem unknown reason",
    status: 400,
    body: business(
      "SellerUnsupplyLimiterApiBusinessException",
      "invalid.unsupplied.reason",
      "Unsupplied reason is not valid",
      "invalid.unsupplied.reason",
    ),
  },
  {
    call: "updateBoxInfo wrong carrier",
    status: 400,
    body: business(
      "TrendyolBusinessException",
      "invalid.cargo.provider.for.box.info",
      "Box info can only be sent for CEVAMP, UPSMP, HOROZMP, CEVATEDARIK, MARSMP, OCTOMP, STARLINKSHB, FLOWPL and BIRGUNDEMP packages.",
    ),
  },
  {
    call: "changeCargoProvider within 5 minutes",
    status: 409,
    body: business(
      "DeliveryApiClientBusinessException",
      "delivery.internal.api.client.error",
      "You changed the cargo of this package recently. Try again in 5 minutes.",
      "RTE003",
    ),
  },
  { call: "updateBoxInfo", status: 200 },
  {
    call: "updateBoxInfo deci below minimum",
    status: 400,
    body: business(
      "TrendyolBusinessException",
      "deci.below.minimum.deci.limit.for.box.info.update",
      "Deci must not be below the minimum limit",
    ),
  },
  {
    call: "updateBoxInfo already assigned",
    status: 400,
    body: business(
      "TrendyolBusinessException",
      "box.info.already.assigned",
      "A box info is already assigned",
    ),
  },
  { call: "changeCargoProvider", status: 200 },
  { call: "updateWarehouse", status: 200 },
  {
    call: "updateWarehouse unknown warehouse",
    status: 400,
    body: business(
      "SellerIntegrationApiBusinessException",
      "warehouse.address.not.found",
      "Address not found. packageId: 9000000001, warehouseId: 1",
    ),
  },
  {
    call: "updateLaborCosts ineligible category",
    status: 400,
    body: business(
      "SupplierApiBusinessException",
      "product.category.is.not.eligible.for.labor.cost.status.invalid",
      "product category is eligible for labor cost",
    ),
  },
  {
    call: "updateLaborCosts unknown line",
    status: 404,
    body: business(
      "SellerIntegrationApiDomainNotFoundException",
      "orderLines.not.found",
      "Line with id: 1 not found.",
    ),
  },
  { call: "sendInvoiceLink", status: 201 },
  { call: "deleteInvoiceLink", status: 201 },
  { call: "uploadInvoiceFile", status: 201 },
  {
    call: "sendInvoiceLink without invoice number and date",
    status: 400,
    body: {
      errors: [
        { statusCode: 400, message: "Invoice meta data invoice date must not be null" },
        { statusCode: 400, message: "Invoice meta data invoice number must not be null" },
      ],
      timestamp: "2026-12-03T00:00:00.000Z",
      path: "/sellers/1111/seller-invoice-links",
    },
  },
  {
    call: "uploadInvoiceFile unknown package",
    status: 404,
    body: {
      errors: [{ statusCode: 404, message: "Package with id '12345' was not found." }],
      timestamp: "2026-12-03T00:00:00.000Z",
      path: "/sellers/1111/seller-invoice-file",
    },
  },
  { call: "createCommonLabel", status: 200 },
  {
    call: "createCommonLabel bad format",
    status: 400,
    body: {
      error: {
        status: 400,
        errors: [
          {
            code: 400,
            type: "EXTERNAL_SERVICE_RETURNED_ERROR",
            title: "format: Invalid format type",
          },
        ],
      },
    },
  },
  {
    call: "createCommonLabel non-numeric tracking number",
    status: 500,
    body: {
      error: {
        status: 500,
        errors: [
          {
            code: 500,
            type: "MethodArgumentTypeMismatchException",
            title: "Failed to convert value of type 'java.lang.String' to required type 'long'",
          },
        ],
      },
    },
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const orderWriteOutcomes: WriteOutcome[] = orderWriteOutcomesRaw;
