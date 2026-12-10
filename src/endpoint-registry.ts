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

/** Every module's keyed declarations. */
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
    "stage-endpoints": STAGE_ENDPOINTS,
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

/**
 * An operation's library method and verification state. `library` is `<client property>.<method>`, or
 * `StageApi.<method>` for the stage entry. No `experimental` means the operation is verified.
 */
export interface OperationState {
  readonly library: string;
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
 * state") holds one row per entry, and the JSDoc `@experimental` tags follow it (test/endpoint-registry.test.ts).
 */
const STATES: Readonly<Record<string, OperationState>> = {
  // Product writes and their reads
  createProducts: { library: "products.createProducts" },
  updateUnapprovedProducts: {
    library: "products.updateUnapprovedProducts",
    experimental: { reason: RUN_2026_12_03 },
  },
  updateContentBulk: {
    library: "products.updateContentBulk",
    experimental: {
      reason: "The audit says FAIL (Product Not Found); no effect seen on an on-sale product.",
      issue: 37,
    },
  },
  updateVariantBulk: { library: "products.updateVariantBulk" },
  updateDeliveryInfoBulk: {
    library: "products.updateDeliveryInfoBulk",
    experimental: { reason: RUN_2026_12_03 },
  },
  deleteProducts: { library: "products.deleteProducts" },
  updatePriceAndInventory: {
    library: "products.updatePriceAndInventory",
    experimental: { reason: RUN_2026_12_03 },
  },
  getBatchRequestResult: {
    library: "products.getBatchRequestResult",
    experimental: { reason: RUN_2026_12_03 },
  },
  getUpdateAudits: {
    library: "products.getUpdateAudits",
    experimental: {
      reason: "200 only with a status filter; the call without one answers 500.",
      issue: 37,
    },
  },
  archiveProducts: { library: "products.archiveProducts" },
  unlockProducts: {
    library: "products.unlockProducts",
    experimental: {
      reason: "The unlock batch of a real locked product stays IN_PROGRESS.",
      issue: 37,
    },
  },
  createBrand: { library: "products.createBrand" },
  getBuyboxInformation: {
    library: "products.getBuyboxInformation",
    experimental: { reason: RUN_2026_12_03 },
  },
  getProductBase: { library: "products.getBase" },
  filterApprovedProducts: { library: "products.getApproved" },
  filterUnapprovedProducts: { library: "products.getUnapproved" },
  filterApprovedProductsInventoryAndPrice: { library: "products.getApprovedInventoryAndPrice" },

  // Orders
  getShipmentPackagesStream: { library: "orders.getPackagesStream" },
  updatePackageStatus: {
    library: "orders.updatePackageStatus",
    experimental: { reason: RUN_2026_12_03 },
  },
  deliveredByService: {
    library: "orders.deliveredByService",
    experimental: { reason: RUN_2026_12_03 },
  },
  splitShipmentPackage: { library: "orders.splitPackageByLines" },
  multiSplitShipmentPackage: { library: "orders.splitPackageByLines" },
  splitShipmentPackageByQuantity: { library: "orders.splitPackageByQuantity" },
  splitMultiPackagesByQuantity: { library: "orders.splitPackageByQuantity" },
  processAlternativeDelivery: { library: "orders.processAlternativeDelivery" },
  processAlternativeDeliveryDigital: {
    library: "orders.processAlternativeDelivery",
    experimental: {
      reason:
        "The digitalCode parameter set was never accepted: stage cannot make a Digital Goods package.",
      issue: 38,
    },
  },
  manualDeliverByPackageId: { library: "orders.manualDeliverByPackageId" },
  manualDeliverByTrackingNumber: { library: "orders.manualDeliverByTrackingNumber" },
  manualReturnByPackageId: { library: "orders.manualReturnByPackageId" },
  manualReturnByTrackingNumber: { library: "orders.manualReturnByTrackingNumber" },
  cancelOrderPackageItem: {
    library: "orders.cancelOrderPackageItem",
    experimental: { reason: RUN_2026_12_03 },
  },
  updateBoxInfo: { library: "orders.updateBoxInfo", experimental: { reason: RUN_2026_12_03 } },
  changeCargoProvider: { library: "orders.changeCargoProvider" },
  updateWarehouse: { library: "orders.updateWarehouse", experimental: { reason: RUN_2026_12_03 } },
  updateLaborCosts: {
    library: "orders.updateLaborCosts",
    experimental: {
      reason: "Stage only refuses it: the test-order gateway cannot make an eligible category.",
      issue: 38,
    },
  },
  createCommonLabel: { library: "orders.createCommonLabel" },
  getCommonLabel: { library: "orders.getCommonLabel" },

  // Invoices
  sendInvoiceLink: { library: "invoices.sendInvoiceLink" },
  deleteInvoiceLink: {
    library: "invoices.deleteInvoiceLink",
    experimental: { reason: RUN_2026_12_03 },
  },
  uploadInvoiceFile: {
    library: "invoices.uploadInvoiceFile",
    experimental: { reason: RUN_2026_12_03 },
  },

  // Claims
  getClaims: { library: "claims.getClaims" },
  getClaimItemAudits: { library: "claims.getClaimItemAudits" },
  getClaimIssueReasons: { library: "claims.getClaimIssueReasons" },
  getCompensationTickets: { library: "claims.getCompensationTickets" },
  createClaim: { library: "claims.createClaim" },
  approveClaimLineItems: { library: "claims.approveClaimLineItems" },
  createClaimIssue: {
    library: "claims.createClaimIssue",
    experimental: {
      reason: "200 for many reasons, but reason 1651 was never accepted.",
      issue: 39,
    },
  },

  // Questions
  getQuestionFilter: { library: "questions.getQuestions" },
  getQuestion: { library: "questions.getQuestionById" },
  answerQuestion: {
    library: "questions.answerQuestion",
    experimental: { reason: RUN_2026_12_03 },
  },

  // Finance
  getSettlements: { library: "finance.getSettlements" },
  getOtherFinancials: { library: "finance.getOtherFinancials" },
  getPaymentOrders: { library: "finance.getPaymentOrders" },
  getCargoInvoiceItems: { library: "finance.getCargoInvoiceItems" },

  // Seller, location and catalog
  getSuppliersAddresses: { library: "seller.getAddresses" },
  getCountries: { library: "location.getCountries" },
  getTurkeyCities: { library: "location.getTurkeyCities" },
  getTurkeyDistricts: { library: "location.getTurkeyDistricts" },
  getTurkeyNeighborhoods: { library: "location.getTurkeyNeighborhoods" },
  getCitiesByCountry: { library: "location.getCitiesByCountry" },
  getDistrictsByCity: { library: "location.getDistrictsByCity" },
  getAzerbaijanCities: { library: "location.getAzerbaijanCities" },
  getAzerbaijanDistricts: { library: "location.getAzerbaijanDistricts" },
  getBrands: { library: "catalog.getBrands" },
  getBrandsByName: { library: "catalog.getBrandsByName" },
  getCategoryTree: { library: "catalog.getCategoryTree" },
  getCategoryAttributes: { library: "catalog.getCategoryAttributes" },
  getCategoryAttributeValues: { library: "catalog.getCategoryAttributeValues" },
  getCargoProviders: { library: "catalog.getCargoProviders" },

  // Webhooks
  getWebhooks: { library: "webhooks.list" },
  createWebhook: { library: "webhooks.create" },
  updateWebhook: { library: "webhooks.update" },
  deleteWebhook: {
    library: "webhooks.delete",
    experimental: {
      reason: "Stage answered 200, but the deleted webhook was never seen missing from list().",
    },
  },
  activateWebhook: {
    library: "webhooks.activate",
    experimental: { reason: "Stage answered 200, but no status change to ACTIVE was recorded." },
  },
  deactivateWebhook: {
    library: "webhooks.deactivate",
    experimental: { reason: "Stage answered 200, but no status change to PASSIVE was recorded." },
  },

  // Stage
  createTestOrder: { library: "StageApi.createTestOrder" },
  updateTestOrderStatus: { library: "StageApi.updateTestOrderStatus" },
  updateTestClaimToWaitingInAction: { library: "StageApi.moveTestClaimToWaitingInAction" },
};

/** Every operation's entry, keyed like {@link ENDPOINTS}. */
export const OPERATIONS: Readonly<Record<string, OperationEntry>> = operationsOf(ENDPOINTS, STATES);
