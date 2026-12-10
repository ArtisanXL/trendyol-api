import * as z from "zod/mini";

// z.object strips unknown keys, so only the fields listed here leave the client.

/** Absent and null both become undefined. */
export function lenient<T extends z.ZodMiniType>(schema: T) {
  return z.pipe(
    z.nullish(schema),
    z.transform((value) => value ?? undefined),
  );
}

function forgivingBy<T>(read: (value: unknown) => T | undefined) {
  return z.optional(z.pipe(z.unknown(), z.transform(read)));
}

/**
 * Like `lenient`, but a value of the wrong type also becomes undefined instead of failing the whole parent.
 * For fields where absence carries meaning, so a malformed value must not be mistaken for any real one.
 */
export const forgivingFinite = forgivingBy((value) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined,
);
export const forgivingBoolean = forgivingBy((value) =>
  typeof value === "boolean" ? value : undefined,
);
export const forgivingString = forgivingBy((value) =>
  typeof value === "string" ? value : undefined,
);

/** A finite number, sent either as a JSON number or as a numeric string. Anything else becomes undefined. */
export const forgivingNumeric = forgivingBy((value) => {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : undefined;
});

/**
 * A list of strings that never fails its parent: absent, null or a non-array becomes an empty array (as in `listOf`),
 * and entries that are not strings are dropped, keeping the rest in order.
 */
export const forgivingStringList = z.pipe(
  forgivingBy((value) =>
    Array.isArray(value)
      ? value.filter((entry): entry is string => typeof entry === "string")
      : undefined,
  ),
  z.transform((value) => value ?? []),
);

/** Ids arrive as numbers or strings depending on the endpoint; they are normalized to strings. */
export const anyId = z.pipe(
  z.union([z.string().check(z.minLength(1)), z.number()]),
  z.transform(String),
);

/** Null and absent both become an empty array. */
export function listOf<T extends z.ZodMiniType>(item: T) {
  return z.pipe(
    z.nullish(z.array(item)),
    z.transform((value) => value ?? []),
  );
}

const Attribute = z.object({
  attributeId: z.optional(z.int()),
  attributeName: z.optional(z.string()),
  attributeValueId: lenient(z.int()),
  attributeValue: z.optional(z.string()),
});

export const TrendyolVariant = z.object({
  variantId: z.optional(z.int()),
  barcode: z.string().check(z.minLength(1)),
  stockCode: lenient(z.string()),
  vatRate: z.number(),
  onSale: z.boolean(),
  archived: z.boolean(),
  locked: z.boolean(),
  blacklisted: z.boolean(),
  price: z.object({ salePrice: z.number(), listPrice: z.number() }),
  stock: z.object({ quantity: z.int() }),
  attributes: z.optional(z.array(Attribute)),
});
export type TrendyolVariant = z.infer<typeof TrendyolVariant>;

export const TrendyolContent = z.object({
  contentId: z.int(),
  productMainId: z.string().check(z.minLength(1)),
  title: z.string(),
  description: lenient(z.string()),
  brand: z.object({ id: z.optional(z.int()), name: z.string() }),
  category: z.object({ id: z.optional(z.int()), name: z.string() }),
  images: z.array(z.object({ url: z.string() })),
  attributes: z.optional(z.array(Attribute)),
  creationDate: z.optional(z.number()),
  lastModifiedDate: z.optional(z.number()),
  variants: z.array(TrendyolVariant),
});
export type TrendyolContent = z.infer<typeof TrendyolContent>;

// Unapproved contents are still in review, so anything but the variant barcode may be absent or null.
export const TrendyolUnapprovedVariant = z.object({
  barcode: z.string().check(z.minLength(1)),
  stockCode: lenient(z.string()),
  vatRate: lenient(z.number()),
  onSale: lenient(z.boolean()),
  archived: lenient(z.boolean()),
  locked: lenient(z.boolean()),
  blacklisted: lenient(z.boolean()),
  price: lenient(z.object({ salePrice: lenient(z.number()), listPrice: lenient(z.number()) })),
  stock: lenient(z.object({ quantity: lenient(z.int()) })),
});
export type TrendyolUnapprovedVariant = z.infer<typeof TrendyolUnapprovedVariant>;

export const TrendyolUnapprovedContent = z.object({
  contentId: lenient(z.int()),
  productMainId: lenient(z.string()),
  title: lenient(z.string()),
  description: lenient(z.string()),
  brand: lenient(z.object({ id: lenient(z.int()), name: lenient(z.string()) })),
  category: lenient(z.object({ id: lenient(z.int()), name: lenient(z.string()) })),
  images: lenient(z.array(z.object({ url: lenient(z.string()) }))),
  creationDate: lenient(z.number()),
  lastModifiedDate: lenient(z.number()),
  variants: z.pipe(
    z.nullish(z.array(TrendyolUnapprovedVariant)),
    z.transform((value) => value ?? []),
  ),
});
export type TrendyolUnapprovedContent = z.infer<typeof TrendyolUnapprovedContent>;

export const TrendyolInventoryVariant = z.object({
  variantId: z.optional(z.int()),
  barcode: z.string().check(z.minLength(1)),
  stockCode: lenient(z.string()),
  quantity: z.int(),
  salePrice: z.number(),
  listPrice: z.number(),
});
export type TrendyolInventoryVariant = z.infer<typeof TrendyolInventoryVariant>;

// One malformed variant must not fail the whole page: it is dropped and counted in `skippedVariants`.
export const TrendyolInventoryItem = z.pipe(
  z.object({
    contentId: z.int(),
    productMainId: z.string().check(z.minLength(1)),
    variants: z.array(z.catch(z.nullable(TrendyolInventoryVariant), null)),
  }),
  z.transform(({ variants, ...item }) => {
    const valid = variants.filter((v): v is TrendyolInventoryVariant => v !== null);
    return { ...item, variants: valid, skippedVariants: variants.length - valid.length };
  }),
);
export type TrendyolInventoryItem = z.infer<typeof TrendyolInventoryItem>;

export const pageEnvelope = {
  totalElements: z.optional(z.int()),
  totalPages: z.optional(z.int()),
  page: z.optional(z.int()),
  size: z.optional(z.int()),
  nextPageToken: lenient(z.string()),
};

export function pagedOf<I extends z.ZodMiniType>(item: I) {
  return z.object({ ...pageEnvelope, content: z.array(item) });
}

/** Like `pagedOf`, but Trendyol's `content: null` for an empty result becomes an empty array. */
export function nullablePagedOf<I extends z.ZodMiniType>(item: I) {
  return z.object({ ...pageEnvelope, content: listOf(item) });
}

export const TrendyolContentPage = pagedOf(TrendyolContent);
export type TrendyolContentPage = z.infer<typeof TrendyolContentPage>;

export const TrendyolUnapprovedContentPage = pagedOf(TrendyolUnapprovedContent);
export type TrendyolUnapprovedContentPage = z.infer<typeof TrendyolUnapprovedContentPage>;

export const TrendyolInventoryPage = pagedOf(TrendyolInventoryItem);
export type TrendyolInventoryPage = z.infer<typeof TrendyolInventoryPage>;

export const TrendyolProductBase = z.object({
  barcode: z.string().check(z.minLength(1)),
  approved: lenient(z.boolean()),
  approvedDate: lenient(z.number()),
  archived: lenient(z.boolean()),
  listingId: lenient(z.string()),
  contentId: lenient(z.int()),
});
export type TrendyolProductBase = z.infer<typeof TrendyolProductBase>;
