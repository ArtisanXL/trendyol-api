import type { WriteOutcome } from "./order-write-outcomes.ts";

// What live Trendyol STAGE answered to the split, alternative delivery and manual delivery writes
// (captured 2026-12-03 by hand). Only the status and the error body are kept; package ids, line ids,
// order ids and the seller id are replaced, timestamps are fixed and the (Turkish) messages are
// paraphrased in English. Every successful split answered 200 with an EMPTY body, although the docs
// promise new package ids. Calls to paths that do not exist on stage (the reference
// `alternative-delivery-digital`, `manual-invoice-delivery*`) answered an empty 401 from the gateway.
const business = (exception: string, key: string, message: string, args: unknown = null) => ({
  timestamp: 1_700_000_000_000,
  exception,
  errors: [{ key, message, errorCode: "", args }],
});

const splitDeliveryOutcomesRaw = [
  { call: "splitPackageByLines one group", status: 200 },
  { call: "splitPackageByLines two groups", status: 200 },
  { call: "splitPackageByQuantity lineQuantities", status: 200 },
  { call: "splitPackageByQuantity packages", status: 200 },
  {
    call: "splitPackageByLines empty orderLineIds",
    status: 400,
    body: business(
      "MethodArgumentNotValidException",
      "OrderLineIds",
      "OrderLineIds must be min 1",
      ["[]"],
    ),
  },
  {
    call: "splitPackageByLines every line of the package",
    status: 400,
    body: business(
      "TrendyolBusinessException",
      "fulfillment.api.split.is.not.valid.request.generated.the.same.package",
      "The split request lines already form a package of their own.",
      [],
    ),
  },
  {
    call: "splitPackageByLines unknown line id",
    status: 500,
    body: business(
      "IntegrationApiInternalException",
      "unexpected.error",
      "runtime error: index out of range [0] with length 0",
    ),
  },
  {
    call: "splitPackageByLines Shipped package",
    status: 400,
    body: business(
      "SupplierApiBusinessException",
      "orderLines.status.invalid",
      "The lines of this package are not in a status that allows splitting.",
    ),
  },
  {
    call: "splitPackageByQuantity package not splittable",
    status: 400,
    body: business(
      "TrendyolBusinessException",
      "fulfillment.api.split.is.not.valid.shipment.package.not.available.for.split",
      "The package status does not allow splitting.",
      [],
    ),
  },
  {
    call: "splitPackageByQuantity quantity above the line quantity",
    status: 500,
    body: { timestamp: 1_700_000_000_000, exception: "InternalServerError", errors: null },
  },
  { call: "deliveredByService", status: 200 },
  {
    call: "deliveredByService not eligible",
    status: 400,
    body: business(
      "SellerIntegrationApiBusinessException",
      "shipment.package.is.not.eligible.to.delivered.by.service",
      "The package is not eligible for shipment by the authorized service.",
    ),
  },
  { call: "processAlternativeDelivery phone", status: 200 },
  { call: "processAlternativeDelivery link with boxQuantity and deci", status: 200 },
  {
    call: "processAlternativeDelivery empty trackingInfo",
    status: 400,
    body: business(
      "MethodArgumentNotValidException",
      "TrackingInfo",
      "TrackingInfo must be required ",
      [""],
    ),
  },
  {
    call: "processAlternativeDelivery digitalCode too short",
    status: 400,
    body: business(
      "MethodArgumentNotValidException",
      "digitalGoodRequest.digitalCode.size",
      "DigitalCode must be 6 to 120 characters.",
      [],
    ),
  },
  {
    call: "processAlternativeDelivery digitalCode without phone",
    status: 400,
    body: business(
      "MethodArgumentNotValidException",
      "IsPhoneNumber",
      "IsPhoneNumber must be true for digital deliveries.",
    ),
  },
  {
    call: "processAlternativeDelivery digitalCode on a physical package",
    status: 400,
    body: business(
      "TrendyolBusinessException",
      "digital.good.business.unit.not.valid",
      "Business unit is not Digital Goods for orderId: 1, orderLineItemId: 2, businessUnit: Home",
      ["1", "2", "Home"],
    ),
  },
  { call: "manualDeliverByPackageId", status: 200 },
  { call: "manualDeliverByTrackingNumber", status: 200 },
  {
    call: "manualDeliverByPackageId shipped less than six hours ago",
    status: 400,
    body: business(
      "SupplierApiBusinessException",
      "shipment.package.date.is.unavailable.to.be.delivered",
      "At least six hours must pass before the package can be marked delivered.",
    ),
  },
  { call: "manualReturnByPackageId", status: 200 },
  { call: "manualReturnByTrackingNumber", status: 200 },
  {
    call: "manualReturnByPackageId not alternative delivery",
    status: 400,
    body: business(
      "SupplierApiBusinessException",
      "shipment.cargo.provider.name.is.invalid",
      "The package cargo must be alternative delivery.",
    ),
  },
  { call: "alternative-delivery-digital (reference path, not on stage)", status: 401 },
  { call: "manual-invoice-delivery (reference path, not on stage)", status: 401 },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const splitDeliveryOutcomes: WriteOutcome[] = splitDeliveryOutcomesRaw;
