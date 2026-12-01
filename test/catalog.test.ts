import { describe, expect, it } from "vitest";
import {
  type PageResult,
  TrendyolApiError,
  TrendyolClient,
  TrendyolMalformedResponseError,
  TrendyolRequestError,
} from "../src/index.ts";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function setup(steps: Response[]) {
  const queue = [...steps];
  const requests: { url: URL; headers: Headers; method: string }[] = [];
  const client = new TrendyolClient({
    sellerId: 123456,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    fetch: async (input, init) => {
      requests.push({
        url: new URL(String(input)),
        headers: new Headers(init?.headers),
        method: init?.method ?? "GET",
      });
      const step = queue.shift();
      if (!step) throw new Error("fake fetch ran out of scripted responses");
      return step;
    },
  });
  return { client, requests };
}

async function collect<T>(iterator: AsyncGenerator<PageResult<T>>): Promise<PageResult<T>[]> {
  const results: PageResult<T>[] = [];
  for await (const result of iterator) results.push(result);
  return results;
}

const brand = (id: number) => ({ id, name: `Brand ${id}`, luxe: false });
const brands = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => brand(from + i));

describe("catalog brands", () => {
  it("requests one page with page and size and returns the brands as content", async () => {
    const { client, requests } = setup([json({ brands: [brand(1), { id: 2, name: "B" }] })]);

    const result = await client.catalog.getBrands({ page: 3, size: 1000 });

    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url.pathname).toBe("/integration/product/brands");
    expect(requests[0]?.url.search).toBe("?page=3&size=1000");
    expect(result.content).toEqual([
      { id: 1, name: "Brand 1", luxe: false },
      { id: 2, name: "B", luxe: undefined },
    ]);
  });

  it("turns brands: null past the last page into an empty page", async () => {
    const { client } = setup([json({ brands: null }), json({})]);

    expect((await client.catalog.getBrands({ page: 5000, size: 1000 })).content).toEqual([]);
    expect((await client.catalog.getBrands({ page: 5001, size: 1000 })).content).toEqual([]);
  });

  it("rejects bad paging before any request and never needs a page token", async () => {
    const { client, requests } = setup([]);

    for (const request of [
      { page: -1, size: 100 },
      { page: 0, size: 0 },
      { page: 0, size: 2001 },
      { page: 0, size: 100, nextPageToken: "" },
    ]) {
      await expect(client.catalog.getBrands(request)).rejects.toBeInstanceOf(TrendyolRequestError);
    }
    expect(requests).toHaveLength(0);

    const { client: far, requests: sent } = setup([json({ brands: null })]);
    await far.catalog.getBrands({ page: 4000, size: 2000 });
    expect(sent[0]?.url.search).toBe("?page=4000&size=2000");
  });

  it("drops fields that are not listed and rejects a malformed body", async () => {
    const { client } = setup([
      json({ brands: [{ id: 1, name: "B", internal: "x" }] }),
      json({ brands: [{ id: "x" }] }),
    ]);

    const [first] = (await client.catalog.getBrands({ page: 0, size: 10 })).content;
    expect(first).not.toHaveProperty("internal");
    await expect(client.catalog.getBrands({ page: 0, size: 10 })).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });

  it("iterates until a short page, defaulting to size 1000", async () => {
    const { client, requests } = setup([
      json({ brands: brands(1, 1000) }),
      json({ brands: brands(1001, 400) }),
    ]);

    const pages = await collect(client.catalog.iterateBrands());

    expect(pages.map((p) => p.page.content.length)).toEqual([1000, 400]);
    expect(requests.map((r) => r.url.search)).toEqual(["?page=0&size=1000", "?page=1&size=1000"]);
    expect(pages[1]?.nextCursor).toBeUndefined();
  });

  it("stops at an empty page when the list ends exactly on a full page", async () => {
    const { client } = setup([json({ brands: brands(1, 2000) }), json({ brands: null })]);

    const pages = await collect(client.catalog.iterateBrands({ size: 2000 }));

    expect(pages).toHaveLength(2);
    expect(pages[1]?.page.content).toEqual([]);
  });

  it("stays bounded by maxPages", async () => {
    const { client, requests } = setup([
      json({ brands: brands(1, 5) }),
      json({ brands: brands(6, 5) }),
      json({ brands: brands(11, 5) }),
    ]);

    await expect(
      collect(client.catalog.iterateBrands({ size: 5, maxPages: 2 })),
    ).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
    expect(requests).toHaveLength(2);
  });

  it("does not treat a page larger than the requested size as a failure", async () => {
    // Trendyol answers 1000 brands even when a smaller size is requested.
    const { client } = setup([json({ brands: brands(1, 1000) }), json({ brands: [] })]);

    const pages = await collect(client.catalog.iterateBrands({ size: 5 }));

    expect(pages).toHaveLength(2);
  });
});

describe("catalog brands by name", () => {
  it("sends the name and returns the matches", async () => {
    const { client, requests } = setup([json([brand(40), brand(41)])]);

    const result = await client.catalog.getBrandsByName("Trendyol Milla & Co");

    expect(requests[0]?.url.pathname).toBe("/integration/product/brands/by-name");
    expect(requests[0]?.url.searchParams.get("name")).toBe("Trendyol Milla & Co");
    expect(requests[0]?.url.search).toBe("?name=Trendyol+Milla+%26+Co");
    expect(result.map((b) => b.id)).toEqual([40, 41]);
  });

  it("returns an empty array for no match or null", async () => {
    const { client } = setup([json([]), json(null)]);

    expect(await client.catalog.getBrandsByName("zzz")).toEqual([]);
    expect(await client.catalog.getBrandsByName("zzz")).toEqual([]);
  });

  it("rejects empty and blank names before any request", async () => {
    const { client, requests } = setup([]);

    for (const name of ["", "   "]) {
      await expect(client.catalog.getBrandsByName(name)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(0);
  });

  it("rejects a body that is not a list of brands", async () => {
    const { client } = setup([json({ brands: [] }), json([{ id: "x" }])]);

    await expect(client.catalog.getBrandsByName("a")).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
    await expect(client.catalog.getBrandsByName("a")).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });
});

const tree = [
  {
    id: 368,
    name: "Aksesuar",
    parentId: null,
    subCategories: [
      { id: 387, name: "Saat", parentId: 368, subCategories: [] },
      {
        id: 396,
        name: "Takı",
        parentId: 368,
        extra: true,
        subCategories: [{ id: 397, name: "Bileklik", parentId: 396, subCategories: null }],
      },
    ],
  },
];

describe("catalog category tree", () => {
  it("parses the nested live envelope into a recursive tree", async () => {
    const { client, requests } = setup([json({ categories: tree })]);

    const result = await client.catalog.getCategoryTree();

    expect(requests[0]?.url.pathname).toBe("/integration/product/product-categories");
    expect(requests[0]?.url.search).toBe("");
    expect(requests[0]?.headers.has("storefrontcode")).toBe(false);
    expect(result).toHaveLength(1);
    const [root] = result;
    expect(root?.parentId).toBeUndefined();
    expect(root?.subCategories.map((c) => c.name)).toEqual(["Saat", "Takı"]);
    expect(root?.subCategories[1]).not.toHaveProperty("extra");
    expect(root?.subCategories[1]?.subCategories[0]).toEqual({
      id: 397,
      name: "Bileklik",
      parentId: 396,
      subCategories: [],
    });
  });

  it("also accepts the bare array shown in the documentation", async () => {
    const { client } = setup([json(tree), json({ categories: null }), json([])]);

    expect(await client.catalog.getCategoryTree()).toHaveLength(1);
    expect(await client.catalog.getCategoryTree()).toEqual([]);
    expect(await client.catalog.getCategoryTree()).toEqual([]);
  });

  it("sends the name filter as a query and the storefront options as headers", async () => {
    const { client, requests } = setup([json({ categories: [] })]);

    await client.catalog.getCategoryTree({
      name: "Saat",
      storefrontCode: "AE",
      acceptLanguage: "en",
    });

    expect(requests[0]?.url.search).toBe("?name=Saat");
    expect(requests[0]?.headers.get("storefrontcode")).toBe("AE");
    expect(requests[0]?.headers.get("accept-language")).toBe("en");
  });

  it("rejects an empty name or bad storefront options before any request", async () => {
    const { client, requests } = setup([]);

    for (const options of [
      { name: "" },
      { storefrontCode: "" },
      { acceptLanguage: "" },
      { storefrontCode: "A\r\nX: 1" },
    ]) {
      await expect(client.catalog.getCategoryTree(options)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(0);
  });

  it("rejects a malformed tree", async () => {
    const { client } = setup([json({ categories: [{ name: "no id" }] })]);

    await expect(client.catalog.getCategoryTree()).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });
});

const attributes = {
  id: 387,
  name: "Saat",
  displayName: "Saat",
  categoryAttributes: [
    {
      allowCustom: true,
      attribute: { id: 1301, name: "Mail", hidden: 1 },
      categoryId: 387,
      required: false,
      varianter: false,
      slicer: false,
      allowMultipleAttributeValues: false,
    },
    { attribute: { id: 15, name: "Mekanizma" }, categoryId: 387, required: true },
  ],
};

describe("catalog category attributes", () => {
  it("requests the attributes of one category and parses them", async () => {
    const { client, requests } = setup([json(attributes)]);

    const result = await client.catalog.getCategoryAttributes(387);

    expect(requests[0]?.url.pathname).toBe("/integration/product/categories/387/attributes");
    expect(requests[0]?.url.search).toBe("");
    expect(result.displayName).toBe("Saat");
    expect(result.categoryAttributes[0]).toEqual({
      allowCustom: true,
      attribute: { id: 1301, name: "Mail" },
      categoryId: 387,
      required: false,
      varianter: false,
      slicer: false,
      allowMultipleAttributeValues: false,
    });
    expect(result.categoryAttributes[1]?.slicer).toBeUndefined();
  });

  it("sends required and the storefront options", async () => {
    const { client, requests } = setup([json(attributes), json(attributes)]);

    await client.catalog.getCategoryAttributes(387, { required: true });
    await client.catalog.getCategoryAttributes(387, { required: false, storefrontCode: "RO" });

    expect(requests[0]?.url.search).toBe("?required=true");
    expect(requests[1]?.url.search).toBe("?required=false");
    expect(requests[1]?.headers.get("storefrontcode")).toBe("RO");
  });

  it("tolerates null attributes and rejects invalid category ids before any request", async () => {
    const { client, requests } = setup([json({ id: 1, name: "X", categoryAttributes: null })]);

    expect((await client.catalog.getCategoryAttributes(1)).categoryAttributes).toEqual([]);
    for (const id of [0, -5, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(client.catalog.getCategoryAttributes(id)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(1);
  });

  it("rejects an attribute without an id", async () => {
    const { client } = setup([json({ categoryAttributes: [{ attribute: { name: "x" } }] })]);

    await expect(client.catalog.getCategoryAttributes(1)).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });
});

const value = (id: number) => ({ attributeValueId: id, attributeValue: `V${id}` });
const valuePage = (page: number, size: number, totalPages: number, content: unknown) => ({
  content,
  page,
  size,
  totalElements: 0,
  totalPages,
});

describe("catalog category attribute values", () => {
  it("requests one page and parses the live field names", async () => {
    const { client, requests } = setup([json(valuePage(0, 50, 1, [value(1), value(2)]))]);

    const result = await client.catalog.getCategoryAttributeValues(387, 15, { page: 0, size: 50 });

    expect(requests[0]?.url.pathname).toBe(
      "/integration/product/categories/387/attributes/15/values",
    );
    expect(requests[0]?.url.search).toBe("?page=0&size=50");
    expect(result.content).toEqual([
      { attributeValueId: 1, attributeValue: "V1" },
      { attributeValueId: 2, attributeValue: "V2" },
    ]);
    expect(result.totalPages).toBe(1);
  });

  it("returns an empty page for attributes without values", async () => {
    const { client } = setup([json(valuePage(0, 50, 0, [])), json({ content: null })]);

    expect(
      (await client.catalog.getCategoryAttributeValues(1, 2, { page: 0, size: 50 })).content,
    ).toEqual([]);
    expect(
      (await client.catalog.getCategoryAttributeValues(1, 2, { page: 0, size: 50 })).content,
    ).toEqual([]);
  });

  it("validates ids and paging before any request", async () => {
    const { client, requests } = setup([]);

    await expect(
      client.catalog.getCategoryAttributeValues(0, 1, { page: 0, size: 10 }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(
      client.catalog.getCategoryAttributeValues(1, -1, { page: 0, size: 10 }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(
      client.catalog.getCategoryAttributeValues(1, 1, { page: 0, size: 1001 }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(
      client.catalog.getCategoryAttributeValues(1, 1, { page: -1, size: 10 }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(client.catalog.iterateCategoryAttributeValues(0, 1).next()).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    await expect(
      client.catalog.iterateCategoryAttributeValues(1, 0.5).next(),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(0);
  });

  it("iterates by totalPages, sends the storefront headers on every page", async () => {
    const { client, requests } = setup([
      json(valuePage(0, 2, 2, [value(1), value(2)])),
      json(valuePage(1, 2, 2, [value(3)])),
    ]);

    const pages = await collect(
      client.catalog.iterateCategoryAttributeValues(387, 15, { size: 2, storefrontCode: "AE" }),
    );

    expect(pages.map((p) => p.page.content.length)).toEqual([2, 1]);
    expect(requests.map((r) => r.url.search)).toEqual(["?page=0&size=2", "?page=1&size=2"]);
    expect(requests.map((r) => r.headers.get("storefrontcode"))).toEqual(["AE", "AE"]);
  });

  it("defaults to size 1000 and stays bounded by maxPages", async () => {
    const { client, requests } = setup([
      json(valuePage(0, 1000, 9, [value(1)])),
      json(valuePage(1, 1000, 9, [value(2)])),
    ]);

    await expect(
      collect(client.catalog.iterateCategoryAttributeValues(1, 1, { maxPages: 2 })),
    ).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
    expect(requests[0]?.url.search).toBe("?page=0&size=1000");
  });
});

describe("catalog cargo providers", () => {
  it("lists the providers and drops unlisted fields", async () => {
    const { client, requests } = setup([
      json([{ code: "YKMP", name: "Yurtiçi Kargo", other: 1 }, { code: "PTTMP" }]),
    ]);

    const result = await client.catalog.getCargoProviders();

    expect(requests[0]?.url.pathname).toBe("/integration/product/lookup/cargo-providers");
    expect(requests[0]?.url.search).toBe("");
    expect(result).toEqual([
      { code: "YKMP", name: "Yurtiçi Kargo" },
      { code: "PTTMP", name: undefined },
    ]);
  });

  it("sends the storefront code header and maps a null body to an empty list", async () => {
    const { client, requests } = setup([json(null)]);

    expect(await client.catalog.getCargoProviders({ storefrontCode: "AE" })).toEqual([]);
    expect(requests[0]?.headers.get("storefrontcode")).toBe("AE");
  });

  it("surfaces an HTTP 400 from an unsupported storefront", async () => {
    const { client } = setup([json({ errors: [{ key: "x", message: "bad" }] }, 400)]);

    await expect(client.catalog.getCargoProviders({ storefrontCode: "ZZ" })).rejects.toBeInstanceOf(
      TrendyolApiError,
    );
  });

  it("rejects an empty storefront code before any request", async () => {
    const { client, requests } = setup([]);

    await expect(client.catalog.getCargoProviders({ storefrontCode: "" })).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
  });
});
