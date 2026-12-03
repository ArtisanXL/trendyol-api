import type { TrendyolClient } from "./client.ts";
import { TrendyolMalformedResponseError, TrendyolRequestError } from "./errors.ts";
import { TrendyolSellerAddresses, type TrendyolWebhook } from "./seller-schemas.ts";

const STOREFRONT_CODE_PATTERN = /^[A-Z]{2}$/;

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
    const { storefrontCode } = options;
    if (storefrontCode !== undefined && !STOREFRONT_CODE_PATTERN.test(storefrontCode)) {
      throw new TrendyolRequestError("`storefrontCode` must be two uppercase letters, like TR");
    }
    const payload = await this.#client.get(`sellers/${this.#client.sellerId}/addresses`, {
      ...(storefrontCode !== undefined && { headers: { storeFrontCode: storefrontCode } }),
    });
    const parsed = TrendyolSellerAddresses.safeParse(payload ?? {});
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /**
   * The webhooks registered earlier, without callback URL or credentials.
   * @deprecated Use `client.webhooks.list()`. Kept as an alias until 0.5.0, when it is removed.
   */
  getWebhooks(): Promise<TrendyolWebhook[]> {
    return this.#client.webhooks.list();
  }
}
