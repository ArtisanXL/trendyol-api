import { describe, expect, it } from "vitest";
import {
  TrendyolClient,
  TrendyolMalformedResponseError,
  TrendyolRequestError,
} from "../src/index.ts";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function setup(steps: Response[]) {
  const queue = [...steps];
  const requests: { url: URL; method: string }[] = [];
  const client = new TrendyolClient({
    sellerId: 123456,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    fetch: async (input, init) => {
      requests.push({ url: new URL(String(input)), method: init?.method ?? "GET" });
      const step = queue.shift();
      if (!step) throw new Error("fake fetch ran out of scripted responses");
      return step;
    },
  });
  return { client, requests };
}

const path = (requests: { url: URL }[]) => requests.map((r) => r.url.pathname);

describe("countries", () => {
  it("reads the countries", async () => {
    const { client, requests } = setup([json([{ id: 1, code: "TR", name: "Türkiye" }])]);

    const countries = await client.location.getCountries();

    expect(countries).toEqual([{ id: 1, code: "TR", name: "Türkiye" }]);
    expect(requests[0]?.method).toBe("GET");
    expect(path(requests)).toEqual(["/integration/member/countries"]);
    expect(requests[0]?.url.search).toBe("");
  });

  it("returns an empty list for a null body", async () => {
    const { client } = setup([json(null)]);

    expect(await client.location.getCountries()).toEqual([]);
  });

  it("fails on a body that is not a list", async () => {
    const { client } = setup([json({ content: [] })]);

    await expect(client.location.getCountries()).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });

  it("fails on an entry without a name", async () => {
    const { client } = setup([json([{ id: 1, code: "TR" }])]);

    await expect(client.location.getCountries()).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });
});

describe("Turkey locations", () => {
  it("reads cities, districts and neighborhoods from the TR paths", async () => {
    const { client, requests } = setup([
      json([{ id: 100, name: "Adana", code: "1" }]),
      json([{ id: 113, name: "Aladağ", code: "" }]),
      json([{ id: 53, name: "Akören Mah", postCode: "01722" }]),
    ]);

    const cities = await client.location.getTurkeyCities();
    const districts = await client.location.getTurkeyDistricts(100);
    const neighborhoods = await client.location.getTurkeyNeighborhoods(100, 113);

    expect(cities).toEqual([{ id: 100, name: "Adana", code: "1" }]);
    expect(districts).toEqual([{ id: 113, name: "Aladağ", code: "" }]);
    expect(neighborhoods).toEqual([{ id: 53, name: "Akören Mah", postCode: "01722" }]);
    expect(path(requests)).toEqual([
      "/integration/member/countries/domestic/TR/cities",
      "/integration/member/countries/domestic/TR/cities/100/districts",
      "/integration/member/countries/domestic/TR/cities/100/districts/113/neighborhoods",
    ]);
  });

  it("accepts entries without a code or postal code", async () => {
    const { client } = setup([
      json([{ id: 1, name: "A" }]),
      json([{ id: 2, name: "B", code: null }]),
      json([{ id: 3, name: "C", postCode: null }]),
    ]);

    expect(await client.location.getTurkeyCities()).toEqual([{ id: 1, name: "A" }]);
    expect(await client.location.getTurkeyDistricts(1)).toEqual([{ id: 2, name: "B" }]);
    expect(await client.location.getTurkeyNeighborhoods(1, 2)).toEqual([{ id: 3, name: "C" }]);
  });

  it("rejects codes that are not positive integers before any request", async () => {
    const { client, requests } = setup([]);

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
    expect(requests).toHaveLength(0);
  });

  it("returns an empty list for an empty result", async () => {
    const { client } = setup([json([]), json(null)]);

    expect(await client.location.getTurkeyDistricts(1)).toEqual([]);
    expect(await client.location.getTurkeyNeighborhoods(1, 1)).toEqual([]);
  });
});

describe("other countries", () => {
  it("reads cities and districts by country code", async () => {
    const { client, requests } = setup([
      json([{ id: 12262822, name: "Aasmah", primaryName: "Aasmah", secondaryName: "أعسمة" }]),
      json([{ id: 12269143, name: "Aasmah", primaryName: null }]),
    ]);

    const cities = await client.location.getCitiesByCountry("AE");
    const districts = await client.location.getDistrictsByCity("AE", 12262822);

    expect(cities).toEqual([
      { id: 12262822, name: "Aasmah", primaryName: "Aasmah", secondaryName: "أعسمة" },
    ]);
    expect(districts).toEqual([{ id: 12269143, name: "Aasmah" }]);
    expect(path(requests)).toEqual([
      "/integration/member/countries/AE/cities",
      "/integration/member/countries/AE/cities/12262822/districts",
    ]);
  });

  it("validates the country code and city id before any request", async () => {
    const { client, requests } = setup([]);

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
    expect(requests).toHaveLength(0);
  });
});

describe("Azerbaijan locations", () => {
  it("reads cities and districts from the AZ paths", async () => {
    const { client, requests } = setup([
      json([{ id: 200, name: "Abşeron", code: "87" }]),
      json([{ id: 102005, name: "Aşağı Güzdək", code: "78" }]),
    ]);

    const cities = await client.location.getAzerbaijanCities();
    const districts = await client.location.getAzerbaijanDistricts(200);

    expect(cities).toEqual([{ id: 200, name: "Abşeron", code: "87" }]);
    expect(districts).toEqual([{ id: 102005, name: "Aşağı Güzdək", code: "78" }]);
    expect(path(requests)).toEqual([
      "/integration/member/countries/domestic/AZ/cities",
      "/integration/member/countries/domestic/AZ/cities/200/districts",
    ]);
  });

  it("rejects an invalid city code before any request", async () => {
    const { client, requests } = setup([]);

    await expect(client.location.getAzerbaijanDistricts(-5)).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
  });
});
