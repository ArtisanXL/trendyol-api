import { type CallOptions, callOptionsOf } from "./call-options.ts";
import type { TrendyolClient } from "./client.ts";
import { callEndpoint, defineEndpoint, json } from "./endpoint.ts";
import { storefrontHeaders } from "./input.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";
import {
  ADDRESSES_STOREFRONT,
  type TrendyolSellerAddresses,
  TrendyolSellerAddressesBody,
} from "./seller-schemas.ts";
import type { TrendyolWebhook } from "./webhook-schemas.ts";

/** @internal See `MODULE_ENDPOINTS` in endpoint-registry.ts. */
export const SELLER_ENDPOINTS = {
  getSuppliersAddresses: defineEndpoint({
    method: "GET",
    path: "sellers/{sellerId}/addresses",
    kind: "read",
    // Trendyol documents no service group for this read: the per-endpoint window is intentional.
    pacing: ENDPOINT_PACING,
    // An empty or `null` body (no addresses) reads as an empty result, not as a malformed response.
    response: json(TrendyolSellerAddressesBody),
  }),
} as const;

export interface SellerAddressesOptions extends CallOptions {
  /** Two-letter country code of the storefront, for example `TR` (the default) or `AZ`. */
  storefrontCode?: string;
}

/** Seller account reads. */
export class SellerApi {
  readonly #client: TrendyolClient;

  /** Built by `TrendyolClient`; use `client.seller`. @internal */
  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  /** The seller's own shipment, invoice and return addresses, reduced to ids and type flags. */
  async getAddresses(options: SellerAddressesOptions = {}): Promise<TrendyolSellerAddresses> {
    const headers = storefrontHeaders(
      { storefrontCode: options.storefrontCode },
      ADDRESSES_STOREFRONT,
    );
    return callEndpoint(
      this.#client,
      SELLER_ENDPOINTS.getSuppliersAddresses,
      { headers },
      callOptionsOf(options),
    );
  }

  /**
   * The webhooks registered earlier, without callback URL or credentials.
   * @deprecated Use `client.webhooks.list()`. Kept as an alias until 0.5.0, when it is removed.
   */
  getWebhooks(): Promise<TrendyolWebhook[]> {
    return this.#client.webhooks.list();
  }
}
