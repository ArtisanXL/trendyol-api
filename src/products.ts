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
import {
  type ArchiveItem,
  archiveBody,
  type BarcodeItem,
  BRAND_IMAGES_MAX,
  barcodeItemsBody,
  DELETE_PRODUCTS_MAX_ITEMS,
  TrendyolCreatedBrand,
  UNLOCK_PRODUCTS_MAX_ITEMS,
} from "./product-housekeeping-schemas.ts";
import type { TrendyolBuyboxInfo } from "./product-write-schemas.ts";
import {
  TrendyolBatchAccepted,
  TrendyolBatchResult,
  TrendyolBuyboxResponse,
} from "./product-write-schemas.ts";
import type { PacingGroup } from "./rate-limit.ts";
import {
  TrendyolContentPage,
  TrendyolInventoryPage,
  TrendyolProductBase,
  TrendyolUnapprovedContentPage,
} from "./schemas.ts";
import { signalOption, type WriteOptions, writeRequestOptions } from "./write-input.ts";

/** Documented stock cap of one product (see `docs/endpoints.md`). */
export const PRICE_INVENTORY_MAX_QUANTITY = 20_000;
const DEFAULT_WAIT_INTERVAL_MS = 2000;
const DEFAULT_WAIT_TIMEOUT_MS = 120_000;
/** Unchanged polls of a COMPLETED batch with missing items after which `waitForBatch` stops waiting. */
const COMPLETED_STALE_POLLS = 5;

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

/** Options of every product write call. */
export type ProductWriteOptions = WriteOptions;

export interface CreateBrandInput {
  name: string;
  /** 1 to 3 logo files. */
  images: readonly (Blob | Uint8Array)[];
}

export interface CreateBrandOptions extends ProductWriteOptions {
  /** Header `storeFrontCode`; default `TR`. */
  storefrontCode?: string;
}

export interface WaitForBatchOptions {
  /** Gap between two polls. Default 2000. */
  intervalMs?: number;
  /** Gives up with `TrendyolTimeoutError` after this long. Default 120000. */
  timeoutMs?: number;
  signal?: AbortSignal;
}

const STOREFRONT_CODE_PATTERN = /^[A-Za-z]{2,8}$/;

const IMAGE_TYPES: readonly { magic: readonly number[]; type: string; ext: string }[] = [
  { magic: [0x89, 0x50, 0x4e, 0x47], type: "image/png", ext: "png" },
  { magic: [0xff, 0xd8, 0xff], type: "image/jpeg", ext: "jpg" },
  { magic: [0x47, 0x49, 0x46, 0x38], type: "image/gif", ext: "gif" },
];

/** Stage refuses a brand image without an image content type and a file extension; both come from the bytes. */
function imageKindOf(head: Uint8Array): { type: string; ext: string } | undefined {
  const kind = IMAGE_TYPES.find(({ magic }) => magic.every((byte, i) => head[i] === byte));
  if (kind) return kind;
  const isWebp =
    String.fromCharCode(...head.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...head.subarray(8, 12)) === "WEBP";
  return isWebp ? { type: "image/webp", ext: "webp" } : undefined;
}

/**
 * `COMPLETED` is the documented signal, but stage can answer it while `items` is still empty, so a COMPLETED
 * batch that announces `itemCount` items is only done once they are all listed (`waitForBatch` gives up on
 * that after a few unchanged polls). Stage can also answer without any top-level `status`: such a batch counts
 * as done once it lists `itemCount` items and none of them is still `IN_PROGRESS`.
 */
function isBatchDone(result: TrendyolBatchResult): boolean {
  const { itemCount, items } = result;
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
   * failures in the batch result). `listPrice` below `salePrice` is refused locally, a rule the docs do not state.
   * Not retried on 5xx or network errors: check `outcomeUnknown` and reconcile.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async updatePriceAndInventory(
    items: readonly PriceAndInventoryItem[],
    options: ProductWriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "inventory/sellers/{sellerId}/products/price-and-inventory",
      priceAndInventoryBody(items),
      "inventory-price-write",
      options,
    );
  }

  async #postProductBatch(
    template: string,
    body: unknown,
    group: PacingGroup,
    options: ProductWriteOptions,
    method: "post" | "put" | "delete" = "post",
  ): Promise<TrendyolBatchAccepted> {
    const payload = await this.#client[method](
      buildPath(template, { sellerId: this.#client.sellerId }),
      { body, ...writeRequestOptions(options), pacing: { group } },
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
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async createProducts(
    items: readonly CreateProductItem[],
    options: ProductWriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "product/sellers/{sellerId}/v2/products",
      createProductsBody(items),
      "product-write",
      options,
    );
  }

  /**
   * Deletes products by barcode in one asynchronous batch (`DELETE` with a JSON body). Destructive and not
   * undoable. The docs state no item cap; at most 100 items are accepted here, our own conservative choice
   * (the old regime's documented limit). Resolves with the batch id; read the outcome with {@link waitForBatch}.
   * Not retried on 5xx or network errors: check `outcomeUnknown` and reconcile before sending again. Stage
   * answers a second delete request shortly after another with 400 `batchRequest.recurring.product.delete.not.allowed`,
   * so do not chain deletes quickly. Items keep only `barcode`: unknown keys, including `extra`, are dropped on
   * purpose (unlike the create and update writes).
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async deleteProducts(
    items: readonly BarcodeItem[],
    options: ProductWriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "product/sellers/{sellerId}/products",
      barcodeItemsBody(items, DELETE_PRODUCTS_MAX_ITEMS),
      "product-write",
      options,
      "delete",
    );
  }

  /**
   * Archives or un-archives products (`archived: true` or `false` per item), at most 1000 items. Items keep only `barcode` and `archived`:
   * unknown keys, including `extra`, are dropped on purpose (unlike the create and update writes).
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async archiveProducts(
    items: readonly ArchiveItem[],
    options: ProductWriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "product/sellers/{sellerId}/products/archive-state",
      archiveBody(items),
      "product-write",
      options,
      "put",
    );
  }

  /**
   * Unlocks products Trendyol stopped for a low or high price, a critical price error or a failure to supply.
   * The docs state no item cap; at most 1000 items are accepted here, our own choice. Items keep only
   * `barcode`: unknown keys, including `extra`, are dropped on purpose (unlike the create and update writes).
   * Stage only ever failed the items (no locked product was available), so the success path is unverified.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async unlockProducts(
    items: readonly BarcodeItem[],
    options: ProductWriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "product/sellers/{sellerId}/products/unlock",
      barcodeItemsBody(items, UNLOCK_PRODUCTS_MAX_ITEMS),
      "product-write",
      options,
      "put",
    );
  }

  /**
   * Creates a brand from a name and 1 to 3 logo files (`Blob` or `Uint8Array`). Only PNG, JPEG, GIF and WebP
   * are accepted, recognised by their leading bytes (a declared `Blob` type is ignored); stage needs an image
   * content type and a file extension, which are derived from those bytes. Empty files are refused. The docs
   * state no size limit and none is checked here (unverified). Sent as multipart form data with the
   * `storeFrontCode` header (default `TR`, 2 to 8 ASCII letters). Resolves with the new `brandId` (a string).
   * Not retried on 5xx or network errors (`outcomeUnknown`). A repeated name answers 400 `brandAlreadyExists`,
   * and the brand list can lag behind a creation, so a lookup right after is not proof of absence.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async createBrand(
    input: CreateBrandInput,
    options: CreateBrandOptions = {},
  ): Promise<TrendyolCreatedBrand> {
    if (typeof input !== "object" || input === null) {
      throw new TrendyolRequestError("`input` must be an object");
    }
    const { name, images } = input;
    if (typeof name !== "string" || name.trim() === "") {
      throw new TrendyolRequestError("`name` must be a non-empty string");
    }
    if (!Array.isArray(images) || images.length < 1 || images.length > BRAND_IMAGES_MAX) {
      throw new TrendyolRequestError(`\`images\` must hold 1 to ${BRAND_IMAGES_MAX} files`);
    }
    const storefrontCode = options.storefrontCode ?? "TR";
    if (typeof storefrontCode !== "string" || !STOREFRONT_CODE_PATTERN.test(storefrontCode)) {
      throw new TrendyolRequestError("`storefrontCode` must be 2 to 8 ASCII letters");
    }
    const form = new FormData();
    form.append("name", name);
    for (const [index, file] of (images as unknown[]).entries()) {
      if (!(file instanceof Blob) && !(file instanceof Uint8Array)) {
        throw new TrendyolRequestError(`images[${index}]: must be a Blob or a Uint8Array`);
      }
      if ((file instanceof Blob ? file.size : file.byteLength) === 0) {
        throw new TrendyolRequestError(`images[${index}]: must not be empty`);
      }
      const head =
        file instanceof Blob ? new Uint8Array(await file.slice(0, 12).arrayBuffer()) : file;
      const kind = imageKindOf(head);
      if (!kind) throw new TrendyolRequestError(`images[${index}]: unsupported image type`);
      const blob = new Blob([file as Blob | Uint8Array<ArrayBuffer>], { type: kind.type });
      form.append("images", blob, `image-${index + 1}.${kind.ext}`);
    }
    const payload = await this.#client.post(
      buildPath("product/sellers/{sellerId}/brands", { sellerId: this.#client.sellerId }),
      {
        form,
        headers: { storeFrontCode: storefrontCode },
        ...writeRequestOptions(options),
        pacing: { group: "product-write" },
      },
    );
    const parsed = TrendyolCreatedBrand.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /**
   * Updates products that are not approved yet. `null` on a field deletes the stored value. Stage treats this
   * call as a full replace: send the whole product (at least `title`, `productMainId`, `categoryId`, `vatRate`
   * and `attributes`), because an omitted field is not reliably kept. Same limits and batch semantics as
   * {@link createProducts}.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async updateUnapprovedProducts(
    items: readonly UpdateUnapprovedProductItem[],
    options: ProductWriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "product/sellers/{sellerId}/products/unapproved-bulk-update",
      updateUnapprovedBody(items),
      "product-write",
      options,
    );
  }

  /**
   * Updates title, description, images and attributes of approved content, addressed by `contentId`
   * (at most 1000 items, title <= 100, at most 8 images). Send every attribute when any changes.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async updateContentBulk(
    items: readonly UpdateContentItem[],
    options: ProductWriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "product/sellers/{sellerId}/products/content-bulk-update",
      updateContentBody(items),
      "product-write",
      options,
    );
  }

  /**
   * Updates variant-level fields (stock code, VAT rate, addresses, weight, lot number) by barcode.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async updateVariantBulk(
    items: readonly UpdateVariantItem[],
    options: ProductWriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "product/sellers/{sellerId}/products/variant-bulk-update",
      updateVariantBody(items),
      "product-write",
      options,
    );
  }

  /**
   * Updates delivery duration and fast-delivery type by barcode. The item key is `deliveryOptions` (plural).
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async updateDeliveryInfoBulk(
    items: readonly UpdateDeliveryInfoItem[],
    options: ProductWriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return this.#postProductBatch(
      "product/sellers/{sellerId}/products/delivery-info-bulk-update",
      updateDeliveryInfoBody(items),
      "product-write",
      options,
    );
  }

  /**
   * Reads the outcome of the content updates (title, description, media, attributes) sent for one content.
   * `contentId` goes in as a number and comes back as a string (like every id in this client); stage counts
   * `page` from 1 and sends ISO-8601 date strings, which are returned as received.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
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
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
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
   * Polls {@link getBatchRequestResult} until the batch status is `COMPLETED` and every announced item is
   * listed (or, when the response has no status, every item has a final status). Never throws on failed items.
   * A COMPLETED batch that keeps listing fewer items than `itemCount` (for example after Trendyol expired the
   * result) is returned as is after 5 polls in a row with an unchanged item count, so compare `items.length`
   * with `itemCount` if you need every item. Throws `TrendyolTimeoutError` when `timeoutMs` passes first; the
   * batch may still finish later.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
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
    let stalePolls = 0;
    let listed = -1;
    for (;;) {
      const result = await this.getBatchRequestResult(batchRequestId, signalOption(options.signal));
      if (isBatchDone(result)) return result;
      if (result.status === "COMPLETED") {
        stalePolls = result.items.length === listed ? stalePolls + 1 : 0;
        listed = result.items.length;
        if (stalePolls >= COMPLETED_STALE_POLLS) return result;
      }
      if (this.#client.now() + intervalMs > deadline) throw new TrendyolTimeoutError(timeoutMs);
      await this.#client.wait(intervalMs, options.signal);
    }
  }

  /**
   * Buybox position and price for up to 10 unique barcodes (Trendyol answers 400 beyond that). A POST that only reads.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async getBuyboxInformation(
    barcodes: readonly string[],
    options: ProductWriteOptions = {},
  ): Promise<TrendyolBuyboxInfo[]> {
    if (!Array.isArray(barcodes)) throw new TrendyolRequestError("`barcodes` must be an array");
    for (const barcode of barcodes) assertBarcode(barcode);
    const payload = await this.#client.post(
      buildPath("product/sellers/{sellerId}/products/buybox-information", {
        sellerId: this.#client.sellerId,
      }),
      {
        body: { barcodes },
        ...writeRequestOptions(options),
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
