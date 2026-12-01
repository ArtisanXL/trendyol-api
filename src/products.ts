import type * as z from "zod/mini";
import type { TrendyolClient } from "./client.ts";
import { TrendyolMalformedResponseError } from "./errors.ts";
import {
  type IterateOptions,
  iteratePages,
  type PageRequest,
  type PageResult,
  validatePageRequest,
} from "./pagination.ts";
import {
  TrendyolContentPage,
  TrendyolInventoryPage,
  TrendyolUnapprovedContentPage,
} from "./schemas.ts";

/** Product reads through Trendyol's V2 filtering endpoints. */
export class ProductsApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  getApproved(request: PageRequest): Promise<TrendyolContentPage> {
    return this.#fetch("approved", TrendyolContentPage, request);
  }

  getUnapproved(request: PageRequest): Promise<TrendyolUnapprovedContentPage> {
    return this.#fetch("unapproved", TrendyolUnapprovedContentPage, request);
  }

  getApprovedInventoryAndPrice(request: PageRequest): Promise<TrendyolInventoryPage> {
    return this.#fetch("approved/inventory-and-price", TrendyolInventoryPage, request);
  }

  iterateApproved(options?: IterateOptions): AsyncGenerator<PageResult<TrendyolContentPage>> {
    return iteratePages((request) => this.getApproved(request), options);
  }

  iterateUnapproved(
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolUnapprovedContentPage>> {
    return iteratePages((request) => this.getUnapproved(request), options);
  }

  iterateApprovedInventoryAndPrice(
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolInventoryPage>> {
    return iteratePages((request) => this.getApprovedInventoryAndPrice(request), options);
  }

  async #fetch<S extends z.ZodMiniType>(
    endpoint: string,
    schema: S,
    request: PageRequest,
  ): Promise<z.output<S>> {
    validatePageRequest(request);
    const payload = await this.#client.get(
      `product/sellers/${this.#client.sellerId}/products/${endpoint}`,
      { query: { page: request.page, size: request.size, nextPageToken: request.nextPageToken } },
    );
    const parsed = schema.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }
}
