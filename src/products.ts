import { pollBatch } from "./batch-completion.ts";
import { pollDurationRule, TrendyolBatchAccepted, TrendyolBatchResult } from "./batch-schemas.ts";
import { type CallOptions, callOptionsOf } from "./call-options.ts";
import {
  BRAND_STOREFRONT,
  brandForm,
  type CreateBrandInput,
  parseBrandInput,
  TrendyolCreatedBrand,
} from "./catalog-schemas.ts";
import type { TrendyolClient } from "./client.ts";
import { contextOf } from "./client-context.ts";
import { callEndpoint, defineEndpoint, json, pagedReads } from "./endpoint.ts";
import { parseInput, positiveId, storefrontHeaders } from "./input.ts";
import {
  type IterateOptions,
  MAX_PAGE_SIZE,
  type PagedPages,
  type PageRequest,
  type PageResult,
} from "./pagination.ts";
import {
  type ArchiveItem,
  archiveBody,
  type BarcodeItem,
  barcodeItemsBody,
  buyboxBarcodesRule,
  type CreateProductItem,
  createProductsBody,
  DELETE_PRODUCTS_MAX_ITEMS,
  type PriceAndInventoryItem,
  plainBarcode,
  priceAndInventoryBody,
  type TrendyolBuyboxInfo,
  TrendyolBuyboxResponse,
  TrendyolContentPage,
  TrendyolInventoryPage,
  TrendyolProductBase,
  TrendyolUnapprovedContentPage,
  TrendyolUpdateAuditPage,
  UNLOCK_PRODUCTS_MAX_ITEMS,
  type UpdateContentItem,
  type UpdateDeliveryInfoItem,
  type UpdateUnapprovedProductItem,
  type UpdateVariantItem,
  updateAuditsPagingRule,
  updateContentBody,
  updateDeliveryInfoBody,
  updateUnapprovedBody,
  updateVariantBody,
} from "./product-schemas.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";

const DEFAULT_WAIT_INTERVAL_MS = 2000;
const DEFAULT_WAIT_TIMEOUT_MS = 120_000;

export interface UpdateAuditsOptions extends CallOptions {
  page?: number;
  size?: number;
  /** `SUCCESS`, `FAIL` or `RUNNING`. */
  status?: string;
  /** Header `storefrontcode`, a plain header value (checked before any request); Trendyol defaults to `TR`. */
  storefrontCode?: string;
  /** `tr`, `en`, `ro`, `ar` or `el`; Trendyol defaults to `en`. */
  acceptLanguage?: string;
}

export interface CreateBrandOptions extends CallOptions {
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

/** @internal See `MODULE_ENDPOINTS` in endpoint-registry.ts. */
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
    // A POST that only reads: a lost response never leaves a change behind, so `outcomeUnknown` and
    // `writeAccepted` stay false.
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

/** Product reads through Trendyol's V2 filtering endpoints. */
export class ProductsApi {
  readonly #approved: PagedPages<TrendyolContentPage>;
  readonly #unapproved: PagedPages<TrendyolUnapprovedContentPage>;
  readonly #inventoryAndPrice: PagedPages<TrendyolInventoryPage>;
  readonly #client: TrendyolClient;

  /** Built by `TrendyolClient`; use `client.products`. @internal */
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
  async getBase(barcode: string, options: CallOptions = {}): Promise<TrendyolProductBase> {
    parseInput(plainBarcode, barcode, "barcode");
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.getProductBase,
      { params: { barcode } },
      options,
    );
  }

  /**
   * Changes stock and/or prices for many barcodes in one asynchronous batch (more than 1000 is refused locally). Resolves with the batch id;
   * read the outcome with {@link getBatchRequestResult} or {@link waitForBatch}. Trendyol rejects an identical
   * request repeated within 15 minutes and caps price changes at 30 per minute per barcode (reported as item
   * failures in the batch result). Trendyol does not document a `listPrice` / `salePrice` order, so none is checked here.
   * Not retried on 5xx or network errors: check `outcomeUnknown` and reconcile.
   * On `writeAccepted`, do not send it again: the batch id is lost, so the batch can no longer be polled; read
   * the products back by barcode.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async updatePriceAndInventory(
    items: readonly PriceAndInventoryItem[],
    options: CallOptions = {},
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
   * On `writeAccepted`, do not send it again: the batch id is lost, so the batch can no longer be polled; read
   * the products back by barcode.
   * Stage-checked on 2026-12-07 (ADR-0008): real attribute values on category 4422 (list values as
   * `attributeValueIds`, a free-text attribute as `attributeValue`) gave a COMPLETED batch with every item
   * SUCCESS; the batch echo shows list values as `{ attributeId, attributeValueId, customAttributeValue }`.
   * Created stage products stayed `pendingApproval` for 30+ minutes (Trendyol's process, not the call).
   * The documented 1000-item cap is not enforced by stage (1001 items were processed, as item failures for an
   * invalid category); it is kept here as documented.
   */
  async createProducts(
    items: readonly CreateProductItem[],
    options: CallOptions = {},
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
   * On `writeAccepted`, do not send it again: the batch id is lost, so the batch can no longer be polled; read
   * the products back by barcode.
   */
  async deleteProducts(
    items: readonly BarcodeItem[],
    options: CallOptions = {},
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
   * On `writeAccepted`, do not send it again: the batch id is lost, so the batch can no longer be polled; read
   * the products back by barcode.
   */
  async archiveProducts(
    items: readonly ArchiveItem[],
    options: CallOptions = {},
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
   * On `writeAccepted`, do not send it again: the batch id is lost, so the batch can no longer be polled; read
   * the products back by barcode.
   * @experimental Success path unverified on stage as of 2026-12-07 (ADR-0008, #37).
   */
  async unlockProducts(
    items: readonly BarcodeItem[],
    options: CallOptions = {},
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
   * On `writeAccepted`, do not send it again: find the brand with `client.catalog.getBrandsByName`, and
   * because that list lags (stage observation, 2026-12-07), retry the lookup after a delay.
   * Stage-checked on 2026-12-07 (ADR-0008).
   */
  async createBrand(
    input: CreateBrandInput,
    options: CreateBrandOptions = {},
  ): Promise<TrendyolCreatedBrand> {
    const brand = parseBrandInput(input);
    const headers = storefrontHeaders(
      { storefrontCode: options.storefrontCode ?? "TR" },
      BRAND_STOREFRONT,
    );
    const form = await brandForm(brand);
    return callEndpoint(this.#client, PRODUCT_ENDPOINTS.createBrand, { form, headers }, options);
  }

  /**
   * Updates products that are not approved yet. `null` on a field deletes the stored value. Stage treats this
   * call as a full replace: send the whole product (at least `title`, `productMainId`, `categoryId`, `vatRate`
   * and `attributes`), because an omitted field is not reliably kept. Same limits and batch semantics as
   * {@link createProducts}.
   * On `writeAccepted`, do not send it again: the batch id is lost, so the batch can no longer be polled; read
   * the products back by barcode.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async updateUnapprovedProducts(
    items: readonly UpdateUnapprovedProductItem[],
    options: CallOptions = {},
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
   * On `writeAccepted`, do not send it again: the batch id is lost, so the batch can no longer be polled; read
   * the products back by barcode.
   * @experimental Effect unverified on an on-sale product as of 2026-12-07 (ADR-0008, #37).
   */
  async updateContentBulk(
    items: readonly UpdateContentItem[],
    options: CallOptions = {},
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
   * On `writeAccepted`, do not send it again: the batch id is lost, so the batch can no longer be polled; read
   * the products back by barcode.
   */
  async updateVariantBulk(
    items: readonly UpdateVariantItem[],
    options: CallOptions = {},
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
   * On `writeAccepted`, do not send it again: the batch id is lost, so the batch can no longer be polled; read
   * the products back by barcode.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async updateDeliveryInfoBulk(
    items: readonly UpdateDeliveryInfoItem[],
    options: CallOptions = {},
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
    const { page, size, status, storefrontCode, acceptLanguage } = options;
    parseInput(positiveId, contentId, "contentId");
    parseInput(updateAuditsPagingRule, { page, size }, "options");
    const headers = storefrontHeaders({ storefrontCode, acceptLanguage });
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.getUpdateAudits,
      { params: { contentId }, query: { page, size, status }, headers },
      callOptionsOf(options),
    );
  }

  /**
   * Reads the outcome of one batch. A batch with failed items is a successful call; look at `items`.
   * Trendyol keeps results for 4 hours.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async getBatchRequestResult(
    batchRequestId: string,
    options: CallOptions = {},
  ): Promise<TrendyolBatchResult> {
    return callEndpoint(
      this.#client,
      PRODUCT_ENDPOINTS.getBatchRequestResult,
      { params: { batchRequestId } },
      options,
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
    parseInput(pollDurationRule, intervalMs, "intervalMs");
    parseInput(pollDurationRule, timeoutMs, "timeoutMs");
    return pollBatch(
      contextOf(this.#client).clock,
      (signal) => this.getBatchRequestResult(batchRequestId, signal ? { signal } : {}),
      { intervalMs, timeoutMs, signal: options.signal },
    );
  }

  /**
   * Buybox position and price for up to 10 barcodes (more than 10 is refused locally, as Trendyol answers 400 beyond that; an empty list is accepted). A POST that only reads.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async getBuyboxInformation(
    barcodes: readonly string[],
    options: CallOptions = {},
  ): Promise<TrendyolBuyboxInfo[]> {
    parseInput(buyboxBarcodesRule, barcodes, "barcodes");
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
