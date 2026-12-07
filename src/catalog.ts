import type { TrendyolBrand, TrendyolCargoProvider, TrendyolCategory } from "./catalog-schemas.ts";
import {
  TrendyolAttributeValuePage,
  TrendyolBrandList,
  TrendyolBrandPage,
  TrendyolCargoProviderList,
  TrendyolCategoryAttributes,
  TrendyolCategoryTree,
} from "./catalog-schemas.ts";
import type { TrendyolClient } from "./client.ts";
import { callEndpoint, defineEndpoint, json } from "./endpoint.ts";
import { optional, parseInput, positiveId, refine, text } from "./input.ts";
import {
  type IterateOptions,
  type PagedPages,
  type PageRequest,
  type PageResult,
  type PagingRules,
  pagedListing,
} from "./pagination.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";

/** Trendyol answers HTTP 400 above this size on `product/brands`. */
export const BRANDS_MAX_SIZE = 2_000;
export const BRANDS_DEFAULT_SIZE = 1_000;
/** The documented maximum; the live API was seen to accept more, but that is not guaranteed. */
export const ATTRIBUTE_VALUES_MAX_SIZE = 1_000;

const BRAND_PAGING: PagingRules = {
  maxSize: BRANDS_MAX_SIZE,
  defaultSize: BRANDS_DEFAULT_SIZE,
  pageTokens: false,
  echoesSize: false, // the page carries no size, and sizes below 1000 still return 1000 brands
};
const ATTRIBUTE_VALUE_PAGING: PagingRules = {
  maxSize: ATTRIBUTE_VALUES_MAX_SIZE,
  pageTokens: false,
};

const headerValue = refine(text(), (value) =>
  /^[A-Za-z0-9 ,;=.*_-]+$/.test(value) ? undefined : "must be a plain header value",
);

/** Storefront and language of the response. Sent as the `storefrontcode` and `Accept-Language` headers. */
export interface CatalogOptions {
  /** Country code of the storefront; Turkey when omitted. */
  storefrontCode?: string;
  /** `tr`, `en`, `ro`, `ar` or `el`; the Turkish storefront always answers in Turkish. */
  acceptLanguage?: string;
}

export interface CategoryTreeOptions extends CatalogOptions {
  /** Returns the categories at any level whose name contains this text. */
  name?: string;
}

export interface CategoryAttributesOptions extends CatalogOptions {
  /** `true` keeps only required attributes, `false` only optional ones. */
  required?: boolean;
}

function headersOf(options: CatalogOptions = {}): Record<string, string> {
  const headers: Record<string, string> = {};
  const entries = [
    ["storefrontcode", "storefrontCode", options.storefrontCode],
    ["Accept-Language", "acceptLanguage", options.acceptLanguage],
  ] as const;
  for (const [header, option, value] of entries) {
    if (value === undefined) continue;
    headers[header] = parseInput(headerValue, value, option);
  }
  return headers;
}

/** Reference data has no documented service group: the per-endpoint window is intentional. */
const read = <const P extends string, Out>(path: P, schema: Parameters<typeof json<Out>>[0]) =>
  defineEndpoint({
    method: "GET",
    path,
    kind: "read",
    pacing: ENDPOINT_PACING,
    response: json(schema),
  });

const GET_BRANDS = read("product/brands", TrendyolBrandPage);
const GET_BRANDS_BY_NAME = read("product/brands/by-name", TrendyolBrandList);
const GET_CATEGORY_TREE = read("product/product-categories", TrendyolCategoryTree);
const GET_CATEGORY_ATTRIBUTES = defineEndpoint({
  method: "GET",
  path: "product/categories/{categoryId}/attributes",
  kind: "read",
  pacing: ENDPOINT_PACING,
  numeric: ["categoryId"],
  response: json(TrendyolCategoryAttributes),
});
const GET_ATTRIBUTE_VALUES = defineEndpoint({
  method: "GET",
  path: "product/categories/{categoryId}/attributes/{attributeId}/values",
  kind: "read",
  pacing: ENDPOINT_PACING,
  numeric: ["categoryId", "attributeId"],
  response: json(TrendyolAttributeValuePage),
});
const GET_CARGO_PROVIDERS = read("product/lookup/cargo-providers", TrendyolCargoProviderList);

/** Brands, categories, category attributes and cargo providers: the reference data used to create products. */
export class CatalogApi {
  readonly #client: TrendyolClient;
  readonly #brands: PagedPages<TrendyolBrandPage>;

  constructor(client: TrendyolClient) {
    this.#client = client;
    this.#brands = pagedListing(
      ({ page, size }: PageRequest) => callEndpoint(client, GET_BRANDS, { query: { page, size } }),
      BRAND_PAGING,
    );
  }

  /**
   * One page of the brand list, alphabetical, up to 2000 per page. Trendyol reports no total: a short
   * or empty page (`brands: null`) is the end. Sizes below 1000 are not honoured by Trendyol.
   */
  getBrands(request: PageRequest): Promise<TrendyolBrandPage> {
    return this.#brands.get(request);
  }

  /**
   * Walks the whole brand list. There are well over a million brands, so a full walk is slow and can pass
   * the default `maxPages` of 5000 at small sizes; set `size` and `maxPages` to fit what you need.
   */
  iterateBrands(options?: IterateOptions): AsyncGenerator<PageResult<TrendyolBrandPage>> {
    return this.#brands.iterate(options);
  }

  /** Brands matching a name (observed: case-insensitive, contains, at most 20 results). */
  async getBrandsByName(name: string): Promise<TrendyolBrand[]> {
    parseInput(text(), name, "name");
    return callEndpoint(this.#client, GET_BRANDS_BY_NAME, { query: { name } });
  }

  /** The category tree. The unfiltered tree is about 275 KB. */
  async getCategoryTree(options: CategoryTreeOptions = {}): Promise<TrendyolCategory[]> {
    parseInput(optional(text()), options.name, "name");
    const headers = headersOf(options);
    return callEndpoint(this.#client, GET_CATEGORY_TREE, {
      query: { name: options.name },
      headers,
    });
  }

  async getCategoryAttributes(
    categoryId: number,
    options: CategoryAttributesOptions = {},
  ): Promise<TrendyolCategoryAttributes> {
    parseInput(positiveId, categoryId, "categoryId");
    const headers = headersOf(options);
    return callEndpoint(this.#client, GET_CATEGORY_ATTRIBUTES, {
      params: { categoryId },
      query: { required: options.required },
      headers,
    });
  }

  async getCategoryAttributeValues(
    categoryId: number,
    attributeId: number,
    request: PageRequest,
    options?: CatalogOptions,
  ): Promise<TrendyolAttributeValuePage> {
    return this.#attributeValues(categoryId, attributeId, options).get(request);
  }

  async *iterateCategoryAttributeValues(
    categoryId: number,
    attributeId: number,
    options: IterateOptions & CatalogOptions = {},
  ): AsyncGenerator<PageResult<TrendyolAttributeValuePage>> {
    const { storefrontCode, acceptLanguage, ...iterate } = options;
    const listing = this.#attributeValues(categoryId, attributeId, {
      ...(storefrontCode !== undefined && { storefrontCode }),
      ...(acceptLanguage !== undefined && { acceptLanguage }),
    });
    yield* listing.iterate(iterate);
  }

  async getCargoProviders(options: CatalogOptions = {}): Promise<TrendyolCargoProvider[]> {
    const headers = headersOf(options);
    return callEndpoint(this.#client, GET_CARGO_PROVIDERS, { headers });
  }

  #attributeValues(
    categoryId: number,
    attributeId: number,
    options: CatalogOptions = {},
  ): PagedPages<TrendyolAttributeValuePage> {
    parseInput(positiveId, categoryId, "categoryId");
    parseInput(positiveId, attributeId, "attributeId");
    const headers = headersOf(options);
    return pagedListing(
      ({ page, size }: PageRequest) =>
        callEndpoint(this.#client, GET_ATTRIBUTE_VALUES, {
          params: { categoryId, attributeId },
          query: { page, size },
          headers,
        }),
      ATTRIBUTE_VALUE_PAGING,
    );
  }
}
