// Product: the read shapes (approved and unapproved content, inventory, product base, buybox, update audits)
// and the input rules and body builders of every product write.
import * as z from "zod/mini";
import {
  boolean,
  finite,
  integer,
  list,
  nullish,
  object,
  optional,
  parseInput,
  positiveId,
  type Rule,
  refine,
  string,
  text,
  unknown,
} from "./input.ts";
import {
  forgivingBoolean,
  forgivingDate,
  forgivingId,
  forgivingInt,
  forgivingList,
  forgivingNumber,
  forgivingString,
  identity,
  listOf,
  nested,
  opaque,
  pagedOf,
  structural,
} from "./schemas.ts";

// --- reads -------------------------------------------------------------------

// Leniency follows the one rule in schemas.ts: only a content's `contentId` and `productMainId` and a variant's
// `barcode` are checked (an unapproved product: the variant `barcode` only); every other field is forgiving.

const nonEmptyString = () => z.string().check(z.minLength(1));

const Attribute = z.object({
  attributeId: z.optional(forgivingInt),
  attributeName: z.optional(forgivingString),
  attributeValueId: forgivingInt,
  attributeValue: z.optional(forgivingString),
});

const Reference = nested({ id: z.optional(forgivingInt), name: forgivingString });

export const TrendyolVariant = z.object({
  variantId: z.optional(forgivingInt),
  barcode: identity(nonEmptyString()),
  stockCode: forgivingString,
  vatRate: forgivingNumber,
  onSale: forgivingBoolean,
  archived: forgivingBoolean,
  locked: forgivingBoolean,
  blacklisted: forgivingBoolean,
  price: nested({ salePrice: forgivingNumber, listPrice: forgivingNumber }),
  stock: nested({ quantity: forgivingInt }),
  attributes: forgivingList(Attribute),
});
export type TrendyolVariant = z.infer<typeof TrendyolVariant>;

export const TrendyolContent = z.object({
  contentId: identity(z.int()),
  productMainId: identity(nonEmptyString()),
  title: forgivingString,
  description: forgivingString,
  brand: Reference,
  category: Reference,
  images: forgivingList(z.object({ url: forgivingString })),
  attributes: forgivingList(Attribute),
  creationDate: z.optional(forgivingInt),
  lastModifiedDate: z.optional(forgivingInt),
  variants: forgivingList(TrendyolVariant),
});
export type TrendyolContent = z.infer<typeof TrendyolContent>;

// Unapproved contents are still in review, so only the variant barcode is checked.
export const TrendyolUnapprovedVariant = z.object({
  barcode: identity(nonEmptyString()),
  stockCode: forgivingString,
  vatRate: forgivingNumber,
  onSale: forgivingBoolean,
  archived: forgivingBoolean,
  locked: forgivingBoolean,
  blacklisted: forgivingBoolean,
  price: nested({ salePrice: forgivingNumber, listPrice: forgivingNumber }),
  stock: nested({ quantity: forgivingInt }),
});
export type TrendyolUnapprovedVariant = z.infer<typeof TrendyolUnapprovedVariant>;

export const TrendyolUnapprovedContent = z.object({
  contentId: forgivingInt,
  productMainId: forgivingString,
  title: forgivingString,
  description: forgivingString,
  brand: nested({ id: forgivingInt, name: forgivingString }),
  category: nested({ id: forgivingInt, name: forgivingString }),
  images: forgivingList(z.object({ url: forgivingString })),
  creationDate: forgivingInt,
  lastModifiedDate: forgivingInt,
  variants: forgivingList(TrendyolUnapprovedVariant),
});
export type TrendyolUnapprovedContent = z.infer<typeof TrendyolUnapprovedContent>;

export const TrendyolInventoryVariant = z.object({
  variantId: z.optional(forgivingInt),
  barcode: identity(nonEmptyString()),
  stockCode: forgivingString,
  quantity: forgivingInt,
  salePrice: forgivingNumber,
  listPrice: forgivingNumber,
});
export type TrendyolInventoryVariant = z.infer<typeof TrendyolInventoryVariant>;

// The one documented exception to the leniency rule (ADR-0003): a variant that is not an object or has no usable
// barcode does not fail the page; it is dropped and counted in `skippedVariants`.
export const TrendyolInventoryItem = z.pipe(
  z.object({
    contentId: identity(z.int()),
    productMainId: identity(nonEmptyString()),
    variants: forgivingList(z.catch(z.nullable(TrendyolInventoryVariant), null)),
  }),
  z.transform(({ variants, ...item }) => {
    const valid = variants.filter((v): v is TrendyolInventoryVariant => v !== null);
    return { ...item, variants: valid, skippedVariants: variants.length - valid.length };
  }),
);
export type TrendyolInventoryItem = z.infer<typeof TrendyolInventoryItem>;

export const TrendyolContentPage = pagedOf(TrendyolContent);
export type TrendyolContentPage = z.infer<typeof TrendyolContentPage>;

export const TrendyolUnapprovedContentPage = pagedOf(TrendyolUnapprovedContent);
export type TrendyolUnapprovedContentPage = z.infer<typeof TrendyolUnapprovedContentPage>;

export const TrendyolInventoryPage = pagedOf(TrendyolInventoryItem);
export type TrendyolInventoryPage = z.infer<typeof TrendyolInventoryPage>;

export const TrendyolProductBase = z.object({
  barcode: identity(nonEmptyString()),
  approved: forgivingBoolean,
  approvedDate: forgivingInt,
  archived: forgivingBoolean,
  listingId: forgivingString,
  contentId: forgivingInt,
});
export type TrendyolProductBase = z.infer<typeof TrendyolProductBase>;

export const TrendyolBuyboxInfo = z.object({
  barcode: identity(nonEmptyString()),
  buyboxOrder: forgivingNumber,
  buyboxPrice: forgivingNumber,
  hasMultipleSeller: forgivingBoolean,
});
export type TrendyolBuyboxInfo = z.infer<typeof TrendyolBuyboxInfo>;

export const TrendyolBuyboxResponse = z.object({ buyboxInfo: forgivingList(TrendyolBuyboxInfo) });

// --- writes ------------------------------------------------------------------

/** Documented cap on `items[]` of every product write body. */
export const PRODUCT_WRITE_MAX_ITEMS = 1000;
export const PRODUCT_TITLE_MAX_LENGTH = 100;
export const PRODUCT_BARCODE_MAX_LENGTH = 40;
export const PRODUCT_IMAGES_MAX = 8;
const PRODUCT_MAIN_ID_MAX_LENGTH = 40;
const STOCK_CODE_MAX_LENGTH = 100;
const DESCRIPTION_MAX_LENGTH = 30_000;
const LOT_NUMBER_MAX_LENGTH = 100;

export interface ProductImage {
  url: string;
  [field: string]: unknown;
}

/** Give `attributeValueIds` for a listed value or `attributeValue` for a free-text one (the docs are ambiguous; other keys pass through). */
export interface ProductAttribute {
  attributeId: number;
  attributeValueIds?: number[];
  attributeValue?: string;
  [field: string]: unknown;
}

export interface ProductDeliveryOption {
  deliveryDuration?: number;
  /** `SAME_DAY_SHIPPING` or `FAST_DELIVERY`. */
  fastDeliveryType?: string;
  [field: string]: unknown;
}

/** Fields of the typed core of an item; `extra` carries keys Trendyol accepts but this client does not model. */
interface WithExtra {
  /** Merged into the item as is. Typed fields win on a clash. */
  extra?: Record<string, unknown>;
}

export interface CreateProductItem extends WithExtra {
  /** At most 40 characters. */
  barcode: string;
  /** At most 100 characters. */
  title: string;
  /** At most 40 characters. */
  productMainId: string;
  brandId: number;
  categoryId: number;
  quantity: number;
  /** At most 100 characters. The reference marks it required, the guide optional; stage accepted a create without it. */
  stockCode?: string;
  dimensionalWeight?: number;
  /** HTML, at most 30,000 characters. */
  description: string;
  listPrice: number;
  salePrice: number;
  vatRate: number;
  /** At most 8. */
  images: ProductImage[];
  attributes: ProductAttribute[];
  deliveryOption?: ProductDeliveryOption;
  /** At most 100 characters; `null` clears it. */
  lotNumber?: string | null;
  shipmentAddressId?: number;
  returningAddressId?: number;
}

/**
 * `null` deletes the stored value of a field. Stage treats this call as a full replace, so send the whole
 * product: an omitted field is not reliably kept (it may come back null or fail the item), and `title`,
 * `productMainId`, `categoryId`, `vatRate` and `attributes` (even `[]`) are needed in practice.
 */
export interface UpdateUnapprovedProductItem extends WithExtra {
  barcode: string;
  title?: string | null;
  description?: string | null;
  productMainId?: string | null;
  brandId?: number | null;
  categoryId?: number | null;
  stockCode?: string | null;
  dimensionalWeight?: number | null;
  vatRate?: number | null;
  deliveryOption?: ProductDeliveryOption | null;
  /** `ENABLED`, `DISABLED` or `null`. */
  locationBasedDelivery?: string | null;
  lotNumber?: string | null;
  shipmentAddressId?: number | null;
  returningAddressId?: number | null;
  images?: ProductImage[] | null;
  attributes?: ProductAttribute[] | null;
}

export interface UpdateContentItem extends WithExtra {
  contentId: number;
  title?: string;
  description?: string;
  /** At most 8. */
  images?: ProductImage[];
  /** Send every attribute when any of them changes. */
  attributes?: ProductAttribute[];
}

export interface UpdateVariantItem extends WithExtra {
  barcode: string;
  stockCode?: string;
  vatRate?: number;
  shipmentAddressId?: number;
  returningAddressId?: number;
  dimensionalWeight?: number;
  lotNumber?: string | null;
  /** `ENABLED` or `DISABLED`. */
  locationBasedDelivery?: string | null;
}

export interface UpdateDeliveryInfoItem extends WithExtra {
  barcode: string;
  /** Plural key, unlike create and unapproved update. */
  deliveryOptions: ProductDeliveryOption;
}

const CREATE_FIELDS = [
  "barcode",
  "title",
  "productMainId",
  "brandId",
  "categoryId",
  "quantity",
  "stockCode",
  "dimensionalWeight",
  "description",
  "listPrice",
  "salePrice",
  "vatRate",
  "images",
  "attributes",
  "deliveryOption",
  "lotNumber",
  "shipmentAddressId",
  "returningAddressId",
] as const;

const UNAPPROVED_FIELDS = [
  "barcode",
  "title",
  "description",
  "productMainId",
  "brandId",
  "categoryId",
  "stockCode",
  "dimensionalWeight",
  "vatRate",
  "deliveryOption",
  "locationBasedDelivery",
  "lotNumber",
  "shipmentAddressId",
  "returningAddressId",
  "images",
  "attributes",
] as const;

const CONTENT_FIELDS = ["contentId", "title", "description", "images", "attributes"] as const;

const VARIANT_FIELDS = [
  "barcode",
  "stockCode",
  "vatRate",
  "shipmentAddressId",
  "returningAddressId",
  "dimensionalWeight",
  "lotNumber",
  "locationBasedDelivery",
] as const;

const DELIVERY_FIELDS = ["barcode", "deliveryOptions"] as const;

type Loose = Record<string, unknown>;

/** A string field, absent when `undefined` or `null`, with an optional length cap. */
const optionalString = (max: number) => nullish(string({ max }));
const optionalArray = (max = Number.POSITIVE_INFINITY) => nullish(list(unknown, { max }));

const createShape = {
  barcode: text({ max: PRODUCT_BARCODE_MAX_LENGTH }),
  title: optionalString(PRODUCT_TITLE_MAX_LENGTH),
  productMainId: optionalString(PRODUCT_MAIN_ID_MAX_LENGTH),
  stockCode: optionalString(STOCK_CODE_MAX_LENGTH),
  description: optionalString(DESCRIPTION_MAX_LENGTH),
  lotNumber: optionalString(LOT_NUMBER_MAX_LENGTH),
  images: optionalArray(PRODUCT_IMAGES_MAX),
  attributes: optionalArray(),
};
const variantShape = {
  barcode: text({ max: PRODUCT_BARCODE_MAX_LENGTH }),
  stockCode: optionalString(STOCK_CODE_MAX_LENGTH),
  lotNumber: optionalString(LOT_NUMBER_MAX_LENGTH),
};
const contentShape = {
  contentId: positiveId,
  title: optionalString(PRODUCT_TITLE_MAX_LENGTH),
  description: optionalString(DESCRIPTION_MAX_LENGTH),
  images: optionalArray(PRODUCT_IMAGES_MAX),
  attributes: optionalArray(),
};
const deliveryShape = { barcode: text({ max: PRODUCT_BARCODE_MAX_LENGTH }) };

/**
 * An item is the typed fields laid over `extra`, and the limits are checked on that merged object, so
 * `extra` cannot bypass one. Keys outside `shape` pass through untouched.
 */
const productItem =
  (fields: readonly string[], shape: Record<string, Rule<unknown>>): Rule<Loose> =>
  (value, path) => {
    const { extra } = parseInput(
      object({ extra: optional(object({}, { keep: true })) }, { keep: true }),
      value,
      path,
    );
    const item = value as Loose;
    const merged: Loose = { ...extra };
    for (const key of fields) if (item[key] !== undefined) merged[key] = item[key];
    return object(shape, { keep: true })(merged, path);
  };

const productItems = (fields: readonly string[], shape: Record<string, Rule<unknown>>) =>
  list(productItem(fields, shape), { max: PRODUCT_WRITE_MAX_ITEMS });

const buildItems = (
  items: unknown,
  fields: readonly string[],
  shape: Record<string, Rule<unknown>>,
): Loose[] => parseInput(productItems(fields, shape), items, "items");

export const createProductsBody = (items: unknown) => ({
  items: buildItems(items, CREATE_FIELDS, createShape),
});

export const updateUnapprovedBody = (items: unknown) => ({
  items: buildItems(items, UNAPPROVED_FIELDS, createShape),
});

export const updateContentBody = (items: unknown) => ({
  items: buildItems(items, CONTENT_FIELDS, contentShape),
});

export const updateVariantBody = (items: unknown) => ({
  items: buildItems(items, VARIANT_FIELDS, variantShape),
});

export const updateDeliveryInfoBody = (items: unknown) => ({
  items: buildItems(items, DELIVERY_FIELDS, deliveryShape),
});

// getUpdateAudits: audit rows have no key of their own, so every field is forgiving; Trendyol's status and type
// sets are open.

export const TrendyolUpdateAuditRejectReason = z.object({
  type: forgivingString,
  reason: forgivingString,
  detail: forgivingString,
  parameters: opaque,
});
export type TrendyolUpdateAuditRejectReason = z.infer<typeof TrendyolUpdateAuditRejectReason>;

export const TrendyolUpdateAuditUpdate = z.object({
  /** `TITLE`, `DESCRIPTION`, `MEDIA`, `ATTRIBUTE` in the docs; kept open. */
  type: forgivingString,
  /** `SUCCESS`, `FAIL` or `RUNNING` in the docs; kept open. */
  status: forgivingString,
  /** Stage sends an ISO-8601 string; the docs do not say. Kept as received. */
  completedDate: forgivingDate,
  rejectReasons: forgivingList(TrendyolUpdateAuditRejectReason),
});
export type TrendyolUpdateAuditUpdate = z.infer<typeof TrendyolUpdateAuditUpdate>;

export const TrendyolUpdateAudit = z.object({
  barcode: forgivingId,
  contentId: forgivingId,
  batchRequestId: forgivingId,
  /** Stage sends an ISO-8601 string; kept as received. */
  requestDate: forgivingDate,
  updates: forgivingList(TrendyolUpdateAuditUpdate),
});
export type TrendyolUpdateAudit = z.infer<typeof TrendyolUpdateAudit>;

/** `content` is structural like every page content; the page counters are forgiving (#63). */
export const TrendyolUpdateAuditPage = z.object({
  page: forgivingInt,
  size: forgivingInt,
  totalPage: forgivingInt,
  content: structural(listOf(TrendyolUpdateAudit)),
});
export type TrendyolUpdateAuditPage = z.infer<typeof TrendyolUpdateAuditPage>;

/** Our own conservative cap: the docs state none, and the old regime allowed 100 deletions per request. */
export const DELETE_PRODUCTS_MAX_ITEMS = 100;
/** Our own cap: the docs state none for unlock; it mirrors the other product writes. */
export const UNLOCK_PRODUCTS_MAX_ITEMS = PRODUCT_WRITE_MAX_ITEMS;
/** Documented cap of `archiveProducts`. */
export const ARCHIVE_PRODUCTS_MAX_ITEMS = PRODUCT_WRITE_MAX_ITEMS;

export interface BarcodeItem {
  barcode: string;
}

export interface ArchiveItem {
  barcode: string;
  archived: boolean;
}

const barcodeItem = object({ barcode: text({ max: PRODUCT_BARCODE_MAX_LENGTH }) });
const archiveItem = object({
  barcode: text({ max: PRODUCT_BARCODE_MAX_LENGTH }),
  archived: boolean,
});

export function barcodeItemsBody(items: unknown, max: number) {
  return { items: parseInput(list(barcodeItem, { min: 1, max }), items, "items") };
}

export function archiveBody(items: unknown) {
  return {
    items: parseInput(
      list(archiveItem, { min: 1, max: ARCHIVE_PRODUCTS_MAX_ITEMS }),
      items,
      "items",
    ),
  };
}

/** Documented stock cap of one product (see `docs/endpoints.md`). */
export const PRICE_INVENTORY_MAX_QUANTITY = 20_000;

/** One stock/price change. Send only the fields you want to change. */
export interface PriceAndInventoryItem {
  barcode: string;
  /** Whole units, at most 20,000. */
  quantity?: number;
  salePrice?: number;
  listPrice?: number;
}

const barcodeRule = text();

/** A barcode used as a path segment: not `.` or `..`. */
export const plainBarcode = refine(barcodeRule, (value) =>
  value === "." || value === ".." ? "must be a plain barcode" : undefined,
);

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
export function priceAndInventoryBody(items: readonly PriceAndInventoryItem[]) {
  return { items: parseInput(priceAndInventoryRule, items, "items") };
}

/** Documented cap of `getBuyboxInformation` (Trendyol answers 400 beyond it). */
export const BUYBOX_MAX_BARCODES = 10;

export const buyboxBarcodesRule = list(barcodeRule, { max: BUYBOX_MAX_BARCODES });

/** The paging options of `getUpdateAudits`. */
export const updateAuditsPagingRule = object({
  page: optional(integer({ min: 0 })),
  size: optional(integer({ min: 0 })),
});
