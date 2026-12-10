// Location: countries, cities, districts and neighborhoods, and the input rule of a country code.
import * as z from "zod/mini";
import { pattern } from "./input.ts";
import { lenient, listOf } from "./schemas.ts";

export const TrendyolCountry = z.object({
  id: z.int(),
  code: z.string(),
  name: z.string(),
});
export type TrendyolCountry = z.infer<typeof TrendyolCountry>;

/** A Turkish or Azerbaijani city or district. Pass `id`, not `code`, to the child-level endpoints. */
export const TrendyolLocation = z.object({
  id: z.int(),
  name: z.string(),
  code: lenient(z.string()),
});
export type TrendyolLocation = z.infer<typeof TrendyolLocation>;

export const TrendyolNeighborhood = z.object({
  id: z.int(),
  name: z.string(),
  postCode: lenient(z.string()),
});
export type TrendyolNeighborhood = z.infer<typeof TrendyolNeighborhood>;

/** A city or district outside Turkey, with its name in the local script as `secondaryName`. */
export const TrendyolLocalizedLocation = z.object({
  id: z.int(),
  name: z.string(),
  primaryName: lenient(z.string()),
  secondaryName: lenient(z.string()),
});
export type TrendyolLocalizedLocation = z.infer<typeof TrendyolLocalizedLocation>;

export const TrendyolCountryList = listOf(TrendyolCountry);
export const TrendyolLocationList = listOf(TrendyolLocation);
export const TrendyolNeighborhoodList = listOf(TrendyolNeighborhood);
export const TrendyolLocalizedLocationList = listOf(TrendyolLocalizedLocation);

export const countryCodeRule = pattern(/^[A-Z]{2}$/, "two uppercase letters, like AE");
