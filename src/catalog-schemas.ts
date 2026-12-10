// Catalogue reference data: brands, categories, category attributes and cargo providers, plus brand creation.
import * as z from "zod/mini";
import { leadingBytes, matchSignature, prefixSignature, type Signature } from "./file-type.ts";
import {
  fail,
  type HeaderLimit,
  list,
  nonEmptyBytes,
  object,
  optional,
  parseInput,
  text,
} from "./input.ts";
import {
  anyId,
  forgivingBoolean,
  forgivingInt,
  forgivingList,
  forgivingString,
  identity,
  isRecord,
  listOf,
  nested,
  pagedOf,
  structural,
} from "./schemas.ts";

// Leniency follows the one rule in schemas.ts: only the record ids (brand, category, attribute, attribute value)
// and the cargo provider code are checked.

const Brand = z.object({
  id: identity(z.int()),
  name: forgivingString,
  luxe: forgivingBoolean,
});
export type TrendyolBrand = z.infer<typeof Brand>;

export const TrendyolBrandList = listOf(Brand);

// Trendyol answers `{ brands: [...] }` with no paging metadata; `brands: null` marks a page past the end.
// The brands are exposed as `content` so the shared page iterator can walk them.
export const TrendyolBrandPage = z.pipe(
  z.object({ brands: structural(listOf(Brand)) }),
  z.transform(({ brands }) => ({ content: brands })),
);
export type TrendyolBrandPage = z.infer<typeof TrendyolBrandPage>;

export interface TrendyolCategory {
  id: number;
  name: string | undefined;
  parentId: number | undefined;
  subCategories: TrendyolCategory[];
}

const Category: z.ZodMiniType<TrendyolCategory, unknown> = z.object({
  id: identity(z.int()),
  name: forgivingString,
  parentId: forgivingInt,
  subCategories: z.lazy(() => forgivingList(Category)),
});

const categoriesOf = (body: unknown) => (isRecord(body) ? body.categories : body);

// The documentation shows a bare array, the live API wraps it in `{ categories }`; both are accepted.
export const TrendyolCategoryTree = z.pipe(z.transform(categoriesOf), listOf(Category));

const CategoryAttribute = z.object({
  allowCustom: forgivingBoolean,
  attribute: nested({ id: identity(z.int()), name: forgivingString }),
  categoryId: forgivingInt,
  required: forgivingBoolean,
  varianter: forgivingBoolean,
  slicer: forgivingBoolean,
  allowMultipleAttributeValues: forgivingBoolean,
});

export const TrendyolCategoryAttributes = z.object({
  id: forgivingInt,
  name: forgivingString,
  displayName: forgivingString,
  categoryAttributes: forgivingList(CategoryAttribute),
});
export type TrendyolCategoryAttributes = z.infer<typeof TrendyolCategoryAttributes>;

export const TrendyolAttributeValuePage = pagedOf(
  z.object({ attributeValueId: identity(z.int()), attributeValue: forgivingString }),
);
export type TrendyolAttributeValuePage = z.infer<typeof TrendyolAttributeValuePage>;

export const TrendyolCargoProviderList = listOf(
  z.object({ code: identity(z.string()), name: forgivingString }),
);
export type TrendyolCargoProvider = z.infer<typeof TrendyolCargoProviderList>[number];

/** `201 { brandId }`; the id is normalized to a string like every id in this client. */
export const TrendyolCreatedBrand = z.object({ brandId: identity(anyId) });
export type TrendyolCreatedBrand = z.infer<typeof TrendyolCreatedBrand>;

/** Documented bounds of the brand logo files. */
export const BRAND_IMAGES_MAX = 3;

export interface CreateBrandInput {
  name: string;
  /** 1 to 3 logo files. */
  images: readonly (Blob | Uint8Array)[];
}

/** The storefront format `createBrand` accepts; see its JSDoc for what stage answered. */
export const BRAND_STOREFRONT: HeaderLimit = {
  pattern: /^[A-Za-z]{2,8}$/,
  expectation: "2 to 8 ASCII letters",
};

const brandRule = object({
  name: text(),
  images: list(nonEmptyBytes, { min: 1, max: BRAND_IMAGES_MAX }),
});

export function parseBrandInput(input: CreateBrandInput) {
  return parseInput(brandRule, input, "input");
}

/** Stage refuses a brand image without an image content type and a file extension; both come from the bytes. */
const IMAGE_TYPES: readonly { signature: Signature; type: string; ext: string }[] = [
  { signature: prefixSignature([0x89, 0x50, 0x4e, 0x47]), type: "image/png", ext: "png" },
  { signature: prefixSignature([0xff, 0xd8, 0xff]), type: "image/jpeg", ext: "jpg" },
  { signature: prefixSignature([0x47, 0x49, 0x46, 0x38]), type: "image/gif", ext: "gif" },
  {
    // "RIFF", a 4-byte size, then "WEBP".
    signature: [
      { at: 0, bytes: [0x52, 0x49, 0x46, 0x46] },
      { at: 8, bytes: [0x57, 0x45, 0x42, 0x50] },
    ],
    type: "image/webp",
    ext: "webp",
  },
];

/**
 * The multipart body of `createBrand`, from an input `parseBrandInput` already checked. Kept apart from the
 * check so the storefront header is checked between the two, as before: input first, then header, then image types.
 */
export async function brandForm({
  name,
  images,
}: ReturnType<typeof parseBrandInput>): Promise<FormData> {
  const form = new FormData();
  form.append("name", name);
  for (const [index, file] of images.entries()) {
    const kind = matchSignature(await leadingBytes(file, IMAGE_TYPES), IMAGE_TYPES);
    if (!kind) fail(`input.images[${index}]`, "must be a PNG, JPEG, GIF or WebP image");
    const blob = new Blob([file as Blob | Uint8Array<ArrayBuffer>], { type: kind.type });
    form.append("images", blob, `image-${index + 1}.${kind.ext}`);
  }
  return form;
}

/** The name of `getBrandsByName`. */
export const brandNameRule = text();
/** The optional name filter of `getCategoryTree`. */
export const categoryNameRule = optional(text());
