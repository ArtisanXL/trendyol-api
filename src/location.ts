import type * as z from "zod/mini";
import type { CallOptions } from "./call-options.ts";
import type { TrendyolClient } from "./client.ts";
import { callEndpoint, defineEndpoint, json } from "./endpoint.ts";
import { parseInput, positiveId } from "./input.ts";
import {
  countryCodeRule,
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

const read = <const P extends string, Out>(path: P, schema: z.ZodMiniType<Out>) =>
  defineEndpoint({
    method: "GET",
    path,
    kind: "read",
    // Trendyol documents no service group for reference data: the per-endpoint window is intentional.
    pacing: ENDPOINT_PACING,
    response: json(schema),
  });

/** @internal See `MODULE_ENDPOINTS` in endpoint-registry.ts. */
export const LOCATION_ENDPOINTS = {
  getCountries: read("member/countries", TrendyolCountryList),
  getTurkeyCities: read("member/countries/domestic/TR/cities", TrendyolLocationList),
  getTurkeyDistricts: read(
    "member/countries/domestic/TR/cities/{cityCode}/districts",
    TrendyolLocationList,
  ),
  getTurkeyNeighborhoods: read(
    "member/countries/domestic/TR/cities/{cityCode}/districts/{districtCode}/neighborhoods",
    TrendyolNeighborhoodList,
  ),
  getCitiesByCountry: read("member/countries/{countryCode}/cities", TrendyolLocalizedLocationList),
  getDistrictsByCity: read(
    "member/countries/{countryCode}/cities/{cityId}/districts",
    TrendyolLocalizedLocationList,
  ),
  getAzerbaijanCities: read("member/countries/domestic/AZ/cities", TrendyolLocationList),
  getAzerbaijanDistricts: read(
    "member/countries/domestic/AZ/cities/{cityCode}/districts",
    TrendyolLocationList,
  ),
} as const;

/** Address reference data (countries, cities, districts, neighborhoods). Public data, no seller specifics. */
export class LocationApi {
  readonly #client: TrendyolClient;

  /** Built by `TrendyolClient`; use `client.location`. @internal */
  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  async getCountries(options: CallOptions = {}): Promise<TrendyolCountry[]> {
    return callEndpoint(this.#client, LOCATION_ENDPOINTS.getCountries, {}, options);
  }

  async getTurkeyCities(options: CallOptions = {}): Promise<TrendyolLocation[]> {
    return callEndpoint(this.#client, LOCATION_ENDPOINTS.getTurkeyCities, {}, options);
  }

  /** `cityCode` is the `id` of an entry from `getTurkeyCities`. */
  async getTurkeyDistricts(
    cityCode: number,
    options: CallOptions = {},
  ): Promise<TrendyolLocation[]> {
    parseInput(positiveId, cityCode, "cityCode");
    return callEndpoint(
      this.#client,
      LOCATION_ENDPOINTS.getTurkeyDistricts,
      { params: { cityCode } },
      options,
    );
  }

  /** `cityCode` and `districtCode` are the `id`s of entries from the city and district reads. */
  async getTurkeyNeighborhoods(
    cityCode: number,
    districtCode: number,
    options: CallOptions = {},
  ): Promise<TrendyolNeighborhood[]> {
    parseInput(positiveId, cityCode, "cityCode");
    parseInput(positiveId, districtCode, "districtCode");
    return callEndpoint(
      this.#client,
      LOCATION_ENDPOINTS.getTurkeyNeighborhoods,
      { params: { cityCode, districtCode } },
      options,
    );
  }

  /** Cities of a GULF or CEE country; `countryCode` is the `code` of an entry from `getCountries`. */
  async getCitiesByCountry(
    countryCode: string,
    options: CallOptions = {},
  ): Promise<TrendyolLocalizedLocation[]> {
    parseInput(countryCodeRule, countryCode, "countryCode");
    return callEndpoint(
      this.#client,
      LOCATION_ENDPOINTS.getCitiesByCountry,
      { params: { countryCode } },
      options,
    );
  }

  async getDistrictsByCity(
    countryCode: string,
    cityId: number,
    options: CallOptions = {},
  ): Promise<TrendyolLocalizedLocation[]> {
    parseInput(countryCodeRule, countryCode, "countryCode");
    parseInput(positiveId, cityId, "cityId");
    return callEndpoint(
      this.#client,
      LOCATION_ENDPOINTS.getDistrictsByCity,
      { params: { countryCode, cityId } },
      options,
    );
  }

  async getAzerbaijanCities(options: CallOptions = {}): Promise<TrendyolLocation[]> {
    return callEndpoint(this.#client, LOCATION_ENDPOINTS.getAzerbaijanCities, {}, options);
  }

  async getAzerbaijanDistricts(
    cityCode: number,
    options: CallOptions = {},
  ): Promise<TrendyolLocation[]> {
    parseInput(positiveId, cityCode, "cityCode");
    return callEndpoint(
      this.#client,
      LOCATION_ENDPOINTS.getAzerbaijanDistricts,
      { params: { cityCode } },
      options,
    );
  }
}
