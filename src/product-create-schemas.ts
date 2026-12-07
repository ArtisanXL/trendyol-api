import * as z from "zod/mini";
import {
  list,
  nullish,
  object,
  optional,
  parseInput,
  positiveId,
  type Rule,
  string,
  text,
  unknown,
} from "./input.ts";
import { anyId, lenient, listOf } from "./schemas.ts";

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

// getUpdateAudits: every field except the update type stays optional, Trendyol's status and type sets are open.

export const TrendyolUpdateAuditRejectReason = z.object({
  type: lenient(z.string()),
  reason: lenient(z.string()),
  detail: lenient(z.string()),
  parameters: lenient(z.unknown()),
});
export type TrendyolUpdateAuditRejectReason = z.infer<typeof TrendyolUpdateAuditRejectReason>;

export const TrendyolUpdateAuditUpdate = z.object({
  /** `TITLE`, `DESCRIPTION`, `MEDIA`, `ATTRIBUTE` in the docs; kept open. */
  type: lenient(z.string()),
  /** `SUCCESS`, `FAIL` or `RUNNING` in the docs; kept open. */
  status: lenient(z.string()),
  /** Stage sends an ISO-8601 string; the docs do not say. Kept as received. */
  completedDate: lenient(z.union([z.string(), z.number()])),
  rejectReasons: listOf(TrendyolUpdateAuditRejectReason),
});
export type TrendyolUpdateAuditUpdate = z.infer<typeof TrendyolUpdateAuditUpdate>;

export const TrendyolUpdateAudit = z.object({
  barcode: lenient(z.string()),
  contentId: lenient(anyId),
  batchRequestId: lenient(anyId),
  /** Stage sends an ISO-8601 string; kept as received. */
  requestDate: lenient(z.union([z.string(), z.number()])),
  updates: listOf(TrendyolUpdateAuditUpdate),
});
export type TrendyolUpdateAudit = z.infer<typeof TrendyolUpdateAudit>;

export const TrendyolUpdateAuditPage = z.object({
  page: lenient(z.int()),
  size: lenient(z.int()),
  totalPage: lenient(z.int()),
  content: listOf(TrendyolUpdateAudit),
});
export type TrendyolUpdateAuditPage = z.infer<typeof TrendyolUpdateAuditPage>;
