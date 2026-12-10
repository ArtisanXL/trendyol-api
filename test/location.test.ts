import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TrendyolClient, TrendyolRequestError } from "../src/index.ts";
import {
  createFakeTrendyol,
  type FakeRequest,
  type FakeTrendyol,
  jsonResponse,
} from "../src/testing.ts";

const COUNTRIES = "GET /member/countries";
const TR_CITIES = "GET /member/countries/domestic/TR/cities";
const TR_DISTRICTS = "GET /member/countries/domestic/TR/cities/{cityCode}/districts";
const TR_NEIGHBORHOODS =
  "GET /member/countries/domestic/TR/cities/{cityCode}/districts/{districtCode}/neighborhoods";
const COUNTRY_CITIES = "GET /member/countries/{countryCode}/cities";
const COUNTRY_DISTRICTS = "GET /member/countries/{countryCode}/cities/{cityId}/districts";
const AZ_CITIES = "GET /member/countries/domestic/AZ/cities";
const AZ_DISTRICTS = "GET /member/countries/domestic/AZ/cities/{cityCode}/districts";

let fake: FakeTrendyol;
let client: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol({ sellerId: 123456 });
  client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
});

afterEach(() => fake.assertDone());

const path = (requests: readonly FakeRequest[]) => requests.map((r) => r.url.pathname);
describe("countries", () => {
  it("reads the countries", async () => {
    fake.script(COUNTRIES, jsonResponse([{ id: 1, code: "TR", name: "Türkiye" }]));

    const countries = await client.location.getCountries();

    expect(countries).toEqual([{ id: 1, code: "TR", name: "Türkiye" }]);
    expect(fake.requests[0]?.method).toBe("GET");
    expect(path(fake.requests)).toEqual(["/integration/member/countries"]);
    expect(fake.requests[0]?.url.search).toBe("");
  });

  it("returns an empty list for a null body", async () => {
    fake.script(COUNTRIES, jsonResponse(null));

    expect(await client.location.getCountries()).toEqual([]);
  });
});

describe("Turkey locations", () => {
  it("reads cities, districts and neighborhoods from the TR paths", async () => {
    fake.script(TR_CITIES, jsonResponse([{ id: 100, name: "Adana", code: "1" }]));
    fake.script(TR_DISTRICTS, jsonResponse([{ id: 113, name: "Aladağ", code: "" }]));
    fake.script(
      TR_NEIGHBORHOODS,
      jsonResponse([{ id: 53, name: "Akören Mah", postCode: "01722" }]),
    );

    const cities = await client.location.getTurkeyCities();
    const districts = await client.location.getTurkeyDistricts(100);
    const neighborhoods = await client.location.getTurkeyNeighborhoods(100, 113);

    expect(cities).toEqual([{ id: 100, name: "Adana", code: "1" }]);
    expect(districts).toEqual([{ id: 113, name: "Aladağ", code: "" }]);
    expect(neighborhoods).toEqual([{ id: 53, name: "Akören Mah", postCode: "01722" }]);
    expect(path(fake.requests)).toEqual([
      "/integration/member/countries/domestic/TR/cities",
      "/integration/member/countries/domestic/TR/cities/100/districts",
      "/integration/member/countries/domestic/TR/cities/100/districts/113/neighborhoods",
    ]);
  });

  it("accepts entries without a code or postal code", async () => {
    fake.script(TR_CITIES, jsonResponse([{ id: 1, name: "A" }]));
    fake.script(TR_DISTRICTS, jsonResponse([{ id: 2, name: "B", code: null }]));
    fake.script(TR_NEIGHBORHOODS, jsonResponse([{ id: 3, name: "C", postCode: null }]));

    expect(await client.location.getTurkeyCities()).toEqual([{ id: 1, name: "A" }]);
    expect(await client.location.getTurkeyDistricts(1)).toEqual([{ id: 2, name: "B" }]);
    expect(await client.location.getTurkeyNeighborhoods(1, 2)).toEqual([{ id: 3, name: "C" }]);
  });

  it("rejects codes that are not positive integers before any request", async () => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 60, "34" as never]) {
      await expect(client.location.getTurkeyDistricts(bad)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
      await expect(client.location.getTurkeyNeighborhoods(34, bad)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
      await expect(client.location.getTurkeyNeighborhoods(bad, 34)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(fake.requests).toHaveLength(0);
  });

  it("returns an empty list for an empty result", async () => {
    fake.script(TR_DISTRICTS, jsonResponse([]));
    fake.script(TR_NEIGHBORHOODS, jsonResponse(null));

    expect(await client.location.getTurkeyDistricts(1)).toEqual([]);
    expect(await client.location.getTurkeyNeighborhoods(1, 1)).toEqual([]);
  });
});

describe("other countries", () => {
  it("reads cities and districts by country code", async () => {
    fake.script(
      COUNTRY_CITIES,
      jsonResponse([
        { id: 12262822, name: "Aasmah", primaryName: "Aasmah", secondaryName: "أعسمة" },
      ]),
    );
    fake.script(
      COUNTRY_DISTRICTS,
      jsonResponse([{ id: 12269143, name: "Aasmah", primaryName: null }]),
    );

    const cities = await client.location.getCitiesByCountry("AE");
    const districts = await client.location.getDistrictsByCity("AE", 12262822);

    expect(cities).toEqual([
      { id: 12262822, name: "Aasmah", primaryName: "Aasmah", secondaryName: "أعسمة" },
    ]);
    expect(districts).toEqual([{ id: 12269143, name: "Aasmah" }]);
    expect(path(fake.requests)).toEqual([
      "/integration/member/countries/AE/cities",
      "/integration/member/countries/AE/cities/12262822/districts",
    ]);
  });

  it("validates the country code and city id before any request", async () => {
    for (const code of ["", "ae", "AEE", "A", "A/", "../"]) {
      await expect(client.location.getCitiesByCountry(code)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
      await expect(client.location.getDistrictsByCity(code, 1)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    await expect(client.location.getDistrictsByCity("AE", 0)).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(fake.requests).toHaveLength(0);
  });
});

describe("Azerbaijan locations", () => {
  it("reads cities and districts from the AZ paths", async () => {
    fake.script(AZ_CITIES, jsonResponse([{ id: 200, name: "Abşeron", code: "87" }]));
    fake.script(AZ_DISTRICTS, jsonResponse([{ id: 102005, name: "Aşağı Güzdək", code: "78" }]));

    const cities = await client.location.getAzerbaijanCities();
    const districts = await client.location.getAzerbaijanDistricts(200);

    expect(cities).toEqual([{ id: 200, name: "Abşeron", code: "87" }]);
    expect(districts).toEqual([{ id: 102005, name: "Aşağı Güzdək", code: "78" }]);
    expect(path(fake.requests)).toEqual([
      "/integration/member/countries/domestic/AZ/cities",
      "/integration/member/countries/domestic/AZ/cities/200/districts",
    ]);
  });

  it("rejects an invalid city code before any request", async () => {
    await expect(client.location.getAzerbaijanDistricts(-5)).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(fake.requests).toHaveLength(0);
  });
});
