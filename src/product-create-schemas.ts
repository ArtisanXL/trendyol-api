import * as z from "zod/mini";
import { TrendyolRequestError } from "./errors.ts";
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

function stringField(item: Loose, key: string, max: number, required = false): void {
  const value = item[key];
  if (value === undefined || value === null) {
    if (required) throw new TrendyolRequestError(`\`${key}\` is required`);
    return;
  }
  if (typeof value !== "string") throw new TrendyolRequestError(`\`${key}\` must be a string`);
  if (required && value.trim() === "") {
    throw new TrendyolRequestError(`\`${key}\` must not be empty`);
  }
  if (value.length > max) {
    throw new TrendyolRequestError(`\`${key}\` must be at most ${max} characters`);
  }
}

function arrayField(item: Loose, key: string, max = Number.POSITIVE_INFINITY): void {
  const value = item[key];
  if (value === undefined || value === null) return;
  if (!Array.isArray(value)) throw new TrendyolRequestError(`\`${key}\` must be an array`);
  if (value.length > max) {
    throw new TrendyolRequestError(`\`${key}\` must hold at most ${max} entries`);
  }
}

function contentIdField(item: Loose): void {
  const value = item.contentId;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) {
    throw new TrendyolRequestError("`contentId` must be a positive whole number");
  }
}

/** Checks run on the merged object (typed fields over `extra`), so `extra` cannot bypass a limit. */
function buildItems(
  items: unknown,
  fields: readonly string[],
  check: (item: Loose) => void,
): Loose[] {
  if (!Array.isArray(items)) throw new TrendyolRequestError("`items` must be an array");
  if (items.length > PRODUCT_WRITE_MAX_ITEMS) {
    throw new TrendyolRequestError(
      `\`items\` must hold at most ${PRODUCT_WRITE_MAX_ITEMS} entries`,
    );
  }
  return items.map((raw: unknown, index) => {
    try {
      if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        throw new TrendyolRequestError("Each item must be an object");
      }
      const item = raw as Loose;
      const { extra } = item;
      if (
        extra !== undefined &&
        (typeof extra !== "object" || extra === null || Array.isArray(extra))
      ) {
        throw new TrendyolRequestError("`extra` must be an object");
      }
      const out: Loose = { ...(extra as Loose | undefined) };
      for (const key of fields) if (item[key] !== undefined) out[key] = item[key];
      check(out);
      return out;
    } catch (error) {
      if (error instanceof TrendyolRequestError) {
        throw new TrendyolRequestError(`items[${index}]: ${error.message}`);
      }
      throw error;
    }
  });
}

function checkCreate(item: Loose): void {
  stringField(item, "barcode", PRODUCT_BARCODE_MAX_LENGTH, true);
  stringField(item, "title", PRODUCT_TITLE_MAX_LENGTH);
  stringField(item, "productMainId", PRODUCT_MAIN_ID_MAX_LENGTH);
  stringField(item, "stockCode", STOCK_CODE_MAX_LENGTH);
  stringField(item, "description", DESCRIPTION_MAX_LENGTH);
  stringField(item, "lotNumber", LOT_NUMBER_MAX_LENGTH);
  arrayField(item, "images", PRODUCT_IMAGES_MAX);
  arrayField(item, "attributes");
}

function checkVariant(item: Loose): void {
  stringField(item, "barcode", PRODUCT_BARCODE_MAX_LENGTH, true);
  stringField(item, "stockCode", STOCK_CODE_MAX_LENGTH);
  stringField(item, "lotNumber", LOT_NUMBER_MAX_LENGTH);
}

export const createProductsBody = (items: unknown) => ({
  items: buildItems(items, CREATE_FIELDS, checkCreate),
});

export const updateUnapprovedBody = (items: unknown) => ({
  items: buildItems(items, UNAPPROVED_FIELDS, checkCreate),
});

export const updateContentBody = (items: unknown) => ({
  items: buildItems(items, CONTENT_FIELDS, (item) => {
    contentIdField(item);
    stringField(item, "title", PRODUCT_TITLE_MAX_LENGTH);
    stringField(item, "description", DESCRIPTION_MAX_LENGTH);
    arrayField(item, "images", PRODUCT_IMAGES_MAX);
    arrayField(item, "attributes");
  }),
});

export const updateVariantBody = (items: unknown) => ({
  items: buildItems(items, VARIANT_FIELDS, checkVariant),
});

export const updateDeliveryInfoBody = (items: unknown) => ({
  items: buildItems(items, DELIVERY_FIELDS, (item) => {
    stringField(item, "barcode", PRODUCT_BARCODE_MAX_LENGTH, true);
  }),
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
