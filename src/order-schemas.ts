import * as z from "zod/mini";
import {
  forgivingBoolean,
  forgivingFinite,
  forgivingNumeric,
  forgivingString,
  forgivingStringList,
  anyId as id,
  lenient,
  listOf,
  pageEnvelope,
} from "./schemas.ts";

// Customer and address fields are never listed, so z.object drops them: no personal data leaves the client.
// Statuses are plain strings because Trendyol sends statuses its documentation does not list.

const DiscountDetail = z.object({
  lineItemId: lenient(id),
  lineItemPrice: lenient(z.number()),
  lineItemSellerDiscount: lenient(z.number()),
  lineItemTyDiscount: lenient(z.number()),
});

/** Money fields on a line are per unit; `discountDetails` lists every unit with its own `lineItemId`. */
export const TrendyolOrderLine = z.object({
  lineId: id,
  quantity: lenient(z.int()),
  contentId: lenient(z.int()),
  barcode: lenient(z.string()),
  stockCode: lenient(z.string()),
  productName: lenient(z.string()),
  productSize: lenient(z.string()),
  productColor: lenient(z.string()),
  productCategoryId: lenient(z.int()),
  businessUnit: lenient(z.string()),
  salesCampaignId: lenient(z.int()),
  currencyCode: lenient(z.string()),
  vatRate: lenient(z.number()),
  commission: lenient(z.number()),
  lineGrossAmount: lenient(z.number()),
  lineSellerDiscount: lenient(z.number()),
  lineTyDiscount: lenient(z.number()),
  lineTotalDiscount: lenient(z.number()),
  lineUnitPrice: lenient(z.number()),
  discountDetails: listOf(DiscountDetail),
  orderLineItemStatusName: lenient(z.string()),
  cancelledBy: lenient(z.string()),
  cancelReason: lenient(z.string()),
  cancelReasonCode: lenient(z.int()),
  /**
   * Trendyol's OpenAPI puts the fast-delivery label on lines; its guide sample puts `fastDelivery` and
   * `fastDeliveryType` on the package. Both are kept so the label survives wherever production sends it.
   */
  fastDelivery: forgivingBoolean,
  fastDeliveryType: forgivingString,
  fastDeliveryOptions: forgivingStringList,
});
export type TrendyolOrderLine = z.infer<typeof TrendyolOrderLine>;

export const TrendyolOrderPackage = z.object({
  shipmentPackageId: id,
  orderNumber: id,
  /** Istanbul wall-clock time encoded as UTC epoch; see `orderDateToUtc`. */
  orderDate: lenient(z.number()),
  lastModifiedDate: lenient(z.number()),
  status: lenient(z.string()),
  shipmentPackageStatus: lenient(z.string()),
  createdBy: lenient(z.string()),
  commercial: lenient(z.boolean()),
  micro: lenient(z.boolean()),
  is4P: lenient(z.boolean()),
  isCod: lenient(z.boolean()),
  paymentMethod: lenient(z.string()),
  currencyCode: lenient(z.string()),
  packageGrossAmount: lenient(z.number()),
  packageSellerDiscount: lenient(z.number()),
  packageTyDiscount: lenient(z.number()),
  packageTotalDiscount: lenient(z.number()),
  packageTotalPrice: lenient(z.number()),
  discountDisplays: z.pipe(
    z.nullish(
      z.array(z.object({ displayName: lenient(z.string()), discountAmount: lenient(z.number()) })),
    ),
    z.transform((value) => value ?? []),
  ),
  cargoProviderName: lenient(z.string()),
  cargoTrackingNumber: lenient(id),
  cargoSenderNumber: lenient(id),
  /** Trendyol may change `cargoDeci` after the fact. */
  cargoDeci: lenient(z.number()),
  /** Desi the seller declared. */
  deci: forgivingFinite,
  /**
   * `1` when the seller ships on their own carrier contract; absent when Trendyol's contract applies. Absence is
   * meaningful, so it stays `undefined` and a value that is not a number (or numeric string) also becomes `undefined`.
   */
  whoPays: forgivingNumeric,
  boxQuantity: lenient(z.number()),
  deliveryType: lenient(z.string()),
  /** Package-level fast-delivery flag, and its type (documented: TodayDelivery, SameDayShipping, FastDelivery, or ""). */
  fastDelivery: forgivingBoolean,
  fastDeliveryType: forgivingString,
  agreedDeliveryDate: lenient(z.number()),
  estimatedDeliveryStartDate: lenient(z.number()),
  estimatedDeliveryEndDate: lenient(z.number()),
  originShipmentDate: lenient(z.number()),
  channelId: lenient(z.int()),
  warehouseId: lenient(z.int()),
  shipmentNumber: lenient(id),
  originPackageIds: listOf(id),
  /** True UTC, unlike `orderDate`. */
  packageHistories: listOf(
    z.object({ createdDate: lenient(z.number()), status: lenient(z.string()) }),
  ),
  lines: listOf(TrendyolOrderLine),
});
export type TrendyolOrderPackage = z.infer<typeof TrendyolOrderPackage>;

export const TrendyolOrderStreamPage = z.object({
  content: listOf(TrendyolOrderPackage),
  size: z.optional(z.int()),
  hasMore: lenient(z.boolean()),
  nextCursor: lenient(z.string()),
});
export type TrendyolOrderStreamPage = z.infer<typeof TrendyolOrderStreamPage>;

const ClaimReason = z.object({
  name: lenient(z.string()),
  externalReasonId: lenient(z.int()),
  code: lenient(z.string()),
});

const ClaimItem = z.object({
  id: id,
  orderLineItemId: lenient(id),
  customerClaimItemReason: lenient(ClaimReason),
  trendyolClaimItemReason: lenient(ClaimReason),
  claimItemStatus: lenient(z.object({ name: lenient(z.string()) })),
  resolved: lenient(z.boolean()),
  autoAccepted: lenient(z.boolean()),
  acceptedBySeller: lenient(z.boolean()),
});

const ClaimLine = z.object({
  orderLine: lenient(
    z.object({
      id: lenient(id),
      barcode: lenient(z.string()),
      merchantSku: lenient(z.string()),
      productName: lenient(z.string()),
      productColor: lenient(z.string()),
      productSize: lenient(z.string()),
      productCategory: lenient(z.string()),
      salesCampaignId: lenient(z.int()),
      price: lenient(z.number()),
      vatBaseAmount: lenient(z.number()),
      vatRate: lenient(z.number()),
    }),
  ),
  claimItems: listOf(ClaimItem),
});

// Customer names, the free-text notes and collection-point details are not listed, so they are dropped.
export const TrendyolClaim = z.object({
  id: lenient(id),
  claimId: id,
  orderNumber: lenient(id),
  /** Istanbul wall-clock time encoded as UTC epoch, like order packages. */
  orderDate: lenient(z.number()),
  claimDate: lenient(z.number()),
  lastModifiedDate: lenient(z.number()),
  orderShipmentPackageId: lenient(id),
  orderOutboundPackageId: lenient(id),
  cargoProviderName: lenient(z.string()),
  cargoTrackingNumber: lenient(id),
  cargoTrackingLink: lenient(z.string()),
  cargoSenderNumber: lenient(id),
  items: listOf(ClaimLine),
});
export type TrendyolClaim = z.infer<typeof TrendyolClaim>;

/** Trendyol sends `content: null` for an empty result. */
export const TrendyolClaimPage = z.object({ ...pageEnvelope, content: listOf(TrendyolClaim) });
export type TrendyolClaimPage = z.infer<typeof TrendyolClaimPage>;
