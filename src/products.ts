import type { TrendyolClient } from "./client.ts";
import {
  type CallOptions,
  callEndpoint,
  defineEndpoint,
  json,
  pagedReads,
  type WriteOptions,
} from "./endpoint.ts";
import { TrendyolTimeoutError } from "./errors.ts";
import {
  bytes,
  fail,
  finite,
  type HeaderLimit,
  integer,
  list,
  object,
  optional,
  parseInput,
  positiveId,
  refine,
  storefrontHeaders,
  text,
} from "./input.ts";
import {
  type IterateOptions,
  MAX_PAGE_SIZE,
  type PagedPages,
  type PageRequest,
  type PageResult,
} from "./pagination.ts";
import {
  type CreateProductItem,
  createProductsBody,
  PRODUCT_WRITE_MAX_ITEMS,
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
import { ENDPOINT_PACING } from "./rate-limit.ts";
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
/** Unchanged polls of a COMPLETED batch with missing items after which `waitForBatch` stops waiting. */
const COMPLETED_STALE_POLLS = 5;

/** One stock/price change. Send only the fields you want to change. */
export interface PriceAndInventoryItem {
  barcode: string;
  /** Whole units, at most 20,000. */
  quantity?: number;
  salePrice?: number;
  listPrice?: number;
}

export interface UpdateAuditsOptions {
  page?: number;
  size?: number;
  /** `SUCCESS`, `FAIL` or `RUNNING`. */
  status?: string;
  /** Header `storefrontcode`, a plain header value (checked before any request); Trendyol defaults to `TR`. */
  storefrontCode?: string;
  /** `tr`, `en`, `ro`, `ar` or `el`; Trendyol defaults to `en`. */
  acceptLanguage?: string;
  signal?: AbortSignal;
}

/** @deprecated Use {@link WriteOptions}. */
export type ProductWriteOptions = WriteOptions;

export interface CreateBrandInput {
  name: string;
  /** 1 to 3 logo files. */
  images: readonly (Blob | Uint8Array)[];
}

export interface CreateBrandOptions extends WriteOptions {
  /** Header `storefrontcode`, 2 to 8 ASCII letters; default `TR`. */
  storefrontCode?: string;
}

export interface WaitForBatchOptions {
  /** Gap between two polls. Default 2000. */
  intervalMs?: number;
  /** Gives up with `TrendyolTimeoutError` after this long. Default 120000. */
  timeoutMs?: number;
  signal?: AbortSignal;
}

/** The storefront format `createBrand` accepts; see its JSDoc for what stage answered. */
const BRAND_STOREFRONT: HeaderLimit = {
  pattern: /^[A-Za-z]{2,8}$/,
  expectation: "2 to 8 ASCII letters",
};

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

// --- endpoint declarations ---------------------------------------------------

/** One asynchronous product batch write; every one answers a batch id. */
const batchWrite = <const P extends string>(
  method: "POST" | "PUT" | "DELETE",
  path: P,
  pacing: "product-write" | "inventory-price-write",
) => defineEndpoint({ method, path, kind: "write", pacing, response: json(TrendyolBatchAccepted) });

const listing = <const P extends string, Out>(path: P, schema: Parameters<typeof json<Out>>[0]) =>
  defineEndpoint({
    method: "GET",
    path,
    kind: "read",
    // Trendyol documents no service group for the product listings: the per-endpoint window is intentional.
    pacing: ENDPOINT_PACING,
    response: json(schema),
    paging: { maxSize: MAX_PAGE_SIZE, pageTokens: true },
  });

/**
 * Every endpoint this module declares, keyed by operation name (docs/endpoints.md). Internal: read by the
 * endpoint registry, and no entry point exports it.
 * @internal
 */
export const PRODUCT_ENDPOINTS = {
  createProducts: batchWrite("POST", "product/sellers/{sellerId}/v2/products", "product-write"),
  updateUnapprovedProducts: batchWrite(
    "POST",
    "product/sellers/{sellerId}/products/unapproved-bulk-update",
    "product-write",
  ),
  updateContentBulk: batchWrite(
    "POST",
    "product/sellers/{sellerId}/products/content-bulk-update",
    "product-write",
  ),
  updateVariantBulk: batchWrite(
    "POST",
    "product/sellers/{sellerId}/products/variant-bulk-update",
    "product-write",
  ),
  updateDeliveryInfoBulk: batchWrite(
    "POST",
    "product/sellers/{sellerId}/products/delivery-info-bulk-update",
    "product-write",
  ),
  deleteProducts: batchWrite("DELETE", "product/sellers/{sellerId}/products", "product-write"),
  archiveProducts: batchWrite(
    "PUT",
    "product/sellers/{sellerId}/products/archive-state",
    "product-write",
  ),
  unlockProducts: batchWrite("PUT", "product/sellers/{sellerId}/products/unlock", "product-write"),
  updatePriceAndInventory: batchWrite(
    "POST",
    "inventory/sellers/{sellerId}/products/price-and-inventory",
    "inventory-price-write",
  ),
  createBrand: defineEndpoint({
    method: "POST",
    path: "product/sellers/{sellerId}/brands",
    kind: "write",
    pacing: "product-write",
    response: json(TrendyolCreatedBrand),
  }),
  getBuyboxInformation: defineEndpoint({
    method: "POST",
    path: "product/sellers/{sellerId}/products/buybox-information",
    // A POST that only reads: a lost response never leaves a change behind, so `outcomeUnknown` stays false.
    kind: "read",
    pacing: "product-write",
    response: json(TrendyolBuyboxResponse),
  }),
  getBatchRequestResult: defineEndpoint({
    method: "GET",
    path: "product/sellers/{sellerId}/products/batch-requests/{batchRequestId}",
    kind: "read",
    pacing: "product-read",
    response: json(TrendyolBatchResult),
  }),
  getUpdateAudits: defineEndpoint({
    method: "GET",
    path: "product/sellers/{sellerId}/products/{contentId}/update-audits",
    kind: "read",
    pacing: "product-read",
    numeric: ["contentId"],
    response: json(TrendyolUpdateAuditPage),
  }),
  getProductBase: defineEndpoint({
    method: "GET",
    path: "product/sellers/{sellerId}/product/{barcode}",
    kind: "read",
    // Trendyol documents no service group for this read: the per-endpoint window is intentional.
    pacing: ENDPOINT_PACING,
    response: json(TrendyolProductBase),
  }),
  filterApprovedProducts: listing(
    "product/sellers/{sellerId}/products/approved",
    TrendyolContentPage,
  ),
  filterUnapprovedProducts: listing(
    "product/sellers/{sellerId}/products/unapproved",
    TrendyolUnapprovedContentPage,
  ),
  filterApprovedProductsInventoryAndPrice: listing(
    "product/sellers/{sellerId}/products/approved/inventory-and-price",
    TrendyolInventoryPage,
  ),
} as const;

const barcodeRule = text();

/** A barcode used as a path segment: not `.` or `..`. */
const plainBarcode = refine(barcodeRule, (value) =>
  value === "." || value === ".." ? "must be a plain barcode" : undefined,
);

/** Documented cap of `getBuyboxInformation` (Trendyol answers 400 beyond it). */
export const BUYBOX_MAX_BARCODES = 10;

const brandRule = object({
  name: text(),
  images: list(
    refine(bytes, (file) =>
      (file instanceof Blob ? file.size : file.byteLength) === 0 ? "must not be empty" : undefined,
    ),
    { min: 1, max: BRAND_IMAGES_MAX },
  ),
});

const priceAndInventoryRule = list(
  object({
    barcode: barcodeRule,
    quantity: optional(integer({ max: PRICE_INVENTORY_MAX_QUANTITY })),
    salePrice: optional(finite()),
    listPrice: optional(finite()),
  }),
  { max: PRODUCT_WRITE_MAX_ITEMS },
);

/** At most 1000 items (the endpoint page states it); an empty list is accepted, as no minimum is documented. */
function priceAndInventoryBody(items: readonly PriceAndInventoryItem[]) {
  return { items: parseInput(priceAndInventoryRule, items, "items") };
}

/** Product reads through Trendyol's V2 filtering endpoints. */
export class ProductsApi {
  readonly #approved: PagedPages<TrendyolContentPage>;
  readonly #unapproved: PagedPages<TrendyolUnapprovedContentPage>;
  readonly #inventoryAndPrice: PagedPages<TrendyolInventoryPage>;
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
    this.#approved = pagedReads(client, PRODUCT_ENDPOINTS.filterApprovedProducts, {});
    this.#unapproved = pagedReads(client, PRODUCT_ENDPOINTS.filterUnapprovedProducts, {});
    this.#inventoryAndPrice = pagedReads(
      client,
      PRODUCT_ENDPOINTS.filterApprovedProductsInventoryAndPrice,
      {},
    );
  }

  /** Basic approval state of one product, looked up by barcode. */
  async getBase(barcode: string): Promise<TrendyolProductBase> {
    parseInput(plainBarcode, barcode, "barcode");
    return callEndpoint(this.#client, PRODUCT_ENDPOINTS.getProductBase, { params: { barcode } });
  }

  /**
   * Changes stock and/or prices for many barcodes in one asynchronous batch (more than 1000 is refused locally). Resolves with the batch id;
   * read the outcome with {@link getBatchRequestResult} or {@link waitForBatch}. Trendyol rejects an identical
   * request repeated within 15 minutes and caps price changes at 30 per minute per barcode (reported as item
   * failures in the batch result). Trendyol does not document a `listPrice` / `salePrice` order, so none is checked here.
   * Not retried on 5xx or network errors: check `outcomeUnknown` and reconcile.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async updatePriceAndInventory(
    items: readonly PriceAndInventoryItem[],
    options: WriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.updatePriceAndInventory,
      { body: priceAndInventoryBody(items) },
      options,
    );
  }

  /**
   * Creates products (V2) in one asynchronous batch of at most 1000 items. Checked locally: barcode <= 40,
   * title <= 100, at most 8 images, plus the documented length caps of the other text fields. Use `extra` per
   * item for fields the typed core does not model. Resolves with the batch id; read the outcome with
   * {@link waitForBatch}. Not retried on 5xx or network errors: check `outcomeUnknown` and reconcile.
   * Stage-checked on 2026-12-07 (ADR-0008): real attribute values on category 4422 (list values as
   * `attributeValueIds`, a free-text attribute as `attributeValue`) gave a COMPLETED batch with every item
   * SUCCESS; the batch echo shows list values as `{ attributeId, attributeValueId, customAttributeValue }`.
   * Created stage products stayed `pendingApproval` for 30+ minutes (Trendyol's process, not the call).
   * The documented 1000-item cap is not enforced by stage (1001 items were processed, as item failures for an
   * invalid category); it is kept here as documented.
   */
  async createProducts(
    items: readonly CreateProductItem[],
    options: WriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.createProducts,
      { body: createProductsBody(items) },
      options,
    );
  }

  /**
   * Deletes products by barcode in one asynchronous batch (`DELETE` with a JSON body). Destructive and not
   * undoable. The docs state no item cap; at most 100 items are accepted here, our own conservative choice
   * (the old regime's documented limit). Resolves with the batch id; read the outcome with {@link waitForBatch}.
   * Not retried on 5xx or network errors: check `outcomeUnknown` and reconcile before sending again. Stage
   * answers 400 `batchRequest.recurring.product.delete.not.allowed` ("tekrarlı ürün silme isteği atılamaz")
   * for a barcode set that was already sent in an earlier delete request. It is not a timing rule (2026-12-07:
   * the same single barcode was refused 1 s to 8 min later, a different barcode or a superset was accepted).
   * Stage accepted 101 items, so the 100 cap is only ours. An approved product is deleted only after it was
   * archived (and, says the item failure text, for more than a day and not stopped from sale by Trendyol):
   * an archived, locked approved product was deleted (batch COMPLETED, `getBase` 404 within 40 s), an approved
   * product that was not archived failed its item. Pending-approval products were refused on 2026-12-07 though
   * the failure text says they can be deleted (unexplained). Items keep only `barcode`: unknown keys, including
   * `extra`, are dropped on purpose (unlike the create and update writes). Stage-checked on 2026-12-07
   * (ADR-0008).
   */
  async deleteProducts(
    items: readonly BarcodeItem[],
    options: WriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.deleteProducts,
      { body: barcodeItemsBody(items, DELETE_PRODUCTS_MAX_ITEMS) },
      options,
    );
  }

  /**
   * Archives or un-archives products (`archived: true` or `false` per item), at most 1000 items (documented; stage processed 1001 on 2026-12-07, no server cap was
   * observed). Items keep only `barcode` and `archived`:
   * unknown keys, including `extra`, are dropped on purpose (unlike the create and update writes).
   * Archive and un-archive both succeeded on stage (2026-12-03 and 2026-12-07; ADR-0008).
   */
  async archiveProducts(
    items: readonly ArchiveItem[],
    options: WriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.archiveProducts,
      { body: archiveBody(items) },
      options,
    );
  }

  /**
   * Unlocks products Trendyol stopped for a low or high price, a critical price error or a failure to supply.
   * The docs state no item cap; at most 1000 items are accepted here, our own conservative choice (stage
   * processed 1001 on 2026-12-07). Items keep only
   * `barcode`: unknown keys, including `extra`, are dropped on purpose (unlike the create and update writes).
   * Stage (2026-12-07): unlocking a real locked product answers 200 `{ batchRequestId }`, but the batch
   * (`ProductUnlockUpdate`) stayed `IN_PROGRESS` with no items for 12+ minutes and the product stayed locked,
   * so `waitForBatch` times out there. Unknown barcodes complete normally as item failures. The success path
   * is unverified; it needs Trendyol support.
   * @experimental Success path unverified on stage as of 2026-12-07 (ADR-0008, #37).
   */
  async unlockProducts(
    items: readonly BarcodeItem[],
    options: WriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.unlockProducts,
      { body: barcodeItemsBody(items, UNLOCK_PRODUCTS_MAX_ITEMS) },
      options,
    );
  }

  /**
   * Creates a brand from a name and 1 to 3 logo files (`Blob` or `Uint8Array`). Only PNG, JPEG, GIF and WebP
   * are accepted, recognised by their leading bytes (a declared `Blob` type is ignored); stage needs an image
   * content type and a file extension, which are derived from those bytes. Empty files are refused. The docs
   * state no size limit and none is checked here (stage, 2026-12-07: images from 69 B to 11 MB gave 201; a
   * 31 MB upload hit the 30 s client timeout, outcome unknown). Sent as multipart form data with the
   * `storefrontcode` header (default `TR`, 2 to 8 ASCII letters; stage accepts `TR`, `RO`, `DE`, in any case,
   * and answers 400 `invalid.storefrontcode` for `AZ`, `INTL`, `GB`). Stage also enforces the 3-image maximum
   * (400 `brand.images.count.max`). Resolves with the new `brandId` (a string).
   * Not retried on 5xx or network errors (`outcomeUnknown`). A repeated name answers 400 `brandAlreadyExists`,
   * and the brand list can lag behind a creation, so a lookup right after is not proof of absence.
   * Stage-checked on 2026-12-07 (ADR-0008).
   */
  async createBrand(
    input: CreateBrandInput,
    options: CreateBrandOptions = {},
  ): Promise<TrendyolCreatedBrand> {
    const { name, images } = parseInput(brandRule, input, "input");
    const headers = storefrontHeaders(
      { storefrontCode: options.storefrontCode ?? "TR" },
      BRAND_STOREFRONT,
    );
    const form = new FormData();
    form.append("name", name);
    for (const [index, file] of images.entries()) {
      const head =
        file instanceof Blob ? new Uint8Array(await file.slice(0, 12).arrayBuffer()) : file;
      const kind = imageKindOf(head);
      if (!kind) fail(`input.images[${index}]`, "must be a PNG, JPEG, GIF or WebP image");
      const blob = new Blob([file as Blob | Uint8Array<ArrayBuffer>], { type: kind.type });
      form.append("images", blob, `image-${index + 1}.${kind.ext}`);
    }
    return callEndpoint(this.#client, PRODUCT_ENDPOINTS.createBrand, { form, headers }, options);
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
    options: WriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.updateUnapprovedProducts,
      { body: updateUnapprovedBody(items) },
      options,
    );
  }

  /**
   * Updates title, description, images and attributes of approved content, addressed by `contentId`
   * (at most 1000 items, title <= 100, at most 8 images). Send every attribute when any changes.
   * Stage (2026-12-07): `description` (or an HTML description) is required in practice: a title-only item
   * fails in the batch result with "Açıklama veya HTML açıklama alanlarından en az biri dolu olmalıdır."
   * (not enforced here, ADR-0003). With title and description the batch says SUCCESS, but
   * {@link getUpdateAudits} shows both updates as `FAIL` / `LISTING_NOT_SALEABLE` ("Product Not Found") and the
   * product did not change; only approved, not-for-sale products were available, so the effect on an on-sale
   * product is unverified.
   * @experimental Effect unverified on an on-sale product as of 2026-12-07 (ADR-0008, #37).
   */
  async updateContentBulk(
    items: readonly UpdateContentItem[],
    options: WriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.updateContentBulk,
      { body: updateContentBody(items) },
      options,
    );
  }

  /**
   * Updates variant-level fields (stock code, VAT rate, addresses, weight, lot number) by barcode.
   * Stage-checked on 2026-12-07 (ADR-0008): a new `stockCode` on an approved product gave batch SUCCESS and
   * showed in the approved listing (only a not-for-sale product was tested).
   */
  async updateVariantBulk(
    items: readonly UpdateVariantItem[],
    options: WriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.updateVariantBulk,
      { body: updateVariantBody(items) },
      options,
    );
  }

  /**
   * Updates delivery duration and fast-delivery type by barcode. The item key is `deliveryOptions` (plural).
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async updateDeliveryInfoBulk(
    items: readonly UpdateDeliveryInfoItem[],
    options: WriteOptions = {},
  ): Promise<TrendyolBatchAccepted> {
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.updateDeliveryInfoBulk,
      { body: updateDeliveryInfoBody(items) },
      options,
    );
  }

  /**
   * Reads the outcome of the content updates (title, description, media, attributes) sent for one content.
   * `contentId` goes in as a number and comes back as a string (like every id in this client); stage counts
   * `page` from 1 and sends ISO-8601 date strings, which are returned as received. Stage (2026-12-07)
   * answers 500 `internal.error` when `status` is left out (seen for one content id); with `status`
   * `SUCCESS`, `FAIL` or `RUNNING` it answers 200, so pass `status` until Trendyol clarifies.
   * `storefrontCode` and `acceptLanguage` must be plain header values, our own rule (as for the catalog reads)
   * so a value cannot break or inject a header; a blank or unsafe one is refused before any request (they
   * used to be sent unchecked).
   * @experimental `status`-less call fails on stage as of 2026-12-07 (ADR-0008, #37).
   */
  async getUpdateAudits(
    contentId: number,
    options: UpdateAuditsOptions = {},
  ): Promise<TrendyolUpdateAuditPage> {
    const { page, size, status, storefrontCode, acceptLanguage, signal } = options;
    parseInput(positiveId, contentId, "contentId");
    parseInput(
      object({ page: optional(integer({ min: 0 })), size: optional(integer({ min: 0 })) }),
      { page, size },
      "options",
    );
    const headers = storefrontHeaders({ storefrontCode, acceptLanguage });
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.getUpdateAudits,
      { params: { contentId }, query: { page, size, status }, headers },
      signal ? { signal } : {},
    );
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
    const { signal } = options;
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.getBatchRequestResult,
      { params: { batchRequestId } },
      signal ? { signal } : {},
    );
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
    parseInput(finite({ min: 1 }), intervalMs, "intervalMs");
    parseInput(finite({ min: 1 }), timeoutMs, "timeoutMs");
    const deadline = this.#client.now() + timeoutMs;
    let stalePolls = 0;
    let listed = -1;
    for (;;) {
      const result = await this.getBatchRequestResult(
        batchRequestId,
        options.signal ? { signal: options.signal } : {},
      );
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
   * Buybox position and price for up to 10 barcodes (more than 10 is refused locally, as Trendyol answers 400 beyond that; an empty list is accepted). A POST that only reads.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async getBuyboxInformation(
    barcodes: readonly string[],
    options: WriteOptions = {},
  ): Promise<TrendyolBuyboxInfo[]> {
    parseInput(list(barcodeRule, { max: BUYBOX_MAX_BARCODES }), barcodes, "barcodes");
    const { buyboxInfo } = await callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.getBuyboxInformation,
      { body: { barcodes } },
      options,
    );
    return buyboxInfo;
  }

  getApproved(request: PageRequest, options?: CallOptions): Promise<TrendyolContentPage> {
    return this.#approved.get(request, options);
  }

  getUnapproved(
    request: PageRequest,
    options?: CallOptions,
  ): Promise<TrendyolUnapprovedContentPage> {
    return this.#unapproved.get(request, options);
  }

  getApprovedInventoryAndPrice(
    request: PageRequest,
    options?: CallOptions,
  ): Promise<TrendyolInventoryPage> {
    return this.#inventoryAndPrice.get(request, options);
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
