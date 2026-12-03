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

/** Documented hard limits of the write endpoints (see `docs/endpoints.md`). */
export const PRICE_INVENTORY_MAX_ITEMS = 1000;
export const PRICE_INVENTORY_MAX_QUANTITY = 20_000;
export const BUYBOX_MAX_BARCODES = 10;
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
  if (result.status !== undefined) return result.status === "COMPLETED";
  const { itemCount, items } = result;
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
  if (!Array.isArray(items) || items.length === 0 || items.length > PRICE_INVENTORY_MAX_ITEMS) {
    throw new TrendyolRequestError(`\`items\` must hold 1 to ${PRICE_INVENTORY_MAX_ITEMS} entries`);
  }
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
   * Changes stock and/or prices for up to 1000 barcodes in one asynchronous batch. Resolves with the batch id;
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
   * Buybox position and price for up to 10 barcodes. A POST that only reads.
   * @experimental Not verified against stage yet (ADR-0008).
   */
  async getBuyboxInformation(
    barcodes: readonly string[],
    options: { signal?: AbortSignal } = {},
  ): Promise<TrendyolBuyboxInfo[]> {
    if (
      !Array.isArray(barcodes) ||
      barcodes.length === 0 ||
      barcodes.length > BUYBOX_MAX_BARCODES
    ) {
      throw new TrendyolRequestError(`\`barcodes\` must hold 1 to ${BUYBOX_MAX_BARCODES} entries`);
    }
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
