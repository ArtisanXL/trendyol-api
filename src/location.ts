import type * as z from "zod/mini";
import type { TrendyolClient } from "./client.ts";
import { TrendyolMalformedResponseError, TrendyolRequestError } from "./errors.ts";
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

const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/;

function assertPositiveInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new TrendyolRequestError(`\`${name}\` must be a positive integer`);
  }
}

function assertCountryCode(value: string): void {
  if (!COUNTRY_CODE_PATTERN.test(value)) {
    throw new TrendyolRequestError("`countryCode` must be two uppercase letters, like AE");
  }
}

/** Address reference data (countries, cities, districts, neighborhoods). Public data, no seller specifics. */
export class LocationApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  async getCountries(): Promise<TrendyolCountry[]> {
    return this.#list("member/countries", TrendyolCountryList);
  }

  async getTurkeyCities(): Promise<TrendyolLocation[]> {
    return this.#list("member/countries/domestic/TR/cities", TrendyolLocationList);
  }

  /** `cityCode` is the `id` of an entry from `getTurkeyCities`. */
  async getTurkeyDistricts(cityCode: number): Promise<TrendyolLocation[]> {
    assertPositiveInteger(cityCode, "cityCode");
    return this.#list(
      `member/countries/domestic/TR/cities/${cityCode}/districts`,
      TrendyolLocationList,
    );
  }

  /** `cityCode` and `districtCode` are the `id`s of entries from the city and district reads. */
  async getTurkeyNeighborhoods(
    cityCode: number,
    districtCode: number,
  ): Promise<TrendyolNeighborhood[]> {
    assertPositiveInteger(cityCode, "cityCode");
    assertPositiveInteger(districtCode, "districtCode");
    return this.#list(
      `member/countries/domestic/TR/cities/${cityCode}/districts/${districtCode}/neighborhoods`,
      TrendyolNeighborhoodList,
    );
  }

  /** Cities of a GULF or CEE country; `countryCode` is the `code` of an entry from `getCountries`. */
  async getCitiesByCountry(countryCode: string): Promise<TrendyolLocalizedLocation[]> {
    assertCountryCode(countryCode);
    return this.#list(`member/countries/${countryCode}/cities`, TrendyolLocalizedLocationList);
  }

  async getDistrictsByCity(
    countryCode: string,
    cityId: number,
  ): Promise<TrendyolLocalizedLocation[]> {
    assertCountryCode(countryCode);
    assertPositiveInteger(cityId, "cityId");
    return this.#list(
      `member/countries/${countryCode}/cities/${cityId}/districts`,
      TrendyolLocalizedLocationList,
    );
  }

  async getAzerbaijanCities(): Promise<TrendyolLocation[]> {
    return this.#list("member/countries/domestic/AZ/cities", TrendyolLocationList);
  }

  async getAzerbaijanDistricts(cityCode: number): Promise<TrendyolLocation[]> {
    assertPositiveInteger(cityCode, "cityCode");
    return this.#list(
      `member/countries/domestic/AZ/cities/${cityCode}/districts`,
      TrendyolLocationList,
    );
  }

  async #list<S extends z.ZodMiniType>(path: string, schema: S): Promise<z.output<S>> {
    const parsed = schema.safeParse(await this.#client.get(path));
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }
}
