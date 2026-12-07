import * as z from "zod/mini";
import { boolean, list, object, parseInput, text } from "./input.ts";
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

/** `201 { brandId }`; the id is normalized to a string like every id in this client. */
export const TrendyolCreatedBrand = z.object({ brandId: anyId });
export type TrendyolCreatedBrand = z.infer<typeof TrendyolCreatedBrand>;
