import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type PageResult,
  TrendyolApiError,
  TrendyolClient,
  TrendyolMalformedResponseError,
  TrendyolRateLimitError,
  TrendyolRequestError,
} from "../src/index.ts";
import {
  createFakeTrendyol,
  type FakeTrendyol,
  jsonResponse,
  rateLimited,
  status,
} from "../src/testing.ts";

const BRANDS = "GET /product/brands";
const BRANDS_BY_NAME = "GET /product/brands/by-name";
const CATEGORY_TREE = "GET /product/product-categories";
const ATTRIBUTES = "GET /product/categories/{categoryId}/attributes";
const ATTRIBUTE_VALUES = "GET /product/categories/{categoryId}/attributes/{attributeId}/values";
const CARGO_PROVIDERS = "GET /product/lookup/cargo-providers";

let fake: FakeTrendyol;
let client: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol({ sellerId: 123456 });
  client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
});

afterEach(() => fake.assertDone());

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
    fake.script(BRANDS, jsonResponse({ brands: [brand(1), { id: 2, name: "B" }] }));

    const result = await client.catalog.getBrands({ page: 3, size: 1000 });

    expect(fake.requests[0]?.method).toBe("GET");
    expect(fake.requests[0]?.url.pathname).toBe("/integration/product/brands");
    expect(fake.requests[0]?.url.search).toBe("?page=3&size=1000");
    expect(result.content).toEqual([
      { id: 1, name: "Brand 1", luxe: false },
      { id: 2, name: "B", luxe: undefined },
    ]);
  });

  it("turns brands: null past the last page into an empty page", async () => {
    fake.script(BRANDS, jsonResponse({ brands: null }), jsonResponse({}));

    expect((await client.catalog.getBrands({ page: 5000, size: 1000 })).content).toEqual([]);
    expect((await client.catalog.getBrands({ page: 5001, size: 1000 })).content).toEqual([]);
  });

  it("rejects bad paging before any request and never needs a page token", async () => {
    for (const request of [
      { page: -1, size: 100 },
      { page: 0, size: 0 },
      { page: 0, size: 2001 },
      { page: 0, size: 100, nextPageToken: "" },
    ]) {
      await expect(client.catalog.getBrands(request)).rejects.toBeInstanceOf(TrendyolRequestError);
    }
    expect(fake.requests).toHaveLength(0);

    fake.script(BRANDS, jsonResponse({ brands: null }));
    await client.catalog.getBrands({ page: 4000, size: 2000 });
    expect(fake.requests[0]?.url.search).toBe("?page=4000&size=2000");
  });

  it("drops fields that are not listed", async () => {
    fake.script(BRANDS, jsonResponse({ brands: [{ id: 1, name: "B", internal: "x" }] }));

    const [first] = (await client.catalog.getBrands({ page: 0, size: 10 })).content;
    expect(first).not.toHaveProperty("internal");
  });

  it("iterates until a short page, defaulting to size 1000", async () => {
    fake.script(
      BRANDS,
      jsonResponse({ brands: brands(1, 1000) }),
      jsonResponse({ brands: brands(1001, 400) }),
    );

    const pages = await collect(client.catalog.iterateBrands());

    expect(pages.map((p) => p.page.content.length)).toEqual([1000, 400]);
    expect(fake.requests.map((r) => r.url.search)).toEqual([
      "?page=0&size=1000",
      "?page=1&size=1000",
    ]);
    expect(pages[1]?.nextCursor).toBeUndefined();
  });

  it("stops at an empty page when the list ends exactly on a full page", async () => {
    fake.script(BRANDS, jsonResponse({ brands: brands(1, 2000) }), jsonResponse({ brands: null }));

    const pages = await collect(client.catalog.iterateBrands({ size: 2000 }));

    expect(pages).toHaveLength(2);
    expect(pages[1]?.page.content).toEqual([]);
  });

  it("stays bounded by maxPages", async () => {
    fake.script(
      BRANDS,
      jsonResponse({ brands: brands(1, 5) }),
      jsonResponse({ brands: brands(6, 5) }),
    );

    await expect(
      collect(client.catalog.iterateBrands({ size: 5, maxPages: 2 })),
    ).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
    expect(fake.requests).toHaveLength(2);
  });

  it("does not treat a page larger than the requested size as a failure", async () => {
    // Trendyol answers 1000 brands even when a smaller size is requested.
    fake.script(BRANDS, jsonResponse({ brands: brands(1, 1000) }), jsonResponse({ brands: [] }));

    const pages = await collect(client.catalog.iterateBrands({ size: 5 }));

    expect(pages).toHaveLength(2);
  });
});

describe("catalog brands by name", () => {
  it("sends the name and returns the matches", async () => {
    fake.script(BRANDS_BY_NAME, jsonResponse([brand(40), brand(41)]));

    const result = await client.catalog.getBrandsByName("Trendyol Milla & Co");

    expect(fake.requests[0]?.url.pathname).toBe("/integration/product/brands/by-name");
    expect(fake.requests[0]?.url.searchParams.get("name")).toBe("Trendyol Milla & Co");
    expect(fake.requests[0]?.url.search).toBe("?name=Trendyol+Milla+%26+Co");
    expect(result.map((b) => b.id)).toEqual([40, 41]);
  });

  it("returns an empty array for no match or null", async () => {
    fake.script(BRANDS_BY_NAME, jsonResponse([]), jsonResponse(null));

    expect(await client.catalog.getBrandsByName("zzz")).toEqual([]);
    expect(await client.catalog.getBrandsByName("zzz")).toEqual([]);
  });

  it("rejects empty and blank names before any request", async () => {
    for (const name of ["", "   "]) {
      await expect(client.catalog.getBrandsByName(name)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(fake.requests).toHaveLength(0);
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
    fake.script(CATEGORY_TREE, jsonResponse({ categories: tree }));

    const result = await client.catalog.getCategoryTree();

    expect(fake.requests[0]?.url.pathname).toBe("/integration/product/product-categories");
    expect(fake.requests[0]?.url.search).toBe("");
    expect(fake.requests[0]?.headers).not.toHaveProperty("storefrontcode");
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
    fake.script(
      CATEGORY_TREE,
      jsonResponse(tree),
      jsonResponse({ categories: null }),
      jsonResponse([]),
    );

    expect(await client.catalog.getCategoryTree()).toHaveLength(1);
    expect(await client.catalog.getCategoryTree()).toEqual([]);
    expect(await client.catalog.getCategoryTree()).toEqual([]);
  });

  it("sends the name filter as a query and the storefront options as headers", async () => {
    fake.script(CATEGORY_TREE, jsonResponse({ categories: [] }));

    await client.catalog.getCategoryTree({
      name: "Saat",
      storefrontCode: "AE",
      acceptLanguage: "en",
    });

    expect(fake.requests[0]?.url.search).toBe("?name=Saat");
    expect(fake.requests[0]?.headers.storefrontcode).toBe("AE");
    expect(fake.requests[0]?.headers["accept-language"]).toBe("en");
  });

  it("takes retry in the same options object, next to the filter and storefront options", async () => {
    fake.script(CATEGORY_TREE, rateLimited());

    await expect(
      client.catalog.getCategoryTree({ name: "Saat", storefrontCode: "AE", retry: false }),
    ).rejects.toBeInstanceOf(TrendyolRateLimitError);

    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]?.url.search).toBe("?name=Saat");
    expect(fake.requests[0]?.headers.storefrontcode).toBe("AE");
  });

  it("rejects an empty name or bad storefront options before any request", async () => {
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
    expect(fake.requests).toHaveLength(0);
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
    fake.script(ATTRIBUTES, jsonResponse(attributes));

    const result = await client.catalog.getCategoryAttributes(387);

    expect(fake.requests[0]?.url.pathname).toBe("/integration/product/categories/387/attributes");
    expect(fake.requests[0]?.url.search).toBe("");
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
    fake.script(ATTRIBUTES, jsonResponse(attributes), jsonResponse(attributes));

    await client.catalog.getCategoryAttributes(387, { required: true });
    await client.catalog.getCategoryAttributes(387, { required: false, storefrontCode: "RO" });

    expect(fake.requests[0]?.url.search).toBe("?required=true");
    expect(fake.requests[1]?.url.search).toBe("?required=false");
    expect(fake.requests[1]?.headers.storefrontcode).toBe("RO");
  });

  it("tolerates null attributes and rejects invalid category ids before any request", async () => {
    fake.script(ATTRIBUTES, jsonResponse({ id: 1, name: "X", categoryAttributes: null }));

    expect((await client.catalog.getCategoryAttributes(1)).categoryAttributes).toEqual([]);
    for (const id of [0, -5, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(client.catalog.getCategoryAttributes(id)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(fake.requests).toHaveLength(1);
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
    fake.script(ATTRIBUTE_VALUES, jsonResponse(valuePage(0, 50, 1, [value(1), value(2)])));

    const result = await client.catalog.getCategoryAttributeValues(387, 15, { page: 0, size: 50 });

    expect(fake.requests[0]?.url.pathname).toBe(
      "/integration/product/categories/387/attributes/15/values",
    );
    expect(fake.requests[0]?.url.search).toBe("?page=0&size=50");
    expect(result.content).toEqual([
      { attributeValueId: 1, attributeValue: "V1" },
      { attributeValueId: 2, attributeValue: "V2" },
    ]);
    expect(result.totalPages).toBe(1);
  });

  it("returns an empty page for attributes without values", async () => {
    fake.script(
      ATTRIBUTE_VALUES,
      jsonResponse(valuePage(0, 50, 0, [])),
      jsonResponse({ content: null }),
    );

    expect(
      (await client.catalog.getCategoryAttributeValues(1, 2, { page: 0, size: 50 })).content,
    ).toEqual([]);
    expect(
      (await client.catalog.getCategoryAttributeValues(1, 2, { page: 0, size: 50 })).content,
    ).toEqual([]);
  });

  it("validates ids and paging before any request", async () => {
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
    expect(fake.requests).toHaveLength(0);
  });

  it("iterates by totalPages, sends the storefront headers on every page", async () => {
    fake.script(
      ATTRIBUTE_VALUES,
      jsonResponse(valuePage(0, 2, 2, [value(1), value(2)])),
      jsonResponse(valuePage(1, 2, 2, [value(3)])),
    );

    const pages = await collect(
      client.catalog.iterateCategoryAttributeValues(387, 15, { size: 2, storefrontCode: "AE" }),
    );

    expect(pages.map((p) => p.page.content.length)).toEqual([2, 1]);
    expect(fake.requests.map((r) => r.url.search)).toEqual(["?page=0&size=2", "?page=1&size=2"]);
    expect(fake.requests.map((r) => r.headers.storefrontcode)).toEqual(["AE", "AE"]);
  });

  it("defaults to size 1000 and stays bounded by maxPages", async () => {
    fake.script(
      ATTRIBUTE_VALUES,
      jsonResponse(valuePage(0, 1000, 9, [value(1)])),
      jsonResponse(valuePage(1, 1000, 9, [value(2)])),
    );

    await expect(
      collect(client.catalog.iterateCategoryAttributeValues(1, 1, { maxPages: 2 })),
    ).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
    expect(fake.requests[0]?.url.search).toBe("?page=0&size=1000");
  });

  it("defers iterateCategoryAttributeValues validation to the first read", async () => {
    const iterator = client.catalog.iterateCategoryAttributeValues(0, 1);
    await expect(iterator.next()).rejects.toBeInstanceOf(TrendyolRequestError);
  });
});

describe("catalog cargo providers", () => {
  it("lists the providers and drops unlisted fields", async () => {
    fake.script(
      CARGO_PROVIDERS,
      jsonResponse([{ code: "YKMP", name: "Yurtiçi Kargo", other: 1 }, { code: "PTTMP" }]),
    );

    const result = await client.catalog.getCargoProviders();

    expect(fake.requests[0]?.url.pathname).toBe("/integration/product/lookup/cargo-providers");
    expect(fake.requests[0]?.url.search).toBe("");
    expect(result).toEqual([
      { code: "YKMP", name: "Yurtiçi Kargo" },
      { code: "PTTMP", name: undefined },
    ]);
  });

  it("sends the storefront code header and maps a null body to an empty list", async () => {
    fake.script(CARGO_PROVIDERS, jsonResponse(null));

    expect(await client.catalog.getCargoProviders({ storefrontCode: "AE" })).toEqual([]);
    expect(fake.requests[0]?.headers.storefrontcode).toBe("AE");
  });

  it("surfaces an HTTP 400 from an unsupported storefront", async () => {
    fake.script(CARGO_PROVIDERS, status(400, { errors: [{ key: "x", message: "bad" }] }));

    await expect(client.catalog.getCargoProviders({ storefrontCode: "ZZ" })).rejects.toBeInstanceOf(
      TrendyolApiError,
    );
  });

  it("rejects an empty storefront code before any request", async () => {
    await expect(client.catalog.getCargoProviders({ storefrontCode: "" })).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(fake.requests).toHaveLength(0);
  });

  it("refuses blank storefront and language options", async () => {
    await expect(client.catalog.getCargoProviders({ storefrontCode: "  " })).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(fake.requests).toEqual([]);
  });
});
