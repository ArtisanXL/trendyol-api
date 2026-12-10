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
