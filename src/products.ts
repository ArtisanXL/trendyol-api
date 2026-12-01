import type { TrendyolClient } from "./client.ts";
import { TrendyolMalformedResponseError, TrendyolRequestError } from "./errors.ts";
import {
  type IterateOptions,
  type PagedListing,
  type PageRequest,
  type PageResult,
  pagedListing,
} from "./pagination.ts";
import {
  TrendyolContentPage,
  TrendyolInventoryPage,
  TrendyolProductBase,
  TrendyolUnapprovedContentPage,
} from "./schemas.ts";

/** Product reads through Trendyol's V2 filtering endpoints. */
export class ProductsApi {
  readonly #approved: PagedListing<typeof TrendyolContentPage>;
  readonly #unapproved: PagedListing<typeof TrendyolUnapprovedContentPage>;
  readonly #inventoryAndPrice: PagedListing<typeof TrendyolInventoryPage>;
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
    const loadFrom =
      (endpoint: string) =>
      ({ page, size, nextPageToken }: PageRequest) =>
        client.get(`product/sellers/${client.sellerId}/products/${endpoint}`, {
          query: { page, size, nextPageToken },
        });
    this.#approved = pagedListing(loadFrom("approved"), TrendyolContentPage);
    this.#unapproved = pagedListing(loadFrom("unapproved"), TrendyolUnapprovedContentPage);
    this.#inventoryAndPrice = pagedListing(
      loadFrom("approved/inventory-and-price"),
      TrendyolInventoryPage,
    );
  }

  /** Basic approval state of one product, looked up by barcode. */
  async getBase(barcode: string): Promise<TrendyolProductBase> {
    if (
      typeof barcode !== "string" ||
      barcode.trim() === "" ||
      barcode === "." ||
      barcode === ".."
    ) {
      throw new TrendyolRequestError("`barcode` must be a plain barcode");
    }
    const payload = await this.#client.get(
      `product/sellers/${this.#client.sellerId}/product/${encodeURIComponent(barcode)}`,
    );
    const parsed = TrendyolProductBase.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  getApproved(request: PageRequest): Promise<TrendyolContentPage> {
    return this.#approved.get(request);
  }

  getUnapproved(request: PageRequest): Promise<TrendyolUnapprovedContentPage> {
    return this.#unapproved.get(request);
  }

  getApprovedInventoryAndPrice(request: PageRequest): Promise<TrendyolInventoryPage> {
    return this.#inventoryAndPrice.get(request);
  }

  iterateApproved(options?: IterateOptions): AsyncGenerator<PageResult<TrendyolContentPage>> {
    return this.#approved.iterate(options);
  }

  iterateUnapproved(
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolUnapprovedContentPage>> {
    return this.#unapproved.iterate(options);
  }

  iterateApprovedInventoryAndPrice(
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolInventoryPage>> {
    return this.#inventoryAndPrice.iterate(options);
  }
}
