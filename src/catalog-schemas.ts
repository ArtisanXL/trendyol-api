import * as z from "zod/mini";
import { lenient, listOf, nullablePagedOf } from "./schemas.ts";

const Brand = z.object({
  id: z.int(),
  name: z.string(),
  luxe: lenient(z.boolean()),
});
export type TrendyolBrand = z.infer<typeof Brand>;

export const TrendyolBrandList = listOf(Brand);

// Trendyol answers `{ brands: [...] }` with no paging metadata; `brands: null` marks a page past the end.
// The brands are exposed as `content` so the shared page iterator can walk them.
export const TrendyolBrandPage = z.pipe(
  z.object({ brands: listOf(Brand) }),
  z.transform(({ brands }) => ({ content: brands })),
);
export type TrendyolBrandPage = z.infer<typeof TrendyolBrandPage>;

export interface TrendyolCategory {
  id: number;
  name: string;
  parentId: number | undefined;
  subCategories: TrendyolCategory[];
}

const Category: z.ZodMiniType<TrendyolCategory, unknown> = z.object({
  id: z.int(),
  name: z.string(),
  parentId: lenient(z.int()),
  subCategories: z.lazy(() => listOf(Category)),
});

// The documentation shows a bare array, the live API wraps it in `{ categories }`; both are accepted.
export const TrendyolCategoryTree = z.union([
  listOf(Category),
  z.pipe(
    z.object({ categories: listOf(Category) }),
    z.transform((value) => value.categories),
  ),
]);

const CategoryAttribute = z.object({
  allowCustom: lenient(z.boolean()),
  attribute: z.object({ id: z.int(), name: lenient(z.string()) }),
  categoryId: lenient(z.int()),
  required: lenient(z.boolean()),
  varianter: lenient(z.boolean()),
  slicer: lenient(z.boolean()),
  allowMultipleAttributeValues: lenient(z.boolean()),
});

export const TrendyolCategoryAttributes = z.object({
  id: lenient(z.int()),
  name: lenient(z.string()),
  displayName: lenient(z.string()),
  categoryAttributes: listOf(CategoryAttribute),
});
export type TrendyolCategoryAttributes = z.infer<typeof TrendyolCategoryAttributes>;
export type TrendyolCategoryAttribute = z.infer<typeof CategoryAttribute>;

export const TrendyolAttributeValuePage = nullablePagedOf(
  z.object({ attributeValueId: z.int(), attributeValue: z.string() }),
);
export type TrendyolAttributeValuePage = z.infer<typeof TrendyolAttributeValuePage>;

export const TrendyolCargoProviderList = listOf(
  z.object({ code: z.string(), name: lenient(z.string()) }),
);
export type TrendyolCargoProvider = z.infer<typeof TrendyolCargoProviderList>[number];
