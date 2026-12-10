// Finance: settlements, other financials, payment orders and cargo invoice items, and the input rules of
// the finance reads.
import * as z from "zod/mini";
import { TrendyolRequestError } from "./errors.ts";
import {
  dateWindow,
  type Lookback,
  nonEmptyString,
  optional,
  parseInput,
  pattern,
  pipe,
  refine,
  string,
  trimmedId,
} from "./input.ts";
import {
  anyId,
  forgivingId,
  forgivingInt,
  forgivingNumber,
  forgivingString,
  identity,
  pagedOf,
} from "./schemas.ts";

// Seller, store and address fields are not listed, so z.object drops them.
// Leniency follows the one rule in schemas.ts: only a row's own `id` is checked. Keys of other records (order
// number, package and line ids, payment order id) are forgiving, so one bad row never stalls a walk.

/** Used by both `settlements` and `otherfinancials`. `transactionType` is a string, e.g. "Kargo Fatura". */
export const TrendyolFinancialTransaction = z.object({
  /** For a "Kargo Fatura" row of `DeductionInvoices` this is the cargo invoice serial number. */
  id: identity(anyId),
  transactionDate: forgivingInt,
  transactionType: forgivingString,
  description: forgivingString,
  barcode: forgivingId,
  debt: forgivingNumber,
  credit: forgivingNumber,
  receiptId: forgivingId,
  paymentPeriod: forgivingNumber,
  paymentOrderId: forgivingId,
  paymentDate: forgivingInt,
  commissionRate: forgivingNumber,
  commissionAmount: forgivingNumber,
  commissionInvoiceSerialNumber: forgivingString,
  sellerRevenue: forgivingNumber,
  orderNumber: forgivingId,
  /** Istanbul wall-clock time encoded as UTC epoch. */
  orderDate: forgivingInt,
  shipmentPackageId: forgivingId,
  orderLineItemId: forgivingId,
  country: forgivingString,
  currency: forgivingString,
  affiliate: forgivingString,
});
export type TrendyolFinancialTransaction = z.infer<typeof TrendyolFinancialTransaction>;

export const TrendyolFinancialPage = pagedOf(TrendyolFinancialTransaction);
export type TrendyolFinancialPage = z.infer<typeof TrendyolFinancialPage>;

/** A cargo invoice line has no key of its own, so every field is forgiving. */
export const TrendyolCargoInvoiceItem = z.object({
  shipmentPackageType: forgivingString,
  parcelUniqueId: forgivingId,
  orderNumber: forgivingId,
  amount: forgivingNumber,
  desi: forgivingNumber,
});
export type TrendyolCargoInvoiceItem = z.infer<typeof TrendyolCargoInvoiceItem>;

export const TrendyolCargoInvoicePage = pagedOf(TrendyolCargoInvoiceItem);
export type TrendyolCargoInvoicePage = z.infer<typeof TrendyolCargoInvoicePage>;

// Bank, IBAN, account and region-address style fields are not listed, so z.object drops them.

/** One paid payment order; `id` is the `paymentOrderId` that filters settlements and other financials. */
export const TrendyolPaymentOrder = z.object({
  id: identity(anyId),
  status: forgivingString,
  amount: forgivingNumber,
  /** Epoch milliseconds when the payment order was paid out. */
  payoutDate: forgivingInt,
  paymentType: forgivingString,
  regionCode: forgivingString,
});
export type TrendyolPaymentOrder = z.infer<typeof TrendyolPaymentOrder>;

export const TrendyolPaymentOrderPage = pagedOf(TrendyolPaymentOrder);
export type TrendyolPaymentOrderPage = z.infer<typeof TrendyolPaymentOrderPage>;

// --- inputs ------------------------------------------------------------------

export const FINANCE_MAX_WINDOW_DAYS = 15;

export type SettlementTransactionType =
  | "Sale"
  | "Return"
  | "Discount"
  | "DiscountCancel"
  | "Coupon"
  | "CouponCancel"
  | "ProvisionPositive"
  | "ProvisionNegative"
  | "ManualRefund"
  | "ManualRefundCancel"
  | "TyDiscount"
  | "TyDiscountCancel"
  | "TyCoupon"
  | "TyCouponCancel"
  | "SellerRevenuePositive"
  | "SellerRevenueNegative"
  | "CommissionPositive"
  | "CommissionNegative"
  | "SellerRevenuePositiveCancel"
  | "SellerRevenueNegativeCancel"
  | "CommissionPositiveCancel"
  | "CommissionNegativeCancel"
  | "DeliveryFee"
  | "DeliveryFeeCancel"
  | "PayByLink";

export type OtherFinancialTransactionType =
  | "Stoppage"
  | "CashAdvance"
  | "WireTransfer"
  | "IncomingTransfer"
  | "ReturnInvoice"
  | "CommissionAgreementInvoice"
  | "PaymentOrder"
  | "DeductionInvoices"
  | "FinancialItem";

/** Only valid together with `transactionType: "DeductionInvoices"`. */
export type OtherFinancialTransactionSubType = "PlatformServiceFee";

/**
 * One of `startDate` + `endDate` (epoch milliseconds by transaction date, at most 15 days apart),
 * `paymentDate` or `paymentOrderId` is required. `paymentDate` and `paymentOrderId` need no date window;
 * when a window is given as well it must obey the same limits. The filters combine as AND.
 */
export interface FinancialQuery<T extends string> {
  transactionType: T;
  startDate?: number;
  endDate?: number;
  /** `yyyy-MM-dd` (Europe/Istanbul): filters by payout/due date instead of transaction date. */
  paymentDate?: string;
  /** The `id` of a payment order from `getPaymentOrders`. */
  paymentOrderId?: string | number;
}

export interface OtherFinancialQuery extends FinancialQuery<OtherFinancialTransactionType> {
  /** Narrows platform fees. Live, Trendyol accepted it but did not narrow the rows. */
  transactionSubType?: OtherFinancialTransactionSubType;
}

const paymentOrderIdRule = pipe(trimmedId, pattern(/^[1-9]\d*$/, "a positive integer id"));

const isoDate = refine(string(), (value) => {
  const date = new Date(`${value}T00:00:00Z`);
  const valid =
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(date.getTime()) &&
    date.toISOString().startsWith(value);
  return valid ? undefined : "must be a real date as yyyy-MM-dd";
});

/**
 * Checks a settlements or other-financials query before any request and returns what is sent: the
 * transaction type, then the payment order id, the payment date and the date window, then the rules that
 * join them.
 */
export function financialQuery(
  endpoint: "getSettlements" | "getOtherFinancials",
  query: FinancialQuery<string> & { transactionSubType?: string },
  lookback: Lookback,
) {
  const { transactionType, paymentDate, transactionSubType } = query;
  parseInput(nonEmptyString(), transactionType, "transactionType");
  const paymentOrderId = parseInput(
    optional(paymentOrderIdRule),
    query.paymentOrderId,
    "paymentOrderId",
  );
  parseInput(optional(isoDate), paymentDate, "paymentDate");
  const { startDate, endDate } = parseInput(
    dateWindow({ maxDays: FINANCE_MAX_WINDOW_DAYS, lookback }),
    query,
    "query",
  );
  if (startDate === undefined && paymentDate === undefined && paymentOrderId === undefined) {
    throw new TrendyolRequestError(
      "give `startDate` and `endDate`, or `paymentDate`, or `paymentOrderId`",
    );
  }
  if (transactionSubType !== undefined) {
    if (endpoint !== "getOtherFinancials" || transactionType !== "DeductionInvoices") {
      throw new TrendyolRequestError(
        '`transactionSubType` is only valid with `transactionType: "DeductionInvoices"` on other financials',
      );
    }
    if (transactionSubType !== "PlatformServiceFee") {
      throw new TrendyolRequestError('`transactionSubType` must be "PlatformServiceFee"');
    }
  }
  return { transactionType, transactionSubType, startDate, endDate, paymentDate, paymentOrderId };
}
