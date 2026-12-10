import { type CallOptions, callOptionsOf } from "./call-options.ts";
import type { TrendyolBrand, TrendyolCargoProvider, TrendyolCategory } from "./catalog-schemas.ts";
import {
  brandNameRule,
  categoryNameRule,
  TrendyolAttributeValuePage,
  TrendyolBrandList,
  TrendyolBrandPage,
  TrendyolCargoProviderList,
  TrendyolCategoryAttributes,
  TrendyolCategoryTree,
} from "./catalog-schemas.ts";
import type { TrendyolClient } from "./client.ts";
import { callEndpoint, defineEndpoint, json, pagedReads } from "./endpoint.ts";
import { parseInput, positiveId, storefrontHeaders } from "./input.ts";
import type { IterateOptions, PagedPages, PageRequest, PageResult } from "./pagination.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";

/** Trendyol answers HTTP 400 above this size on `product/brands`. */
export const BRANDS_MAX_SIZE = 2_000;
export const BRANDS_DEFAULT_SIZE = 1_000;
/** The documented maximum; the live API was seen to accept more, but that is not guaranteed. */
export const ATTRIBUTE_VALUES_MAX_SIZE = 1_000;

/**
 * Storefront and language of the response. Sent as the `storefrontcode` and `Accept-Language` headers; any
 * plain header value is accepted, and Trendyol answers 400 for a storefront it does not serve.
 */
export interface CatalogOptions {
  /** Country code of the storefront; Turkey when omitted. */
  storefrontCode?: string;
  /** `tr`, `en`, `ro`, `ar` or `el`; the Turkish storefront always answers in Turkish. */
  acceptLanguage?: string;
}

export interface CategoryTreeOptions extends CatalogOptions, CallOptions {
  /** Returns the categories at any level whose name contains this text. */
  name?: string;
}

export interface CategoryAttributesOptions extends CatalogOptions, CallOptions {
  /** `true` keeps only required attributes, `false` only optional ones. */
  required?: boolean;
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

/** @internal See `MODULE_ENDPOINTS` in endpoint-registry.ts. */
export const CATALOG_ENDPOINTS = {
  getBrands: defineEndpoint({
    method: "GET",
    path: "product/brands",
    kind: "read",
    pacing: ENDPOINT_PACING,
    response: json(TrendyolBrandPage),
    paging: {
      maxSize: BRANDS_MAX_SIZE,
      defaultSize: BRANDS_DEFAULT_SIZE,
      pageTokens: false,
      echoesSize: false, // the page carries no size, and sizes below 1000 still return 1000 brands
    },
  }),
  getBrandsByName: read("product/brands/by-name", TrendyolBrandList),
  getCategoryTree: read("product/product-categories", TrendyolCategoryTree),
  getCategoryAttributes: defineEndpoint({
    method: "GET",
    path: "product/categories/{categoryId}/attributes",
    kind: "read",
    pacing: ENDPOINT_PACING,
    numeric: ["categoryId"],
    response: json(TrendyolCategoryAttributes),
  }),
  getCategoryAttributeValues: defineEndpoint({
    method: "GET",
    path: "product/categories/{categoryId}/attributes/{attributeId}/values",
    kind: "read",
    pacing: ENDPOINT_PACING,
    numeric: ["categoryId", "attributeId"],
    response: json(TrendyolAttributeValuePage),
    paging: { maxSize: ATTRIBUTE_VALUES_MAX_SIZE, pageTokens: false },
  }),
  getCargoProviders: read("product/lookup/cargo-providers", TrendyolCargoProviderList),
} as const;

/** Brands, categories, category attributes and cargo providers: the reference data used to create products. */
export class CatalogApi {
  readonly #client: TrendyolClient;
  readonly #brands: PagedPages<TrendyolBrandPage>;

  /** Built by `TrendyolClient`; use `client.catalog`. @internal */
  constructor(client: TrendyolClient) {
    this.#client = client;
    this.#brands = pagedReads(client, CATALOG_ENDPOINTS.getBrands, {});
  }

  /**
   * One page of the brand list, alphabetical, up to 2000 per page. Trendyol reports no total: a short
   * or empty page (`brands: null`) is the end. Sizes below 1000 are not honoured by Trendyol.
   */
  getBrands(request: PageRequest, options?: CallOptions): Promise<TrendyolBrandPage> {
    return this.#brands.get(request, options);
  }

  /**
   * Walks the whole brand list. There are well over a million brands, so a full walk is slow and can pass
   * the default `maxPages` of 5000 at small sizes; set `size` and `maxPages` to fit what you need.
   */
  iterateBrands(options?: IterateOptions): AsyncGenerator<PageResult<TrendyolBrandPage>> {
    return this.#brands.iterate(options);
  }

  /** Brands matching a name (observed: case-insensitive, contains, at most 20 results). */
  async getBrandsByName(name: string, options: CallOptions = {}): Promise<TrendyolBrand[]> {
    parseInput(brandNameRule, name, "name");
    return callEndpoint(
      this.#client,
      CATALOG_ENDPOINTS.getBrandsByName,
      { query: { name } },
      options,
    );
  }

  /** The category tree. The unfiltered tree is about 275 KB. */
  async getCategoryTree(options: CategoryTreeOptions = {}): Promise<TrendyolCategory[]> {
    parseInput(categoryNameRule, options.name, "name");
    const headers = storefrontHeaders(options);
    // Only `signal` and `retry` reach the request; the storefront options become headers.
    return callEndpoint(
      this.#client,
      CATALOG_ENDPOINTS.getCategoryTree,
      { query: { name: options.name }, headers },
      callOptionsOf(options),
    );
  }

  async getCategoryAttributes(
    categoryId: number,
    options: CategoryAttributesOptions = {},
  ): Promise<TrendyolCategoryAttributes> {
    parseInput(positiveId, categoryId, "categoryId");
    const headers = storefrontHeaders(options);
    return callEndpoint(
      this.#client,
      CATALOG_ENDPOINTS.getCategoryAttributes,
      { params: { categoryId }, query: { required: options.required }, headers },
      callOptionsOf(options),
    );
  }

  async getCategoryAttributeValues(
    categoryId: number,
    attributeId: number,
    request: PageRequest,
    options: CatalogOptions & CallOptions = {},
  ): Promise<TrendyolAttributeValuePage> {
    // Only `signal` and `retry` reach the request; the storefront options become headers.
    return this.#attributeValues(categoryId, attributeId, options).get(request, options);
  }

  async *iterateCategoryAttributeValues(
    categoryId: number,
    attributeId: number,
    options: IterateOptions & CatalogOptions = {},
  ): AsyncGenerator<PageResult<TrendyolAttributeValuePage>> {
    // The storefront options become headers; the paging core reads only its own keys from the rest.
    yield* this.#attributeValues(categoryId, attributeId, options).iterate(options);
  }

  async getCargoProviders(
    options: CatalogOptions & CallOptions = {},
  ): Promise<TrendyolCargoProvider[]> {
    const headers = storefrontHeaders(options);
    return callEndpoint(
      this.#client,
      CATALOG_ENDPOINTS.getCargoProviders,
      { headers },
      callOptionsOf(options),
    );
  }

  #attributeValues(
    categoryId: number,
    attributeId: number,
    options: CatalogOptions = {},
  ): PagedPages<TrendyolAttributeValuePage> {
    parseInput(positiveId, categoryId, "categoryId");
    parseInput(positiveId, attributeId, "attributeId");
    const headers = storefrontHeaders(options);
    return pagedReads(this.#client, CATALOG_ENDPOINTS.getCategoryAttributeValues, {
      params: { categoryId, attributeId },
      headers,
    });
  }
}
