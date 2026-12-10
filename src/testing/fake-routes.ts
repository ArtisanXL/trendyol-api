// The fake Trendyol's own route table, written by hand from Trendyol's API documentation (ADR-0011). It must
// never import or derive from the endpoint declarations: a table generated from them would agree with them by
// construction and could never catch a wrong method or path. `test/fake-trendyol-coverage.test.ts` checks that
// every declaration has a route here, and `test/architecture.test.ts` that nothing here reaches an endpoint
// module.

import { batchResultCaptures } from "./captures/batch-results.ts";
import { brandPages } from "./captures/brands.ts";
import { brandsByNameReads } from "./captures/brands-by-name.ts";
import { cargoInvoiceItemPages } from "./captures/cargo-invoices.ts";
import { cargoProviderReads } from "./captures/cargo-providers.ts";
import { categoryAttributeValueReads } from "./captures/category-attribute-values.ts";
import { categoryAttributeReads } from "./captures/category-attributes.ts";
import { categoryTreeReads } from "./captures/category-tree.ts";
import { claimIssueReasonCaptures } from "./captures/claim-issue-reasons.ts";
import { claimItemAuditCaptures } from "./captures/claim-item-audits.ts";
import { claimWindows } from "./captures/claims.ts";
import { commonLabelCaptures } from "./captures/common-label.ts";
import { compensationTicketWindows } from "./captures/compensation-tickets.ts";
import { financeWindows } from "./captures/finance.ts";
import { financeByPaymentOrderPages } from "./captures/finance-by-payment-order.ts";
import { azerbaijanCityCaptures } from "./captures/location-az-cities.ts";
import { azerbaijanDistrictCaptures } from "./captures/location-az-districts.ts";
import { countryCaptures } from "./captures/location-countries.ts";
import { countryCityCaptures } from "./captures/location-country-cities.ts";
import { countryDistrictCaptures } from "./captures/location-country-districts.ts";
import { turkeyCityCaptures } from "./captures/location-tr-cities.ts";
import { turkeyDistrictCaptures } from "./captures/location-tr-districts.ts";
import { turkeyNeighborhoodCaptures } from "./captures/location-tr-neighborhoods.ts";
import { orderStreamWindows } from "./captures/orders-stream.ts";
import { paymentOrderPages } from "./captures/payment-orders.ts";
import { productBaseReads } from "./captures/product-base.ts";
import { questionByIdCapture, questionPageCaptures } from "./captures/questions.ts";
import { sellerAddressCaptures } from "./captures/seller-addresses.ts";
import { webhookCaptures } from "./captures/seller-webhooks.ts";

/** Every Trendyol `METHOD /path/template` the fake knows. Paths are relative to the `/integration` base. */
export const TRENDYOL_ROUTES = [
  // Catalog reference data
  "GET /product/brands",
  "GET /product/brands/by-name",
  "GET /product/product-categories",
  "GET /product/categories/{categoryId}/attributes",
  "GET /product/categories/{categoryId}/attributes/{attributeId}/values",
  "GET /product/lookup/cargo-providers",

  // Products
  "GET /product/sellers/{sellerId}/products/approved",
  "GET /product/sellers/{sellerId}/products/unapproved",
  "GET /product/sellers/{sellerId}/products/approved/inventory-and-price",
  "GET /product/sellers/{sellerId}/product/{barcode}",
  "GET /product/sellers/{sellerId}/products/{contentId}/update-audits",
  "GET /product/sellers/{sellerId}/products/batch-requests/{batchRequestId}",
  "POST /product/sellers/{sellerId}/products/buybox-information",
  "POST /product/sellers/{sellerId}/v2/products",
  "DELETE /product/sellers/{sellerId}/products",
  "PUT /product/sellers/{sellerId}/products/archive-state",
  "PUT /product/sellers/{sellerId}/products/unlock",
  "POST /product/sellers/{sellerId}/products/unapproved-bulk-update",
  "POST /product/sellers/{sellerId}/products/content-bulk-update",
  "POST /product/sellers/{sellerId}/products/variant-bulk-update",
  "POST /product/sellers/{sellerId}/products/delivery-info-bulk-update",
  "POST /product/sellers/{sellerId}/brands",
  "POST /inventory/sellers/{sellerId}/products/price-and-inventory",

  // Orders
  "GET /order/sellers/{sellerId}/orders/stream",
  "PUT /order/sellers/{sellerId}/shipment-packages/{packageId}",
  "PUT /order/sellers/{sellerId}/shipment-packages/{packageId}/items/unsupplied",
  "PUT /order/sellers/{sellerId}/shipment-packages/{packageId}/box-info",
  "PUT /order/sellers/{sellerId}/shipment-packages/{packageId}/cargo-providers",
  "PUT /order/sellers/{sellerId}/shipment-packages/{packageId}/warehouse",
  "PUT /order/sellers/{sellerId}/shipment-packages/{packageId}/labor-costs",
  "POST /order/sellers/{sellerId}/shipment-packages/{packageId}/split",
  "POST /order/sellers/{sellerId}/shipment-packages/{packageId}/multi-split",
  "POST /order/sellers/{sellerId}/shipment-packages/{packageId}/split-packages",
  "POST /order/sellers/{sellerId}/shipment-packages/{packageId}/quantity-split",
  "PUT /order/sellers/{sellerId}/shipment-packages/{packageId}/delivered-by-service",
  "PUT /order/sellers/{sellerId}/shipment-packages/{packageId}/alternative-delivery",
  "PUT /order/sellers/{sellerId}/shipment-packages/{packageId}/manual-deliver",
  "PUT /order/sellers/{sellerId}/shipment-packages/{packageId}/manual-return",
  "PUT /order/sellers/{sellerId}/manual-deliver/{cargoTrackingNumber}",
  "PUT /order/sellers/{sellerId}/manual-return/{cargoTrackingNumber}",
  "POST /sellers/{sellerId}/common-label/{cargoTrackingNumber}",
  "GET /sellers/{sellerId}/common-label/{cargoTrackingNumber}",

  // Invoices
  "POST /sellers/{sellerId}/seller-invoice-links",
  "POST /sellers/{sellerId}/seller-invoice-links/delete",
  "POST /sellers/{sellerId}/seller-invoice-file",

  // Claims
  "GET /order/sellers/{sellerId}/claims",
  "GET /order/sellers/{sellerId}/claims/items/{claimItemId}/audit",
  "GET /order/claim-issue-reasons",
  "GET /tex/compensation/sellers/{sellerId}/tickets",
  "POST /order/sellers/{sellerId}/claims/create",
  "PUT /order/sellers/{sellerId}/claims/{claimId}/items/approve",
  "POST /order/sellers/{sellerId}/claims/{claimId}/issue",

  // Questions
  "GET /qna/sellers/{sellerId}/questions/filter",
  "GET /qna/sellers/{sellerId}/questions/{id}",
  "POST /qna/sellers/{sellerId}/questions/{id}/answers",

  // Finance
  "GET /finance/che/sellers/{sellerId}/settlements",
  "GET /finance/che/sellers/{sellerId}/otherfinancials",
  "GET /finance/che/sellers/{sellerId}/payment-order",
  "GET /finance/che/sellers/{sellerId}/cargo-invoice/{invoiceId}/items",

  // Seller
  "GET /sellers/{sellerId}/addresses",

  // Location
  "GET /member/countries",
  "GET /member/countries/domestic/TR/cities",
  "GET /member/countries/domestic/TR/cities/{cityCode}/districts",
  "GET /member/countries/domestic/TR/cities/{cityCode}/districts/{districtCode}/neighborhoods",
  "GET /member/countries/{countryCode}/cities",
  "GET /member/countries/{countryCode}/cities/{cityId}/districts",
  "GET /member/countries/domestic/AZ/cities",
  "GET /member/countries/domestic/AZ/cities/{cityCode}/districts",

  // Webhooks
  "GET /webhook/sellers/{sellerId}/webhooks",
  "POST /webhook/sellers/{sellerId}/webhooks",
  "PUT /webhook/sellers/{sellerId}/webhooks/{id}",
  "DELETE /webhook/sellers/{sellerId}/webhooks/{id}",
  "PUT /webhook/sellers/{sellerId}/webhooks/{id}/activate",
  "PUT /webhook/sellers/{sellerId}/webhooks/{id}/deactivate",

  // Stage test orders (stage host only on the real side)
  "POST /test/order/orders/core",
  "PUT /test/order/sellers/{sellerId}/shipment-packages/{packageId}/status",
  "PUT /test/order/sellers/{sellerId}/claims/waiting-in-action",
] as const;

type Scalar = string | number;

/**
 * One captured read the fake serves by default. `params` are path parameters and `query` the query
 * parameters it was captured with; both must match the request. `headers` (lower-cased names) are the
 * request headers that selected this answer, such as `storefrontcode`: a header any capture of the route
 * names must have the same value in the request, or be absent from both. A `page` in `query` is the page
 * number of `pages[0]`. `polls` captures answer successive requests with successive pages (and then the
 * last page again) instead of paging by `page` or `nextCursor`.
 */
export interface CaptureSource {
  params?: Record<string, Scalar>;
  query?: Record<string, Scalar>;
  headers?: Record<string, string>;
  pages: readonly unknown[];
  polls?: boolean;
}

const byQuery = (
  captures: readonly {
    params: Record<string, Scalar>;
    headers?: Record<string, string>;
    pages: readonly unknown[];
  }[],
): CaptureSource[] =>
  captures.map(({ params, headers, pages }) => ({
    query: params,
    ...(headers && { headers }),
    pages,
  }));

const byParent = (
  name: string,
  captures: readonly { parentId: Scalar; pages: readonly unknown[] }[],
): CaptureSource[] =>
  captures.map(({ parentId, pages }) => ({ params: { [name]: parentId }, pages }));

const all = <T>(record: Record<string, readonly T[]>): T[] => Object.values(record).flat();

const financeByPaymentOrder = (endpoint: "settlements" | "otherfinancials"): CaptureSource[] =>
  financeByPaymentOrderPages
    .filter(({ variant }) => (variant === "Sale") === (endpoint === "settlements"))
    .map(({ parentId, variant, pages }) => ({
      query:
        variant === "PlatformServiceFee"
          ? {
              transactionType: "DeductionInvoices",
              transactionSubType: "PlatformServiceFee",
              paymentOrderId: parentId,
            }
          : { transactionType: variant, paymentOrderId: parentId },
      pages,
    }));

const financeByType = (endpoint: "settlements" | "otherfinancials"): CaptureSource[] =>
  Object.entries(financeWindows)
    .filter(([type]) => (type === "Sale" || type === "Return") === (endpoint === "settlements"))
    .flatMap(([, windows]) => byQuery(windows));

/** The captures each read route serves by default, keyed by route. */
export const CAPTURE_SOURCES: Partial<Record<(typeof TRENDYOL_ROUTES)[number], CaptureSource[]>> = {
  "GET /product/brands": byQuery(all(brandPages)),
  "GET /product/brands/by-name": byQuery(all(brandsByNameReads)),
  "GET /product/product-categories": byQuery(all(categoryTreeReads)),
  "GET /product/categories/{categoryId}/attributes": byParent("categoryId", categoryAttributeReads),
  "GET /product/categories/{categoryId}/attributes/{attributeId}/values":
    categoryAttributeValueReads.map(({ categoryId, attributeId, pages }) => ({
      params: { categoryId, attributeId },
      pages,
    })),
  "GET /product/lookup/cargo-providers": byQuery(all(cargoProviderReads)),
  "GET /product/sellers/{sellerId}/product/{barcode}": byParent("barcode", productBaseReads),
  "GET /product/sellers/{sellerId}/products/batch-requests/{batchRequestId}": byParent(
    "batchRequestId",
    batchResultCaptures,
  ).map((source) => ({ ...source, polls: true })),
  "GET /order/sellers/{sellerId}/orders/stream": byQuery(orderStreamWindows),
  "GET /sellers/{sellerId}/common-label/{cargoTrackingNumber}": byParent(
    "cargoTrackingNumber",
    commonLabelCaptures,
  ),
  "GET /order/sellers/{sellerId}/claims": byQuery(claimWindows),
  "GET /order/sellers/{sellerId}/claims/items/{claimItemId}/audit": byParent(
    "claimItemId",
    claimItemAuditCaptures,
  ),
  "GET /order/claim-issue-reasons": byQuery(claimIssueReasonCaptures),
  "GET /tex/compensation/sellers/{sellerId}/tickets": byQuery(compensationTicketWindows),
  "GET /qna/sellers/{sellerId}/questions/filter": byQuery(questionPageCaptures),
  "GET /qna/sellers/{sellerId}/questions/{id}": [
    { params: { id: questionByIdCapture.params.id }, pages: questionByIdCapture.pages },
  ],
  "GET /finance/che/sellers/{sellerId}/settlements": [
    ...financeByType("settlements"),
    ...financeByPaymentOrder("settlements"),
  ],
  "GET /finance/che/sellers/{sellerId}/otherfinancials": [
    ...financeByType("otherfinancials"),
    ...financeByPaymentOrder("otherfinancials"),
  ],
  "GET /finance/che/sellers/{sellerId}/payment-order": byQuery(paymentOrderPages),
  "GET /finance/che/sellers/{sellerId}/cargo-invoice/{invoiceId}/items": byParent(
    "invoiceId",
    cargoInvoiceItemPages,
  ),
  "GET /sellers/{sellerId}/addresses": byQuery(sellerAddressCaptures),
  "GET /member/countries": byQuery(countryCaptures),
  "GET /member/countries/domestic/TR/cities": byQuery(turkeyCityCaptures),
  "GET /member/countries/domestic/TR/cities/{cityCode}/districts": byParent(
    "cityCode",
    turkeyDistrictCaptures,
  ),
  "GET /member/countries/domestic/TR/cities/{cityCode}/districts/{districtCode}/neighborhoods":
    byParent("districtCode", turkeyNeighborhoodCaptures),
  "GET /member/countries/{countryCode}/cities": Object.entries(countryCityCaptures).flatMap(
    ([countryCode, captures]) =>
      captures.map(({ params, pages }) => ({ params: { countryCode }, query: params, pages })),
  ),
  "GET /member/countries/{countryCode}/cities/{cityId}/districts": byParent(
    "cityId",
    countryDistrictCaptures,
  ),
  "GET /member/countries/domestic/AZ/cities": byQuery(azerbaijanCityCaptures),
  "GET /member/countries/domestic/AZ/cities/{cityCode}/districts": byParent(
    "cityCode",
    azerbaijanDistrictCaptures,
  ),
  "GET /webhook/sellers/{sellerId}/webhooks": byQuery(webhookCaptures),
};
