import type * as z from "zod/mini";
import type { TrendyolClient } from "./client.ts";
import { callEndpoint, defineEndpoint, json } from "./endpoint.ts";
import { parseInput, pattern, positiveId } from "./input.ts";
import {
  type TrendyolCountry,
  TrendyolCountryList,
  type TrendyolLocalizedLocation,
  TrendyolLocalizedLocationList,
  type TrendyolLocation,
  TrendyolLocationList,
  type TrendyolNeighborhood,
  TrendyolNeighborhoodList,
} from "./location-schemas.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";

const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/;

const read = <const P extends string, Out>(path: P, schema: z.ZodMiniType<Out>) =>
  defineEndpoint({
    method: "GET",
    path,
    kind: "read",
    // Trendyol documents no service group for reference data: the per-endpoint window is intentional.
    pacing: ENDPOINT_PACING,
    response: json(schema),
  });

const COUNTRIES = read("member/countries", TrendyolCountryList);
const TR_CITIES = read("member/countries/domestic/TR/cities", TrendyolLocationList);
const TR_DISTRICTS = read(
  "member/countries/domestic/TR/cities/{cityCode}/districts",
  TrendyolLocationList,
);
const TR_NEIGHBORHOODS = read(
  "member/countries/domestic/TR/cities/{cityCode}/districts/{districtCode}/neighborhoods",
  TrendyolNeighborhoodList,
);
const COUNTRY_CITIES = read("member/countries/{countryCode}/cities", TrendyolLocalizedLocationList);
const COUNTRY_DISTRICTS = read(
  "member/countries/{countryCode}/cities/{cityId}/districts",
  TrendyolLocalizedLocationList,
);
const AZ_CITIES = read("member/countries/domestic/AZ/cities", TrendyolLocationList);
const AZ_DISTRICTS = read(
  "member/countries/domestic/AZ/cities/{cityCode}/districts",
  TrendyolLocationList,
);

const countryCodeRule = pattern(COUNTRY_CODE_PATTERN, "two uppercase letters, like AE");

/** Address reference data (countries, cities, districts, neighborhoods). Public data, no seller specifics. */
export class LocationApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  async getCountries(): Promise<TrendyolCountry[]> {
    return callEndpoint(this.#client, COUNTRIES, {});
  }

  async getTurkeyCities(): Promise<TrendyolLocation[]> {
    return callEndpoint(this.#client, TR_CITIES, {});
  }

  /** `cityCode` is the `id` of an entry from `getTurkeyCities`. */
  async getTurkeyDistricts(cityCode: number): Promise<TrendyolLocation[]> {
    parseInput(positiveId, cityCode, "cityCode");
    return callEndpoint(this.#client, TR_DISTRICTS, { params: { cityCode } });
  }

  /** `cityCode` and `districtCode` are the `id`s of entries from the city and district reads. */
  async getTurkeyNeighborhoods(
    cityCode: number,
    districtCode: number,
  ): Promise<TrendyolNeighborhood[]> {
    parseInput(positiveId, cityCode, "cityCode");
    parseInput(positiveId, districtCode, "districtCode");
    return callEndpoint(this.#client, TR_NEIGHBORHOODS, { params: { cityCode, districtCode } });
  }

  /** Cities of a GULF or CEE country; `countryCode` is the `code` of an entry from `getCountries`. */
  async getCitiesByCountry(countryCode: string): Promise<TrendyolLocalizedLocation[]> {
    parseInput(countryCodeRule, countryCode, "countryCode");
    return callEndpoint(this.#client, COUNTRY_CITIES, { params: { countryCode } });
  }

  async getDistrictsByCity(
    countryCode: string,
    cityId: number,
  ): Promise<TrendyolLocalizedLocation[]> {
    parseInput(countryCodeRule, countryCode, "countryCode");
    parseInput(positiveId, cityId, "cityId");
    return callEndpoint(this.#client, COUNTRY_DISTRICTS, { params: { countryCode, cityId } });
  }

  async getAzerbaijanCities(): Promise<TrendyolLocation[]> {
    return callEndpoint(this.#client, AZ_CITIES, {});
  }

  async getAzerbaijanDistricts(cityCode: number): Promise<TrendyolLocation[]> {
    parseInput(positiveId, cityCode, "cityCode");
    return callEndpoint(this.#client, AZ_DISTRICTS, { params: { cityCode } });
  }
}
