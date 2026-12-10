// The endpoint registry: every endpoint declaration, stage included, keyed by operation name. Test-only (ADR-0010):
// the drift tests read it, no source module imports it and no entry point reaches it, so it never ships.

import { CATALOG_ENDPOINTS } from "./catalog.ts";
import { CLAIM_ENDPOINTS } from "./claims.ts";
import type { Endpoint } from "./endpoint.ts";
import { FINANCE_ENDPOINTS } from "./finance.ts";
import { INVOICE_ENDPOINTS } from "./invoices.ts";
import { LOCATION_ENDPOINTS } from "./location.ts";
import { ORDER_ENDPOINTS } from "./orders.ts";
import { PRODUCT_ENDPOINTS } from "./products.ts";
import { QUESTION_ENDPOINTS } from "./questions.ts";
import { SELLER_ENDPOINTS } from "./seller.ts";
import { STAGE_ENDPOINTS } from "./stage-endpoints.ts";
import { WEBHOOK_ENDPOINTS } from "./webhooks.ts";

/**
 * Any declaration, whatever its path template and result. `numeric` is left out: its type is the caller
 * params of one template, so no declaration with a numeric param would fit `Endpoint<string, unknown>`.
 */
export type AnyEndpoint = Omit<Endpoint<string, unknown>, "numeric">;

/**
 * Every module's keyed declarations. The convention for the `*_ENDPOINTS` objects, stated here once:
 * each declaring module exports one, holding every endpoint it declares, keyed by operation name (the
 * Operation cell of docs/endpoints.md). It is internal: only this registry and the `*Api` class that
 * sends its endpoints read it, and no entry point exports it. Each carries `@internal`, so `stripInternal` keeps it out
 * of the built `.d.ts`, and its JSDoc is a one-line pointer here plus any note of its own.
 */
export const MODULE_ENDPOINTS: Readonly<Record<string, Readonly<Record<string, AnyEndpoint>>>> =
  Object.freeze({
    catalog: CATALOG_ENDPOINTS,
    claims: CLAIM_ENDPOINTS,
    finance: FINANCE_ENDPOINTS,
    invoices: INVOICE_ENDPOINTS,
    location: LOCATION_ENDPOINTS,
    orders: ORDER_ENDPOINTS,
    products: PRODUCT_ENDPOINTS,
    questions: QUESTION_ENDPOINTS,
    seller: SELLER_ENDPOINTS,
    stage: STAGE_ENDPOINTS,
    webhooks: WEBHOOK_ENDPOINTS,
  });

/**
 * Operations that share another operation's declaration. `processAlternativeDeliveryDigital` is Trendyol's
 * own operation, but the library sends it as `processAlternativeDelivery` with `digitalCode` (its reference
 * path answers 401 on stage, docs/endpoints.md).
 */
const SHARED: Readonly<Record<string, AnyEndpoint>> = {
  processAlternativeDeliveryDigital: ORDER_ENDPOINTS.processAlternativeDelivery,
};

/** Merges keyed declarations into one record; a key that appears twice throws. */
export function mergeEndpoints(
  ...sources: readonly Readonly<Record<string, AnyEndpoint>>[]
): Readonly<Record<string, AnyEndpoint>> {
  const merged: Record<string, AnyEndpoint> = {};
  for (const source of sources) {
    for (const [key, endpoint] of Object.entries(source)) {
      if (Object.hasOwn(merged, key)) throw new Error(`operation ${key} is declared twice`);
      merged[key] = endpoint;
    }
  }
  return Object.freeze(merged);
}

/** Every declaration, keyed by operation name: the docs row's Operation cell (docs/endpoints.md). */
export const ENDPOINTS: Readonly<Record<string, AnyEndpoint>> = mergeEndpoints(
  ...Object.values(MODULE_ENDPOINTS),
  SHARED,
);

/** Why an operation is experimental (ADR-0008), and the issue that tracks it, if any. */
export interface Experimental {
  readonly reason: string;
  readonly issue?: number;
}

/** Where a library method lives: a `TrendyolClient` property, or `StageApi` for the stage entry. */
export type LibraryApi =
  | "products"
  | "orders"
  | "invoices"
  | "claims"
  | "questions"
  | "finance"
  | "seller"
  | "location"
  | "catalog"
  | "webhooks"
  | "StageApi";

/** A library method: `{ api: "orders", method: "getCommonLabel" }` is `client.orders.getCommonLabel`. */
export interface LibraryMethod {
  readonly api: LibraryApi;
  readonly method: string;
}

/** An operation's library method and verification state. No `experimental` means the operation is verified. */
export interface OperationState {
  readonly library: LibraryMethod;
  readonly experimental?: Experimental;
}

/** One registry entry: an operation's declaration, library method and verification state. */
export interface OperationEntry extends OperationState {
  readonly endpoint: AnyEndpoint;
}

/** Joins declarations and states by operation; an operation missing on either side throws. */
export function operationsOf(
  endpoints: Readonly<Record<string, AnyEndpoint>>,
  states: Readonly<Record<string, OperationState>>,
): Readonly<Record<string, OperationEntry>> {
  const stateless = Object.keys(endpoints).filter((op) => !Object.hasOwn(states, op));
  if (stateless.length > 0) throw new Error(`no state for ${stateless.join(", ")}`);
  const undeclared = Object.keys(states).filter((op) => !Object.hasOwn(endpoints, op));
  if (undeclared.length > 0) throw new Error(`no declaration for ${undeclared.join(", ")}`);
  const entries: Record<string, OperationEntry> = {};
  for (const [op, endpoint] of Object.entries(endpoints)) {
    entries[op] = { endpoint, ...(states[op] as OperationState) };
  }
  return Object.freeze(entries);
}

const RUN_2026_12_03 = "Run against stage on 2026-12-03; no success path recorded yet.";

/**
 * Library method and verification state of every operation (ADR-0008). docs/endpoints.md ("Verification
 * state") holds one row per entry (test/endpoint-registry.docs.test.ts), and the JSDoc `@experimental` tags
 * follow it (test/endpoint-registry.jsdoc.test.ts).
 */
const STATES: Readonly<Record<string, OperationState>> = {
  // Product writes and their reads
  createProducts: { library: { api: "products", method: "createProducts" } },
  updateUnapprovedProducts: {
    library: { api: "products", method: "updateUnapprovedProducts" },
    experimental: { reason: RUN_2026_12_03 },
  },
  updateContentBulk: {
    library: { api: "products", method: "updateContentBulk" },
    experimental: {
      reason: "The audit says FAIL (Product Not Found); no effect seen on an on-sale product.",
      issue: 37,
    },
  },
  updateVariantBulk: { library: { api: "products", method: "updateVariantBulk" } },
  updateDeliveryInfoBulk: {
    library: { api: "products", method: "updateDeliveryInfoBulk" },
    experimental: { reason: RUN_2026_12_03 },
  },
  deleteProducts: { library: { api: "products", method: "deleteProducts" } },
  updatePriceAndInventory: {
    library: { api: "products", method: "updatePriceAndInventory" },
    experimental: { reason: RUN_2026_12_03 },
  },
  getBatchRequestResult: {
    library: { api: "products", method: "getBatchRequestResult" },
    experimental: { reason: RUN_2026_12_03 },
  },
  getUpdateAudits: {
    library: { api: "products", method: "getUpdateAudits" },
    experimental: {
      reason: "200 only with a status filter; the call without one answers 500.",
      issue: 37,
    },
  },
  archiveProducts: { library: { api: "products", method: "archiveProducts" } },
  unlockProducts: {
    library: { api: "products", method: "unlockProducts" },
    experimental: {
      reason: "The unlock batch of a real locked product stays IN_PROGRESS.",
      issue: 37,
    },
  },
  createBrand: { library: { api: "products", method: "createBrand" } },
  getBuyboxInformation: {
    library: { api: "products", method: "getBuyboxInformation" },
    experimental: { reason: RUN_2026_12_03 },
  },
  getProductBase: { library: { api: "products", method: "getBase" } },
  filterApprovedProducts: { library: { api: "products", method: "getApproved" } },
  filterUnapprovedProducts: { library: { api: "products", method: "getUnapproved" } },
  filterApprovedProductsInventoryAndPrice: {
    library: { api: "products", method: "getApprovedInventoryAndPrice" },
  },

  // Orders
  getShipmentPackagesStream: { library: { api: "orders", method: "getPackagesStream" } },
  updatePackageStatus: {
    library: { api: "orders", method: "updatePackageStatus" },
    experimental: { reason: RUN_2026_12_03 },
  },
  deliveredByService: {
    library: { api: "orders", method: "deliveredByService" },
    experimental: { reason: RUN_2026_12_03 },
  },
  splitShipmentPackage: { library: { api: "orders", method: "splitPackageByLines" } },
  multiSplitShipmentPackage: { library: { api: "orders", method: "splitPackageByLines" } },
  splitShipmentPackageByQuantity: { library: { api: "orders", method: "splitPackageByQuantity" } },
  splitMultiPackagesByQuantity: { library: { api: "orders", method: "splitPackageByQuantity" } },
  processAlternativeDelivery: { library: { api: "orders", method: "processAlternativeDelivery" } },
  processAlternativeDeliveryDigital: {
    library: { api: "orders", method: "processAlternativeDelivery" },
    experimental: {
      reason:
        "The digitalCode parameter set was never accepted: stage cannot make a Digital Goods package.",
      issue: 38,
    },
  },
  manualDeliverByPackageId: { library: { api: "orders", method: "manualDeliverByPackageId" } },
  manualDeliverByTrackingNumber: {
    library: { api: "orders", method: "manualDeliverByTrackingNumber" },
  },
  manualReturnByPackageId: { library: { api: "orders", method: "manualReturnByPackageId" } },
  manualReturnByTrackingNumber: {
    library: { api: "orders", method: "manualReturnByTrackingNumber" },
  },
  cancelOrderPackageItem: {
    library: { api: "orders", method: "cancelOrderPackageItem" },
    experimental: { reason: RUN_2026_12_03 },
  },
  updateBoxInfo: {
    library: { api: "orders", method: "updateBoxInfo" },
    experimental: { reason: RUN_2026_12_03 },
  },
  changeCargoProvider: { library: { api: "orders", method: "changeCargoProvider" } },
  updateWarehouse: {
    library: { api: "orders", method: "updateWarehouse" },
    experimental: { reason: RUN_2026_12_03 },
  },
  updateLaborCosts: {
    library: { api: "orders", method: "updateLaborCosts" },
    experimental: {
      reason: "Stage only refuses it: the test-order gateway cannot make an eligible category.",
      issue: 38,
    },
  },
  createCommonLabel: { library: { api: "orders", method: "createCommonLabel" } },
  getCommonLabel: { library: { api: "orders", method: "getCommonLabel" } },

  // Invoices
  sendInvoiceLink: { library: { api: "invoices", method: "sendInvoiceLink" } },
  deleteInvoiceLink: {
    library: { api: "invoices", method: "deleteInvoiceLink" },
    experimental: { reason: RUN_2026_12_03 },
  },
  uploadInvoiceFile: {
    library: { api: "invoices", method: "uploadInvoiceFile" },
    experimental: { reason: RUN_2026_12_03 },
  },

  // Claims
  getClaims: { library: { api: "claims", method: "getClaims" } },
  getClaimItemAudits: { library: { api: "claims", method: "getClaimItemAudits" } },
  getClaimIssueReasons: { library: { api: "claims", method: "getClaimIssueReasons" } },
  getCompensationTickets: { library: { api: "claims", method: "getCompensationTickets" } },
  createClaim: { library: { api: "claims", method: "createClaim" } },
  approveClaimLineItems: { library: { api: "claims", method: "approveClaimLineItems" } },
  createClaimIssue: {
    library: { api: "claims", method: "createClaimIssue" },
    experimental: {
      reason: "200 for many reasons, but reason 1651 was never accepted.",
      issue: 39,
    },
  },

  // Questions
  getQuestionFilter: { library: { api: "questions", method: "getQuestions" } },
  getQuestion: { library: { api: "questions", method: "getQuestionById" } },
  answerQuestion: {
    library: { api: "questions", method: "answerQuestion" },
    experimental: { reason: RUN_2026_12_03 },
  },

  // Finance
  getSettlements: { library: { api: "finance", method: "getSettlements" } },
  getOtherFinancials: { library: { api: "finance", method: "getOtherFinancials" } },
  getPaymentOrders: { library: { api: "finance", method: "getPaymentOrders" } },
  getCargoInvoiceItems: { library: { api: "finance", method: "getCargoInvoiceItems" } },

  // Seller, location and catalog
  getSuppliersAddresses: { library: { api: "seller", method: "getAddresses" } },
  getCountries: { library: { api: "location", method: "getCountries" } },
  getTurkeyCities: { library: { api: "location", method: "getTurkeyCities" } },
  getTurkeyDistricts: { library: { api: "location", method: "getTurkeyDistricts" } },
  getTurkeyNeighborhoods: { library: { api: "location", method: "getTurkeyNeighborhoods" } },
  getCitiesByCountry: { library: { api: "location", method: "getCitiesByCountry" } },
  getDistrictsByCity: { library: { api: "location", method: "getDistrictsByCity" } },
  getAzerbaijanCities: { library: { api: "location", method: "getAzerbaijanCities" } },
  getAzerbaijanDistricts: { library: { api: "location", method: "getAzerbaijanDistricts" } },
  getBrands: { library: { api: "catalog", method: "getBrands" } },
  getBrandsByName: { library: { api: "catalog", method: "getBrandsByName" } },
  getCategoryTree: { library: { api: "catalog", method: "getCategoryTree" } },
  getCategoryAttributes: { library: { api: "catalog", method: "getCategoryAttributes" } },
  getCategoryAttributeValues: { library: { api: "catalog", method: "getCategoryAttributeValues" } },
  getCargoProviders: { library: { api: "catalog", method: "getCargoProviders" } },

  // Webhooks
  getWebhooks: { library: { api: "webhooks", method: "list" } },
  createWebhook: { library: { api: "webhooks", method: "create" } },
  updateWebhook: { library: { api: "webhooks", method: "update" } },
  deleteWebhook: {
    library: { api: "webhooks", method: "delete" },
    experimental: {
      reason: "Stage answered 200, but the deleted webhook was never seen missing from list().",
    },
  },
  activateWebhook: {
    library: { api: "webhooks", method: "activate" },
    experimental: { reason: "Stage answered 200, but no status change to ACTIVE was recorded." },
  },
  deactivateWebhook: {
    library: { api: "webhooks", method: "deactivate" },
    experimental: { reason: "Stage answered 200, but no status change to PASSIVE was recorded." },
  },

  // Stage
  createTestOrder: { library: { api: "StageApi", method: "createTestOrder" } },
  updateTestOrderStatus: { library: { api: "StageApi", method: "updateTestOrderStatus" } },
  updateTestClaimToWaitingInAction: {
    library: { api: "StageApi", method: "moveTestClaimToWaitingInAction" },
  },
};

/** Every operation's entry, keyed like {@link ENDPOINTS}. */
export const OPERATIONS: Readonly<Record<string, OperationEntry>> = operationsOf(ENDPOINTS, STATES);
