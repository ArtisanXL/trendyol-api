import * as z from "zod/mini";
import { anyId, lenient, nullablePagedOf } from "./schemas.ts";

// Seller, store and address fields are not listed, so z.object drops them.

/** Used by both `settlements` and `otherfinancials`. `transactionType` is a string, e.g. "Kargo Fatura". */
export const TrendyolFinancialTransaction = z.object({
  /** For a "Kargo Fatura" row of `DeductionInvoices` this is the cargo invoice serial number. */
  id: anyId,
  transactionDate: lenient(z.number()),
  transactionType: z.string(),
  description: lenient(z.string()),
  barcode: lenient(z.string()),
  debt: lenient(z.number()),
  credit: lenient(z.number()),
  receiptId: lenient(anyId),
  paymentPeriod: lenient(z.number()),
  paymentOrderId: lenient(anyId),
  paymentDate: lenient(z.number()),
  commissionRate: lenient(z.number()),
  commissionAmount: lenient(z.number()),
  commissionInvoiceSerialNumber: lenient(z.string()),
  sellerRevenue: lenient(z.number()),
  orderNumber: lenient(anyId),
  /** Istanbul wall-clock time encoded as UTC epoch. */
  orderDate: lenient(z.number()),
  shipmentPackageId: lenient(anyId),
  orderLineItemId: lenient(anyId),
  country: lenient(z.string()),
  currency: lenient(z.string()),
  affiliate: lenient(z.string()),
});
export type TrendyolFinancialTransaction = z.infer<typeof TrendyolFinancialTransaction>;

export const TrendyolFinancialPage = nullablePagedOf(TrendyolFinancialTransaction);
export type TrendyolFinancialPage = z.infer<typeof TrendyolFinancialPage>;

export const TrendyolCargoInvoiceItem = z.object({
  shipmentPackageType: lenient(z.string()),
  parcelUniqueId: lenient(anyId),
  orderNumber: lenient(anyId),
  amount: lenient(z.number()),
  desi: lenient(z.number()),
});
export type TrendyolCargoInvoiceItem = z.infer<typeof TrendyolCargoInvoiceItem>;

export const TrendyolCargoInvoicePage = nullablePagedOf(TrendyolCargoInvoiceItem);
export type TrendyolCargoInvoicePage = z.infer<typeof TrendyolCargoInvoicePage>;

// Bank, IBAN, account and region-address style fields are not listed, so z.object drops them.

/** One paid payment order; `id` is the `paymentOrderId` that filters settlements and other financials. */
export const TrendyolPaymentOrder = z.object({
  id: anyId,
  status: lenient(z.string()),
  amount: lenient(z.number()),
  /** Epoch milliseconds when the payment order was paid out. */
  payoutDate: lenient(z.number()),
  paymentType: lenient(z.string()),
  regionCode: lenient(z.string()),
});
export type TrendyolPaymentOrder = z.infer<typeof TrendyolPaymentOrder>;

export const TrendyolPaymentOrderPage = nullablePagedOf(TrendyolPaymentOrder);
export type TrendyolPaymentOrderPage = z.infer<typeof TrendyolPaymentOrderPage>;
