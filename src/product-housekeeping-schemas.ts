import * as z from "zod/mini";
import { TrendyolRequestError } from "./errors.ts";
import { PRODUCT_BARCODE_MAX_LENGTH, PRODUCT_WRITE_MAX_ITEMS } from "./product-create-schemas.ts";
import { anyId } from "./schemas.ts";

/** Our own conservative cap: the docs state none, and the old regime allowed 100 deletions per request. */
export const DELETE_PRODUCTS_MAX_ITEMS = 100;
/** Our own cap: the docs state none for unlock; it mirrors the other product writes. */
export const UNLOCK_PRODUCTS_MAX_ITEMS = PRODUCT_WRITE_MAX_ITEMS;
/** Documented cap of `archiveProducts`. */
export const ARCHIVE_PRODUCTS_MAX_ITEMS = PRODUCT_WRITE_MAX_ITEMS;
/** Documented bounds of the brand logo files. */
export const BRAND_IMAGES_MAX = 3;

export interface BarcodeItem {
  barcode: string;
}

export interface ArchiveItem {
  barcode: string;
  archived: boolean;
}

function itemsOf(items: unknown, max: number): unknown[] {
  if (!Array.isArray(items)) throw new TrendyolRequestError("`items` must be an array");
  if (items.length === 0) throw new TrendyolRequestError("`items` must not be empty");
  if (items.length > max) {
    throw new TrendyolRequestError(`\`items\` must hold at most ${max} entries`);
  }
  return items;
}

function indexed<T>(index: number, build: () => T): T {
  try {
    return build();
  } catch (error) {
    if (error instanceof TrendyolRequestError) {
      throw new TrendyolRequestError(`items[${index}]: ${error.message}`);
    }
    throw error;
  }
}

function barcodeOf(raw: unknown): string {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new TrendyolRequestError("Each item must be an object");
  }
  const { barcode } = raw as Record<string, unknown>;
  if (typeof barcode !== "string" || barcode.trim() === "") {
    throw new TrendyolRequestError("`barcode` must be a non-empty string");
  }
  if (barcode.length > PRODUCT_BARCODE_MAX_LENGTH) {
    throw new TrendyolRequestError(
      `\`barcode\` must be at most ${PRODUCT_BARCODE_MAX_LENGTH} characters`,
    );
  }
  return barcode;
}

export function barcodeItemsBody(items: unknown, max: number) {
  return {
    items: itemsOf(items, max).map((raw, index) =>
      indexed(index, () => ({ barcode: barcodeOf(raw) })),
    ),
  };
}

export function archiveBody(items: unknown) {
  return {
    items: itemsOf(items, ARCHIVE_PRODUCTS_MAX_ITEMS).map((raw, index) =>
      indexed(index, () => {
        const barcode = barcodeOf(raw);
        const { archived } = raw as Record<string, unknown>;
        if (typeof archived !== "boolean") {
          throw new TrendyolRequestError("`archived` must be a boolean");
        }
        return { barcode, archived };
      }),
    ),
  };
}

/** `201 { brandId }`; the id is normalized to a string like every id in this client. */
export const TrendyolCreatedBrand = z.object({ brandId: anyId });
export type TrendyolCreatedBrand = z.infer<typeof TrendyolCreatedBrand>;
