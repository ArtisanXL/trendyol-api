import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
import { createFakeTrendyol, type FakeTrendyol } from "../src/testing.ts";

// Sanitized captures of real responses (scripts/capture-fixtures.mjs), served by the fake Trendyol: the
// schemas must accept what Trendyol really sends, and the reference lists must keep their real names.

let fake: FakeTrendyol;
let client: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol();
  client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
});

afterEach(() => {
  fake.assertDone();
});

/** The first page of a capture: these reference reads are captured once, unpaged. */
const only = <Page>(capture: { pages: Page[] } | undefined): NonNullable<Page> | never[] =>
  capture?.pages[0] ?? [];

describe("captured seller addresses", () => {
  const [capture] = sellerAddressCaptures;
  const raw = capture?.pages[0];

  it("parses every address and keeps only ids and flags", async () => {
    const result = await client.seller.getAddresses();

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
    const body = only(webhookCaptures[0]);

    expect(await client.seller.getWebhooks()).toHaveLength(body.length);
  });
});

describe("captured location reference data", () => {
  it("parses the countries and keeps real codes and names", async () => {
    const body = only(countryCaptures[0]);
    const countries = await client.location.getCountries();

    expect(countries).toHaveLength(body.length);
    expect(countries.length).toBeGreaterThan(100);
    expect(countries).toContainEqual(expect.objectContaining({ code: "TR" }));
    expect(countries.every((c) => c.name !== "X" && c.id > 0)).toBe(true);
  });

  it("parses Turkey cities, districts and neighborhoods with real names", async () => {
    const [districtCapture] = turkeyDistrictCaptures;
    const [neighborhoodCapture] = turkeyNeighborhoodCaptures;
    const cities = only(turkeyCityCaptures[0]);
    const districts = only(districtCapture);
    const neighborhoods = only(neighborhoodCapture);

    const parsedCities = await client.location.getTurkeyCities();
    const parsedDistricts = await client.location.getTurkeyDistricts(
      Number(districtCapture?.parentId),
    );
    const parsedNeighborhoods = await client.location.getTurkeyNeighborhoods(
      Number(neighborhoodCapture?.cityId),
      Number(neighborhoodCapture?.parentId),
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
    const [districtCapture] = azerbaijanDistrictCaptures;
    const cities = only(azerbaijanCityCaptures[0]);
    const districts = only(districtCapture);

    const parsedCities = await client.location.getAzerbaijanCities();
    const parsedDistricts = await client.location.getAzerbaijanDistricts(
      Number(districtCapture?.parentId),
    );

    expect(parsedCities).toHaveLength(cities.length);
    expect(parsedCities.length).toBeGreaterThan(0);
    expect(parsedDistricts).toHaveLength(districts.length);
    expect(parsedDistricts.length).toBeGreaterThan(0);
  });

  it("parses the cities and districts of a GULF country", async () => {
    const [districtCapture] = countryDistrictCaptures;
    const cities = only(countryCityCaptures.AE?.[0]);
    const districts = only(districtCapture);

    const parsedCities = await client.location.getCitiesByCountry("AE");
    const parsedDistricts = await client.location.getDistrictsByCity(
      "AE",
      Number(districtCapture?.parentId),
    );

    expect(parsedCities).toHaveLength(cities.length);
    expect(parsedCities.length).toBeGreaterThan(0);
    expect(parsedDistricts).toHaveLength(districts.length);
    expect(parsedCities.every((c) => c.name !== "X")).toBe(true);
  });
});
