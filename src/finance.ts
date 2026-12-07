import type { TrendyolClient } from "./client.ts";
import { assertWindow } from "./dates.ts";
import { callEndpoint, defineEndpoint, json } from "./endpoint.ts";
import { TrendyolRequestError } from "./errors.ts";
import {
  TrendyolCargoInvoicePage,
  TrendyolFinancialPage,
  TrendyolPaymentOrderPage,
} from "./finance-schemas.ts";
import {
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
  type IterateOptions,
  type PagedPages,
  type PageRequest,
  type PageResult,
  type PagingRules,
  pagedListing,
} from "./pagination.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";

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

const PAYMENT_ORDER_PAGING: PagingRules = {
  maxSize: 10, // larger sizes are silently clamped to 10, which would break short-page detection
  pageTokens: false,
};

/** Trendyol documents no service group for the finance reads: the per-endpoint window is intentional. */
const FINANCIAL_ENDPOINTS = {
  settlements: defineEndpoint({
    method: "GET",
    path: "finance/che/sellers/{sellerId}/settlements",
    kind: "read",
    pacing: ENDPOINT_PACING,
    response: json(TrendyolFinancialPage),
  }),
  otherfinancials: defineEndpoint({
    method: "GET",
    path: "finance/che/sellers/{sellerId}/otherfinancials",
    kind: "read",
    pacing: ENDPOINT_PACING,
    response: json(TrendyolFinancialPage),
  }),
} as const;
const GET_PAYMENT_ORDERS = defineEndpoint({
  method: "GET",
  path: "finance/che/sellers/{sellerId}/payment-order",
  kind: "read",
  pacing: ENDPOINT_PACING,
  response: json(TrendyolPaymentOrderPage),
});
const GET_CARGO_INVOICE_ITEMS = defineEndpoint({
  method: "GET",
  path: "finance/che/sellers/{sellerId}/cargo-invoice/{invoiceId}/items",
  kind: "read",
  pacing: ENDPOINT_PACING,
  response: json(TrendyolCargoInvoicePage),
});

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
    query: OtherFinancialQuery,
    request: PageRequest,
  ): Promise<TrendyolFinancialPage> {
    return this.#financial("otherfinancials", query).get(request);
  }

  async *iterateOtherFinancials(
    query: OtherFinancialQuery,
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolFinancialPage>> {
    yield* this.#financial("otherfinancials", query).iterate(options);
  }

  /** Paid payment orders, newest first. `id` is the `paymentOrderId` accepted by the finance reads. */
  async getPaymentOrders(request: PageRequest): Promise<TrendyolPaymentOrderPage> {
    return this.#paymentOrders().get(request);
  }

  async *iteratePaymentOrders(
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolPaymentOrderPage>> {
    yield* this.#paymentOrders().iterate(options);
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

  #paymentOrders(): PagedPages<TrendyolPaymentOrderPage> {
    return pagedListing(
      ({ page, size }) => callEndpoint(this.#client, GET_PAYMENT_ORDERS, { query: { page, size } }),
      PAYMENT_ORDER_PAGING,
    );
  }

  #financial(
    endpoint: "settlements" | "otherfinancials",
    query: FinancialQuery<string> & { transactionSubType?: string },
  ): PagedPages<TrendyolFinancialPage> {
    const { transactionType, startDate, endDate, paymentDate, transactionSubType } = query;
    parseInput(nonEmptyString(), transactionType, "transactionType");
    const paymentOrderId = parseInput(
      optional(paymentOrderIdRule),
      query.paymentOrderId,
      "paymentOrderId",
    );
    parseInput(optional(isoDate), paymentDate, "paymentDate");
    if (startDate === undefined && endDate === undefined) {
      if (paymentDate === undefined && paymentOrderId === undefined) {
        throw new TrendyolRequestError(
          "give `startDate` and `endDate`, or `paymentDate`, or `paymentOrderId`",
        );
      }
    } else {
      if (startDate === undefined || endDate === undefined) {
        throw new TrendyolRequestError("`startDate` and `endDate` must be given together");
      }
      assertWindow(
        { startDate, endDate },
        {
          maxDays: FINANCE_MAX_WINDOW_DAYS,
          maxLookbackDays: this.#client.maxLookbackDays,
          now: this.#client.now(),
        },
      );
    }
    if (transactionSubType !== undefined) {
      if (endpoint !== "otherfinancials" || transactionType !== "DeductionInvoices") {
        throw new TrendyolRequestError(
          '`transactionSubType` is only valid with `transactionType: "DeductionInvoices"` on other financials',
        );
      }
      if (transactionSubType !== "PlatformServiceFee") {
        throw new TrendyolRequestError('`transactionSubType` must be "PlatformServiceFee"');
      }
    }
    return pagedListing(
      ({ page, size }) =>
        callEndpoint(this.#client, FINANCIAL_ENDPOINTS[endpoint], {
          query: {
            transactionType,
            transactionSubType,
            startDate,
            endDate,
            paymentDate,
            paymentOrderId,
            page,
            size,
          },
        }),
      FINANCE_PAGING,
    );
  }

  #cargoInvoice(invoiceId: string | number): PagedPages<TrendyolCargoInvoicePage> {
    const id = parseInput(trimmedId, invoiceId, "invoiceId");
    return pagedListing(
      ({ page, size }) =>
        callEndpoint(this.#client, GET_CARGO_INVOICE_ITEMS, {
          params: { invoiceId: id },
          query: { page, size },
        }),
      CARGO_INVOICE_PAGING,
    );
  }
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
