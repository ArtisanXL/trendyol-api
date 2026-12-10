import * as z from "zod/mini";
import type { TrendyolClient } from "./client.ts";
import { callEndpoint, defineEndpoint, json } from "./endpoint.ts";
import { type HeaderLimit, storefrontHeaders } from "./input.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";
import { TrendyolSellerAddresses, type TrendyolWebhook } from "./seller-schemas.ts";

const ADDRESSES_STOREFRONT: HeaderLimit = {
  pattern: /^[A-Z]{2}$/,
  expectation: "two uppercase letters, like TR",
};

/**
 * Every endpoint this module declares, keyed by operation name (docs/endpoints.md). Internal: read by the
 * endpoint registry, and no entry point exports it.
 * @internal
 */
export const SELLER_ENDPOINTS = {
  getSuppliersAddresses: defineEndpoint({
    method: "GET",
    path: "sellers/{sellerId}/addresses",
    kind: "read",
    // Trendyol documents no service group for this read: the per-endpoint window is intentional.
    pacing: ENDPOINT_PACING,
    // An empty or `null` body (no addresses) reads as an empty result, not as a malformed response.
    response: json(
      z.pipe(
        z.transform((payload) => payload ?? undefined),
        z.prefault(TrendyolSellerAddresses, {}),
      ),
    ),
  }),
} as const;

export interface SellerAddressesOptions {
  /** Two-letter country code of the storefront, for example `TR` (the default) or `AZ`. */
  storefrontCode?: string;
}

/** Seller account reads. */
export class SellerApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  /** The seller's own shipment, invoice and return addresses, reduced to ids and type flags. */
  async getAddresses(options: SellerAddressesOptions = {}): Promise<TrendyolSellerAddresses> {
    const headers = storefrontHeaders(
      { storefrontCode: options.storefrontCode },
      ADDRESSES_STOREFRONT,
    );
    return callEndpoint(this.#client, SELLER_ENDPOINTS.getSuppliersAddresses, { headers });
  }

  /**
   * The webhooks registered earlier, without callback URL or credentials.
   * @deprecated Use `client.webhooks.list()`. Kept as an alias until 0.5.0, when it is removed.
   */
  getWebhooks(): Promise<TrendyolWebhook[]> {
    return this.#client.webhooks.list();
  }
}
