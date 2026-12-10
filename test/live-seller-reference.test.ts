import { describe, expect, it } from "vitest";
import { TrendyolClient } from "../src/index.ts";
import { azerbaijanCityCaptures } from "../src/testing/captures/location-az-cities.ts";
import { azerbaijanDistrictCaptures } from "../src/testing/captures/location-az-districts.ts";
import { countryCaptures } from "../src/testing/captures/location-countries.ts";
import { countryCityCaptures } from "../src/testing/captures/location-country-cities.ts";
import { countryDistrictCaptures } from "../src/testing/captures/location-country-districts.ts";
import { turkeyCityCaptures } from "../src/testing/captures/location-tr-cities.ts";
import { turkeyDistrictCaptures } from "../src/testing/captures/location-tr-districts.ts";
import { turkeyNeighborhoodCaptures } from "../src/testing/captures/location-tr-neighborhoods.ts";
import { sellerAddressCaptures } from "../src/testing/captures/seller-addresses.ts";
import { webhookCaptures } from "../src/testing/captures/seller-webhooks.ts";

// Sanitized captures of real responses (scripts/capture-fixtures.mjs): the schemas must accept what
// Trendyol really sends, and the reference lists must keep their real names.

function clientServing(body: unknown) {
  return new TrendyolClient({
    sellerId: 1111,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    fetch: async () => new Response(JSON.stringify(body)),
  });
}

/** The first page of the first capture: these reference reads are captured once, unpaged. */
const only = <Page>(captures: { pages: Page[] }[] | undefined): NonNullable<Page> | never[] =>
  captures?.[0]?.pages[0] ?? [];

describe("captured seller addresses", () => {
  const [capture] = sellerAddressCaptures;
  const raw = capture?.pages[0];

  it("parses every address and keeps only ids and flags", async () => {
    const result = await clientServing(raw).seller.getAddresses();

    expect(result.supplierAddresses).toHaveLength(raw?.supplierAddresses?.length ?? -1);
    expect(result.supplierAddresses.length).toBeGreaterThan(0);
    expect(result.defaultShipmentAddress?.isShipmentAddress).toBe(true);
    expect(result.defaultInvoiceAddress?.isInvoiceAddress).toBe(true);
    expect(result.defaultReturningAddress?.present).toBe(true);
    for (const address of result.supplierAddresses) {
      expect(Object.keys(address).sort()).toEqual(
        [
          "addressType",
          "id",
          "isDefault",
          "isInvoiceAddress",
          "isReturningAddress",
          "isShipmentAddress",
        ].sort(),
      );
    }
  });
});

describe("captured webhooks", () => {
  it("parses the capture, which was empty for the capturing account", async () => {
    const body = only(webhookCaptures);

    expect(await clientServing(body).seller.getWebhooks()).toHaveLength(body.length);
  });
});

describe("captured location reference data", () => {
  it("parses the countries and keeps real codes and names", async () => {
    const body = only(countryCaptures);
    const countries = await clientServing(body).location.getCountries();

    expect(countries).toHaveLength(body.length);
    expect(countries.length).toBeGreaterThan(100);
    expect(countries).toContainEqual(expect.objectContaining({ code: "TR" }));
    expect(countries.every((c) => c.name !== "X" && c.id > 0)).toBe(true);
  });

  it("parses Turkey cities, districts and neighborhoods with real names", async () => {
    const cities = only(turkeyCityCaptures);
    const districts = only(turkeyDistrictCaptures);
    const neighborhoods = only(turkeyNeighborhoodCaptures);

    const parsedCities = await clientServing(cities).location.getTurkeyCities();
    const parsedDistricts = await clientServing(districts).location.getTurkeyDistricts(1);
    const parsedNeighborhoods = await clientServing(neighborhoods).location.getTurkeyNeighborhoods(
      1,
      1,
    );

    expect(parsedCities).toHaveLength(cities.length);
    expect(parsedCities.length).toBeGreaterThan(70);
    expect(parsedDistricts).toHaveLength(districts.length);
    expect(parsedNeighborhoods).toHaveLength(neighborhoods.length);
    expect(parsedNeighborhoods.length).toBeGreaterThan(0);
    for (const item of [...parsedCities, ...parsedDistricts, ...parsedNeighborhoods]) {
      expect(item.name).not.toBe("X");
      expect(item.id).toBeGreaterThan(0);
    }
    expect(parsedNeighborhoods.every((n) => /^\d{5}$/.test(n.postCode ?? ""))).toBe(true);
  });

  it("parses Azerbaijan cities and districts", async () => {
    const cities = only(azerbaijanCityCaptures);
    const districts = only(azerbaijanDistrictCaptures);

    const parsedCities = await clientServing(cities).location.getAzerbaijanCities();
    const parsedDistricts = await clientServing(districts).location.getAzerbaijanDistricts(1);

    expect(parsedCities).toHaveLength(cities.length);
    expect(parsedCities.length).toBeGreaterThan(0);
    expect(parsedDistricts).toHaveLength(districts.length);
    expect(parsedDistricts.length).toBeGreaterThan(0);
  });

  it("parses the cities and districts of a GULF country", async () => {
    const cities = only(countryCityCaptures.AE);
    const districts = only(countryDistrictCaptures);

    const parsedCities = await clientServing(cities).location.getCitiesByCountry("AE");
    const parsedDistricts = await clientServing(districts).location.getDistrictsByCity("AE", 1);

    expect(parsedCities).toHaveLength(cities.length);
    expect(parsedCities.length).toBeGreaterThan(0);
    expect(parsedDistricts).toHaveLength(districts.length);
    expect(parsedCities.every((c) => c.name !== "X")).toBe(true);
  });
});
