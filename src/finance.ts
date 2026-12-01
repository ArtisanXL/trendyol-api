import type { TrendyolClient } from "./client.ts";
import { assertWindow, type DateWindow } from "./dates.ts";
import { TrendyolRequestError } from "./errors.ts";
import { TrendyolCargoInvoicePage, TrendyolFinancialPage } from "./finance-schemas.ts";
import {
  type IterateOptions,
  type PagedListing,
  type PageRequest,
  type PageResult,
  type PagingRules,
  pagedListing,
} from "./pagination.ts";

export const FINANCE_MAX_WINDOW_DAYS = 15;

const FINANCE_PAGING: PagingRules = {
  maxSize: 1000,
  allowedSizes: [500, 1000],
  defaultSize: 500,
  pageTokens: false,
};
const CARGO_INVOICE_PAGING: PagingRules = {
  maxSize: 1000,
  defaultSize: 500,
  pageTokens: false,
  echoesSize: false, // an empty page reports size 0
};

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

/** Epoch milliseconds by transaction date. The window may span at most 15 days. */
export interface FinancialQuery<T extends string> extends DateWindow {
  transactionType: T;
}

/** Accounting reads (`finance/che`). */
export class FinanceApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  async getSettlements(
    query: FinancialQuery<SettlementTransactionType>,
    request: PageRequest,
  ): Promise<TrendyolFinancialPage> {
    return this.#financial("settlements", query).get(request);
  }

  async *iterateSettlements(
    query: FinancialQuery<SettlementTransactionType>,
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolFinancialPage>> {
    yield* this.#financial("settlements", query).iterate(options);
  }

  async getOtherFinancials(
    query: FinancialQuery<OtherFinancialTransactionType>,
    request: PageRequest,
  ): Promise<TrendyolFinancialPage> {
    return this.#financial("otherfinancials", query).get(request);
  }

  async *iterateOtherFinancials(
    query: FinancialQuery<OtherFinancialTransactionType>,
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolFinancialPage>> {
    yield* this.#financial("otherfinancials", query).iterate(options);
  }

  /**
   * Line items of one cargo invoice; there is no date window. The invoice id is the `id` of the
   * "Kargo Fatura" row of `getOtherFinancials({ transactionType: "DeductionInvoices" })`. Items appear a
   * few days after the shipment, so re-read recent invoices.
   */
  async getCargoInvoiceItems(
    invoiceId: string | number,
    request: PageRequest,
  ): Promise<TrendyolCargoInvoicePage> {
    return this.#cargoInvoice(invoiceId).get(request);
  }

  async *iterateCargoInvoiceItems(
    invoiceId: string | number,
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolCargoInvoicePage>> {
    yield* this.#cargoInvoice(invoiceId).iterate(options);
  }

  #financial(
    endpoint: "settlements" | "otherfinancials",
    query: FinancialQuery<string>,
  ): PagedListing<typeof TrendyolFinancialPage> {
    const { transactionType, startDate, endDate } = query;
    if (!transactionType) throw new TrendyolRequestError("`transactionType` is required");
    assertWindow(
      { startDate, endDate },
      { maxDays: FINANCE_MAX_WINDOW_DAYS, now: this.#client.now() },
    );
    return pagedListing(
      ({ page, size }) =>
        this.#client.get(`finance/che/sellers/${this.#client.sellerId}/${endpoint}`, {
          query: { transactionType, startDate, endDate, page, size },
        }),
      TrendyolFinancialPage,
      FINANCE_PAGING,
    );
  }

  #cargoInvoice(invoiceId: string | number): PagedListing<typeof TrendyolCargoInvoicePage> {
    const id = String(invoiceId).trim();
    if (!id) throw new TrendyolRequestError("`invoiceId` must not be empty");
    return pagedListing(
      ({ page, size }) =>
        this.#client.get(
          `finance/che/sellers/${this.#client.sellerId}/cargo-invoice/${encodeURIComponent(id)}/items`,
          { query: { page, size } },
        ),
      TrendyolCargoInvoicePage,
      CARGO_INVOICE_PAGING,
    );
  }
}
