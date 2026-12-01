import type * as z from "zod/mini";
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
import { TrendyolMalformedResponseError, TrendyolRequestError } from "./errors.ts";
import {
  type IterateOptions,
  type PagedListing,
  type PageRequest,
  type PageResult,
  type PagingRules,
  pagedListing,
} from "./pagination.ts";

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

const HEADER_VALUE = /^[A-Za-z0-9 ,;=.*_-]+$/;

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
    if (value.trim() === "" || !HEADER_VALUE.test(value)) {
      throw new TrendyolRequestError(`\`${option}\` must be a non-empty plain header value`);
    }
    headers[header] = value;
  }
  return headers;
}

function assertId(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new TrendyolRequestError(`\`${label}\` must be a positive integer`);
  }
}

function parse<S extends z.ZodMiniType>(schema: S, payload: unknown): z.output<S> {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new TrendyolMalformedResponseError();
  return parsed.data;
}

/** Brands, categories, category attributes and cargo providers: the reference data used to create products. */
export class CatalogApi {
  readonly #client: TrendyolClient;
  readonly #brands: PagedListing<typeof TrendyolBrandPage>;

  constructor(client: TrendyolClient) {
    this.#client = client;
    this.#brands = pagedListing(
      ({ page, size }: PageRequest) => client.get("product/brands", { query: { page, size } }),
      TrendyolBrandPage,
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
    if (typeof name !== "string" || name.trim() === "") {
      throw new TrendyolRequestError("`name` must not be empty");
    }
    const payload = await this.#client.get("product/brands/by-name", { query: { name } });
    return parse(TrendyolBrandList, payload);
  }

  /** The category tree. The unfiltered tree is about 275 KB. */
  async getCategoryTree(options: CategoryTreeOptions = {}): Promise<TrendyolCategory[]> {
    if (options.name !== undefined && options.name.trim() === "") {
      throw new TrendyolRequestError("`name` must not be empty");
    }
    const headers = headersOf(options);
    const payload = await this.#client.get("product/product-categories", {
      query: { name: options.name },
      headers,
    });
    return parse(TrendyolCategoryTree, payload);
  }

  async getCategoryAttributes(
    categoryId: number,
    options: CategoryAttributesOptions = {},
  ): Promise<TrendyolCategoryAttributes> {
    assertId(categoryId, "categoryId");
    const headers = headersOf(options);
    const payload = await this.#client.get(`product/categories/${categoryId}/attributes`, {
      query: { required: options.required },
      headers,
    });
    return parse(TrendyolCategoryAttributes, payload);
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
    const payload = await this.#client.get("product/lookup/cargo-providers", { headers });
    return parse(TrendyolCargoProviderList, payload);
  }

  #attributeValues(
    categoryId: number,
    attributeId: number,
    options: CatalogOptions = {},
  ): PagedListing<typeof TrendyolAttributeValuePage> {
    assertId(categoryId, "categoryId");
    assertId(attributeId, "attributeId");
    const headers = headersOf(options);
    return pagedListing(
      ({ page, size }: PageRequest) =>
        this.#client.get(`product/categories/${categoryId}/attributes/${attributeId}/values`, {
          query: { page, size },
          headers,
        }),
      TrendyolAttributeValuePage,
      ATTRIBUTE_VALUE_PAGING,
    );
  }
}
