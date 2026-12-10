import type { CallOptions } from "./call-options.ts";
import type { TrendyolClient } from "./client.ts";
import { contextOf } from "./client-context.ts";
import { defineEndpoint, json, pagedReads } from "./endpoint.ts";
import {
  type FinancialQuery,
  financialQuery,
  type OtherFinancialQuery,
  type SettlementTransactionType,
  TrendyolCargoInvoicePage,
  TrendyolFinancialPage,
  TrendyolPaymentOrderPage,
} from "./finance-schemas.ts";
import { lookbackOf, parseInput, trimmedId } from "./input.ts";
import type { IterateOptions, PagedPages, PageRequest, PageResult } from "./pagination.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";

/**
 * Trendyol documents no service group for the finance reads: the per-endpoint window is intentional.
 * @internal See `MODULE_ENDPOINTS` in endpoint-registry.ts.
 */
export const FINANCE_ENDPOINTS = {
  getSettlements: defineEndpoint({
    method: "GET",
    path: "finance/che/sellers/{sellerId}/settlements",
    kind: "read",
    pacing: ENDPOINT_PACING,
    response: json(TrendyolFinancialPage),
    paging: { maxSize: 1000, allowedSizes: [500, 1000], defaultSize: 500, pageTokens: false },
  }),
  getOtherFinancials: defineEndpoint({
    method: "GET",
    path: "finance/che/sellers/{sellerId}/otherfinancials",
    kind: "read",
    pacing: ENDPOINT_PACING,
    response: json(TrendyolFinancialPage),
    paging: { maxSize: 1000, allowedSizes: [500, 1000], defaultSize: 500, pageTokens: false },
  }),
  getPaymentOrders: defineEndpoint({
    method: "GET",
    path: "finance/che/sellers/{sellerId}/payment-order",
    kind: "read",
    pacing: ENDPOINT_PACING,
    response: json(TrendyolPaymentOrderPage),
    paging: {
      maxSize: 10, // larger sizes are silently clamped to 10, which would break short-page detection
      pageTokens: false,
    },
  }),
  getCargoInvoiceItems: defineEndpoint({
    method: "GET",
    path: "finance/che/sellers/{sellerId}/cargo-invoice/{invoiceId}/items",
    kind: "read",
    pacing: ENDPOINT_PACING,
    response: json(TrendyolCargoInvoicePage),
    paging: {
      maxSize: 1000,
      defaultSize: 500,
      pageTokens: false,
      echoesSize: false, // an empty page reports size 0
    },
  }),
} as const;

/** Accounting reads (`finance/che`). */
export class FinanceApi {
  readonly #client: TrendyolClient;

  /** Built by `TrendyolClient`; use `client.finance`. @internal */
  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  async getSettlements(
    query: FinancialQuery<SettlementTransactionType>,
    request: PageRequest,
    options?: CallOptions,
  ): Promise<TrendyolFinancialPage> {
    return this.#financial("getSettlements", query).get(request, options);
  }

  async *iterateSettlements(
    query: FinancialQuery<SettlementTransactionType>,
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolFinancialPage>> {
    yield* this.#financial("getSettlements", query).iterate(options);
  }

  async getOtherFinancials(
    query: OtherFinancialQuery,
    request: PageRequest,
    options?: CallOptions,
  ): Promise<TrendyolFinancialPage> {
    return this.#financial("getOtherFinancials", query).get(request, options);
  }

  async *iterateOtherFinancials(
    query: OtherFinancialQuery,
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolFinancialPage>> {
    yield* this.#financial("getOtherFinancials", query).iterate(options);
  }

  /** Paid payment orders, newest first. `id` is the `paymentOrderId` accepted by the finance reads. */
  async getPaymentOrders(
    request: PageRequest,
    options?: CallOptions,
  ): Promise<TrendyolPaymentOrderPage> {
    return this.#paymentOrders().get(request, options);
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
    options?: CallOptions,
  ): Promise<TrendyolCargoInvoicePage> {
    return this.#cargoInvoice(invoiceId).get(request, options);
  }

  async *iterateCargoInvoiceItems(
    invoiceId: string | number,
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolCargoInvoicePage>> {
    yield* this.#cargoInvoice(invoiceId).iterate(options);
  }

  #paymentOrders(): PagedPages<TrendyolPaymentOrderPage> {
    return pagedReads(this.#client, FINANCE_ENDPOINTS.getPaymentOrders, {});
  }

  #financial(
    endpoint: "getSettlements" | "getOtherFinancials",
    query: FinancialQuery<string> & { transactionSubType?: string },
  ): PagedPages<TrendyolFinancialPage> {
    return pagedReads(this.#client, FINANCE_ENDPOINTS[endpoint], {
      query: financialQuery(endpoint, query, lookbackOf(contextOf(this.#client))),
    });
  }

  #cargoInvoice(invoiceId: string | number): PagedPages<TrendyolCargoInvoicePage> {
    const id = parseInput(trimmedId, invoiceId, "invoiceId");
    return pagedReads(this.#client, FINANCE_ENDPOINTS.getCargoInvoiceItems, {
      params: { invoiceId: id },
    });
  }
}
