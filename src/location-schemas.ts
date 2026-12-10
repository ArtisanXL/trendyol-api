// Location: countries, cities, districts and neighborhoods, and the input rule of a country code.
import * as z from "zod/mini";
import { pattern } from "./input.ts";
import { forgivingString, identity, listOf } from "./schemas.ts";

// Leniency follows the one rule in schemas.ts: only `id` is checked.

export const TrendyolCountry = z.object({
  id: identity(z.int()),
  code: forgivingString,
  name: forgivingString,
});
export type TrendyolCountry = z.infer<typeof TrendyolCountry>;

/** A Turkish or Azerbaijani city or district. Pass `id`, not `code`, to the child-level endpoints. */
export const TrendyolLocation = z.object({
  id: identity(z.int()),
  name: forgivingString,
  code: forgivingString,
});
export type TrendyolLocation = z.infer<typeof TrendyolLocation>;

export const TrendyolNeighborhood = z.object({
  id: identity(z.int()),
  name: forgivingString,
  postCode: forgivingString,
});
export type TrendyolNeighborhood = z.infer<typeof TrendyolNeighborhood>;

/** A city or district outside Turkey, with its name in the local script as `secondaryName`. */
export const TrendyolLocalizedLocation = z.object({
  id: identity(z.int()),
  name: forgivingString,
  primaryName: forgivingString,
  secondaryName: forgivingString,
});
export type TrendyolLocalizedLocation = z.infer<typeof TrendyolLocalizedLocation>;

export const TrendyolCountryList = listOf(TrendyolCountry);
export const TrendyolLocationList = listOf(TrendyolLocation);
export const TrendyolNeighborhoodList = listOf(TrendyolNeighborhood);
export const TrendyolLocalizedLocationList = listOf(TrendyolLocalizedLocation);

export const countryCodeRule = pattern(/^[A-Z]{2}$/, "two uppercase letters, like AE");
