import type { TrendyolClient } from "./client.ts";
import {
  TrendyolMalformedResponseError,
  TrendyolRequestError,
  TrendyolTimeoutError,
} from "./errors.ts";
import {
  type IterateOptions,
  type PagedListing,
  type PageRequest,
  type PageResult,
  pagedListing,
} from "./pagination.ts";
import { buildPath } from "./path.ts";
import {
  type CreateProductItem,
  createProductsBody,
  TrendyolUpdateAuditPage,
  type UpdateContentItem,
  type UpdateDeliveryInfoItem,
  type UpdateUnapprovedProductItem,
  type UpdateVariantItem,
  updateContentBody,
  updateDeliveryInfoBody,
  updateUnapprovedBody,
  updateVariantBody,
} from "./product-create-schemas.ts";
import type { TrendyolBuyboxInfo } from "./product-write-schemas.ts";
import {
  TrendyolBatchAccepted,
  TrendyolBatchResult,
  TrendyolBuyboxResponse,
} from "./product-write-schemas.ts";
import {
  TrendyolContentPage,
  TrendyolInventoryPage,
  TrendyolProductBase,
  TrendyolUnapprovedContentPage,
} from "./schemas.ts";

/** Documented stock cap of one product (see `docs/endpoints.md`). */
export const PRICE_INVENTORY_MAX_QUANTITY = 20_000;
const DEFAULT_WAIT_INTERVAL_MS = 2000;
const DEFAULT_WAIT_TIMEOUT_MS = 120_000;

/** One stock/price change. Send only the fields you want to change. */
export interface PriceAndInventoryItem {
  barcode: string;
  /** Whole units, at most 20,000. */
  quantity?: number;
  salePrice?: number;
  /** Must be >= `salePrice` when both are sent. */
  listPrice?: number;
}

export interface UpdateAuditsOptions {
  page?: number;
  size?: number;
  /** `SUCCESS`, `FAIL` or `RUNNING`. */
  status?: string;
  /** Header `storefrontcode`; Trendyol defaults to `TR`. */
  storefrontCode?: string;
  /** `tr`, `en`, `ro`, `ar` or `el`; Trendyol defaults to `en`. */
  acceptLanguage?: string;
  signal?: AbortSignal;
}

export interface WaitForBatchOptions {
  /** Gap between two polls. Default 2000. */
  intervalMs?: number;
  /** Gives up with `TrendyolTimeoutError` after this long. Default 120000. */
  timeoutMs?: number;
  signal?: AbortSignal;
}

function signalOption(signal: AbortSignal | undefined): { signal?: AbortSignal } {
  return signal ? { signal } : {};
}

/**
 * `COMPLETED` is the documented signal. Stage answers without any top-level `status`, so a batch with no
 * status also counts as done once it lists `itemCount` items and none of them is still `IN_PROGRESS`.
 */
function isBatchDone(result: TrendyolBatchResult): boolean {
  const { itemCount, items } = result;
  // Stage reports COMPLETED while `items` is still empty for a while (seen on product creation), so a
  // COMPLETED batch that announces items is only done once they are all listed.
  if (result.status !== undefined) {
    return result.status === "COMPLETED" && (itemCount === undefined || items.length >= itemCount);
  }
  return (
    itemCount !== undefined &&
    itemCount > 0 &&
    items.length >= itemCount &&
    items.every((item) => item.status !== undefined && item.status !== "IN_PROGRESS")
  );
}

function assertBarcode(value: unknown): asserts value is string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TrendyolRequestError("`barcode` must be a non-empty string");
  }
}

function assertPrice(value: unknown, name: string): asserts value is number | undefined {
  if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value))) {
    throw new TrendyolRequestError(`\`${name}\` must be a finite number`);
  }
}

function priceAndInventoryBody(items: readonly PriceAndInventoryItem[]) {
  if (!Array.isArray(items)) throw new TrendyolRequestError("`items` must be an array");
  return {
    items: items.map((item) => {
      if (typeof item !== "object" || item === null) {
        throw new TrendyolRequestError("Each item must be an object");
      }
      const { barcode, quantity, salePrice, listPrice } = item;
      assertBarcode(barcode);
      if (
        quantity !== undefined &&
        (!Number.isInteger(quantity) || quantity > PRICE_INVENTORY_MAX_QUANTITY)
      ) {
        throw new TrendyolRequestError(
          `\`quantity\` must be a whole number up to ${PRICE_INVENTORY_MAX_QUANTITY}`,
        );
      }
      assertPrice(salePrice, "salePrice");
      assertPrice(listPrice, "listPrice");
      if (salePrice !== undefined && listPrice !== undefined && listPrice < salePrice) {
        throw new TrendyolRequestError("`listPrice` must be >= `salePrice`");
      }
      return { barcode, quantity, salePrice, listPrice };
    }),
  };
}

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

  /**
   * Changes stock and/or prices for many barcodes in one asynchronous batch (Trendyol rejects more than 1000 items with a 400). Resolves with the batch id;
   * read the outcome with {@link getBatchRequestResult} or {@link waitForBatch}. Trendyol rejects an identical
   * request repeated within 15 minutes and caps price changes at 30 per minute per barcode (reported as item
   * failures in the batch result). Not retried on 5xx or network errors: check `outcomeUnknown` and reconcile.
   * @experimental Not verified against stage yet (ADR-0008).
   */
  async updatePriceAndInventory(
    items: readonly PriceAndInventoryItem[],
    options: { signal?: AbortSignal } = {},
  ): Promise<TrendyolBatchAccepted> {
    const body = priceAndInventoryBody(items);
    const payload = await this.#client.post(
      buildPath("inventory/sellers/{sellerId}/products/price-and-inventory", {
        sellerId: this.#client.sellerId,
      }),
      {
        body,
        ...signalOption(options.signal),
        pacing: { group: "inventory-price-write" },
      },
    );
    const parsed = TrendyolBatchAccepted.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  async #postProductBatch(
    template: string,
    body: unknown,
    signal: AbortSignal | undefined,
  ): Promise<TrendyolBatchAccepted> {
    const payload = await this.#client.post(
      buildPath(template, { sellerId: this.#client.sellerId }),
      { body, ...signalOption(signal), pacing: { group: "product-write" } },
    );
    const parsed = TrendyolBatchAccepted.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /**
   * Creates products (V2) in one asynchronous batch of at most 1000 items. Checked locally: barcode <= 40,
   * title <= 100, at most 8 images, plus the documented length caps of the other text fields. Use `extra` per
   * item for fields the typed core does not model. Resolves with the batch id; read the outcome with
   * {@link waitForBatch}. Not retried on 5xx or network errors: check `outcomeUnknown` and reconcile.
   * @experimental Written from the docs (ADR-0008); see the README for what stage verified.
   */
  async createProducts(
    items: readonly CreateProductItem[],
    options: { signal?: AbortSignal } = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "product/sellers/{sellerId}/v2/products",
      createProductsBody(items),
      options.signal,
    );
  }

  /**
   * Updates products that are not approved yet. `null` on a field deletes the stored value, an omitted field
   * is left alone. Same limits and batch semantics as {@link createProducts}.
   * @experimental Written from the docs (ADR-0008).
   */
  async updateUnapprovedProducts(
    items: readonly UpdateUnapprovedProductItem[],
    options: { signal?: AbortSignal } = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "product/sellers/{sellerId}/products/unapproved-bulk-update",
      updateUnapprovedBody(items),
      options.signal,
    );
  }

  /**
   * Updates title, description, images and attributes of approved content, addressed by `contentId`
   * (at most 1000 items, title <= 100, at most 8 images). Send every attribute when any changes.
   * @experimental Written from the docs (ADR-0008).
   */
  async updateContentBulk(
    items: readonly UpdateContentItem[],
    options: { signal?: AbortSignal } = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "product/sellers/{sellerId}/products/content-bulk-update",
      updateContentBody(items),
      options.signal,
    );
  }

  /**
   * Updates variant-level fields (stock code, VAT rate, addresses, weight, lot number) by barcode.
   * @experimental Written from the docs (ADR-0008).
   */
  async updateVariantBulk(
    items: readonly UpdateVariantItem[],
    options: { signal?: AbortSignal } = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "product/sellers/{sellerId}/products/variant-bulk-update",
      updateVariantBody(items),
      options.signal,
    );
  }

  /**
   * Updates delivery duration and fast-delivery type by barcode. The item key is `deliveryOptions` (plural).
   * @experimental Written from the docs (ADR-0008).
   */
  async updateDeliveryInfoBulk(
    items: readonly UpdateDeliveryInfoItem[],
    options: { signal?: AbortSignal } = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "product/sellers/{sellerId}/products/delivery-info-bulk-update",
      updateDeliveryInfoBody(items),
      options.signal,
    );
  }

  /**
   * Reads the outcome of the content updates (title, description, media, attributes) sent for one content.
   * @experimental Written from the docs (ADR-0008).
   */
  async getUpdateAudits(
    contentId: number,
    options: UpdateAuditsOptions = {},
  ): Promise<TrendyolUpdateAuditPage> {
    const { page, size, status, storefrontCode, acceptLanguage, signal } = options;
    if (typeof contentId !== "number" || !Number.isSafeInteger(contentId) || contentId < 1) {
      throw new TrendyolRequestError("`contentId` must be a positive whole number");
    }
    for (const [name, value] of [
      ["page", page],
      ["size", size],
    ] as const) {
      if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
        throw new TrendyolRequestError(`\`${name}\` must be a non-negative whole number`);
      }
    }
    const headers: Record<string, string> = {};
    if (storefrontCode !== undefined) headers.storefrontcode = storefrontCode;
    if (acceptLanguage !== undefined) headers["Accept-Language"] = acceptLanguage;
    const payload = await this.#client.get(
      buildPath(
        "product/sellers/{sellerId}/products/{contentId}/update-audits",
        { sellerId: this.#client.sellerId, contentId },
        ["contentId"],
      ),
      {
        query: { page, size, status },
        headers,
        ...signalOption(signal),
        pacing: { group: "product-read" },
      },
    );
    const parsed = TrendyolUpdateAuditPage.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /**
   * Reads the outcome of one batch. A batch with failed items is a successful call; look at `items`.
   * Trendyol keeps results for 4 hours.
   * @experimental Not verified against stage yet (ADR-0008).
   */
  async getBatchRequestResult(
    batchRequestId: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<TrendyolBatchResult> {
    const payload = await this.#client.get(
      buildPath("product/sellers/{sellerId}/products/batch-requests/{batchRequestId}", {
        sellerId: this.#client.sellerId,
        batchRequestId,
      }),
      { ...signalOption(options.signal), pacing: { group: "product-read" } },
    );
    const parsed = TrendyolBatchResult.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /**
   * Polls {@link getBatchRequestResult} until the batch status is `COMPLETED` (or, when the response has no status, every item has a final status). Never throws on failed items.
   * Throws `TrendyolTimeoutError` when `timeoutMs` passes first; the batch may still finish later.
   * @experimental Not verified against stage yet (ADR-0008).
   */
  async waitForBatch(
    batchRequestId: string,
    options: WaitForBatchOptions = {},
  ): Promise<TrendyolBatchResult> {
    const intervalMs = options.intervalMs ?? DEFAULT_WAIT_INTERVAL_MS;
    const timeoutMs = options.timeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS;
    if (!Number.isFinite(intervalMs) || intervalMs < 1) {
      throw new TrendyolRequestError("`intervalMs` must be a number >= 1");
    }
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1) {
      throw new TrendyolRequestError("`timeoutMs` must be a number >= 1");
    }
    const deadline = this.#client.now() + timeoutMs;
    for (;;) {
      const result = await this.getBatchRequestResult(batchRequestId, signalOption(options.signal));
      if (isBatchDone(result)) return result;
      if (this.#client.now() + intervalMs > deadline) throw new TrendyolTimeoutError(timeoutMs);
      await this.#client.wait(intervalMs, options.signal);
    }
  }

  /**
   * Buybox position and price for up to 10 unique barcodes (Trendyol answers 400 beyond that). A POST that only reads.
   * @experimental Not verified against stage yet (ADR-0008).
   */
  async getBuyboxInformation(
    barcodes: readonly string[],
    options: { signal?: AbortSignal } = {},
  ): Promise<TrendyolBuyboxInfo[]> {
    if (!Array.isArray(barcodes)) throw new TrendyolRequestError("`barcodes` must be an array");
    for (const barcode of barcodes) assertBarcode(barcode);
    const payload = await this.#client.post(
      buildPath("product/sellers/{sellerId}/products/buybox-information", {
        sellerId: this.#client.sellerId,
      }),
      {
        body: { barcodes },
        ...signalOption(options.signal),
        pacing: { group: "product-write" },
      },
    );
    const parsed = TrendyolBuyboxResponse.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data.buyboxInfo;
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
