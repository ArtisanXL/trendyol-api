import type * as z from "zod/mini";
import { TrendyolMalformedResponseError, TrendyolRequestError } from "./errors.ts";

/** Trendyol answers HTTP 400 for any larger page size on the product listings. */
export const MAX_PAGE_SIZE = 100;
/** Plain page numbers only work below this many items; beyond it a page token is required. */
export const PAGE_TOKEN_THRESHOLD = 10_000;
export const DEFAULT_MAX_PAGES = 5_000;

export interface PageCursor {
  page: number;
  /** Required by Trendyol once `(page + 1) * size` passes `PAGE_TOKEN_THRESHOLD`. */
  nextPageToken?: string;
}

export interface PageRequest extends PageCursor {
  size: number;
}

export interface PageResult<T> {
  cursor: PageCursor;
  /** Where to continue, or undefined when this was the last page. Store it to resume later. */
  nextCursor: PageCursor | undefined;
  page: T;
}

export interface PagingRules {
  /** Largest accepted page size. Default `MAX_PAGE_SIZE`. */
  maxSize?: number;
  /** When set, only these page sizes are accepted. */
  allowedSizes?: readonly number[];
  /** Whether Trendyol switches to page tokens past `PAGE_TOKEN_THRESHOLD`. Default true. */
  pageTokens?: boolean;
  /** Page size used by `iterate` when none is given. Default `maxSize`. */
  defaultSize?: number;
  /** Whether the response `size` echoes the requested size. Some endpoints report the item count. Default true. */
  echoesSize?: boolean;
}

type ResolvedRules = Required<Omit<PagingRules, "allowedSizes">> &
  Pick<PagingRules, "allowedSizes">;

function resolveRules(rules: PagingRules = {}): ResolvedRules {
  const maxSize = rules.maxSize ?? MAX_PAGE_SIZE;
  return {
    maxSize,
    pageTokens: rules.pageTokens ?? true,
    defaultSize: rules.defaultSize ?? maxSize,
    echoesSize: rules.echoesSize ?? true,
    ...(rules.allowedSizes && { allowedSizes: rules.allowedSizes }),
  };
}

export interface IterateOptions {
  /** Defaults to the endpoint's default size, normally its maximum. */
  size?: number;
  /** Upper bound on pages fetched in one iteration; exceeding it throws a malformed-response error. */
  maxPages?: number;
  /** Resume from a cursor returned by an earlier iteration. */
  start?: PageCursor;
}

export interface PagedContent {
  content: unknown[];
  totalPages?: number | undefined;
  size?: number | undefined;
  nextPageToken?: string | undefined;
}

export interface PagedPages<P extends PagedContent> {
  /** Validates the request and loads one page. Applies no cross-page checks. */
  get(request: PageRequest): Promise<P>;
  iterate(options?: IterateOptions): AsyncGenerator<PageResult<P>>;
}

export type PagedListing<S extends z.ZodMiniType<PagedContent>> = PagedPages<z.output<S>>;

/**
 * `load` fetches one already-parsed page (an endpoint declaration parses it), so the cross-page checks
 * are the only malformed-response source here.
 */
export function pagedListing<P extends PagedContent>(
  load: (request: PageRequest) => Promise<P>,
  pagingRules?: PagingRules,
): PagedPages<P>;
/**
 * `load` fetches the raw payload for one page; `schema` parses it.
 * @deprecated Load through an endpoint declaration and use the form without a schema. Removed with the
 * endpoint migration.
 */
export function pagedListing<S extends z.ZodMiniType<PagedContent>>(
  load: (request: PageRequest) => Promise<unknown>,
  schema: S,
  pagingRules?: PagingRules,
): PagedListing<S>;
export function pagedListing(
  load: (request: PageRequest) => Promise<unknown>,
  schemaOrRules?: z.ZodMiniType<PagedContent> | PagingRules,
  legacyRules?: PagingRules,
): PagedPages<PagedContent> {
  const schema = isSchema(schemaOrRules) ? schemaOrRules : undefined;
  const rules = resolveRules(schema ? legacyRules : (schemaOrRules as PagingRules | undefined));
  async function get(request: PageRequest): Promise<PagedContent> {
    validatePageRequest(request, rules);
    const payload = await load(request);
    if (!schema) return payload as PagedContent;
    const parsed = schema.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }
  return { get, iterate: (options) => iteratePages(get, rules, options) };
}

function isSchema(value: unknown): value is z.ZodMiniType<PagedContent> {
  return typeof (value as { safeParse?: unknown } | undefined)?.safeParse === "function";
}

function needsPageToken(page: number, size: number, rules: ResolvedRules): boolean {
  return rules.pageTokens && (page + 1) * size > PAGE_TOKEN_THRESHOLD;
}

function validatePageRequest(request: PageRequest, rules: ResolvedRules): void {
  if (!Number.isInteger(request.page) || request.page < 0) {
    throw new TrendyolRequestError("`page` must be a non-negative integer");
  }
  if (!Number.isInteger(request.size) || request.size < 1 || request.size > rules.maxSize) {
    throw new TrendyolRequestError(`\`size\` must be an integer from 1 to ${rules.maxSize}`);
  }
  if (rules.allowedSizes && !rules.allowedSizes.includes(request.size)) {
    throw new TrendyolRequestError(`\`size\` must be one of ${rules.allowedSizes.join(", ")}`);
  }
  if (request.nextPageToken === "") {
    throw new TrendyolRequestError("`nextPageToken` must not be empty");
  }
  if (request.nextPageToken === undefined && needsPageToken(request.page, request.size, rules)) {
    throw new TrendyolRequestError(
      `\`nextPageToken\` is required once page * size reaches ${PAGE_TOKEN_THRESHOLD}`,
    );
  }
}

async function* iteratePages<T extends PagedContent>(
  fetchPage: (request: PageRequest) => Promise<T>,
  rules: ResolvedRules,
  options: IterateOptions = {},
): AsyncGenerator<PageResult<T>> {
  const size = options.size ?? rules.defaultSize;
  let cursor: PageCursor = options.start ?? { page: 0 };
  validatePageRequest({ ...cursor, size }, rules);

  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  const seenTokens = new Set<string>();
  if (cursor.nextPageToken !== undefined) seenTokens.add(cursor.nextPageToken);

  for (let fetched = 1; ; fetched++) {
    const page = await fetchPage({ ...cursor, size });
    // A silently smaller page size would change what a short page means; fail instead of losing data.
    if (rules.echoesSize && page.size !== undefined && page.size < size)
      throw new TrendyolMalformedResponseError();
    const nextPage = cursor.page + 1;
    // An empty page while totalPages promises more is a Trendyol hiccup, not the end of the catalogue.
    // Only totalPages is trusted: it is unproven whether totalElements counts contents or variants.
    if (page.content.length === 0 && page.totalPages !== undefined && nextPage < page.totalPages) {
      throw new TrendyolMalformedResponseError();
    }
    const finished =
      page.content.length === 0 ||
      (page.totalPages !== undefined ? nextPage >= page.totalPages : page.content.length < size);

    let nextCursor: PageCursor | undefined;
    if (!finished) {
      if (needsPageToken(nextPage, size, rules)) {
        if (page.nextPageToken === undefined || seenTokens.has(page.nextPageToken)) {
          throw new TrendyolMalformedResponseError();
        }
        seenTokens.add(page.nextPageToken);
        nextCursor = { page: nextPage, nextPageToken: page.nextPageToken };
      } else {
        nextCursor = { page: nextPage };
      }
    }

    yield { cursor, nextCursor, page };
    if (nextCursor === undefined) return;
    if (fetched >= maxPages) throw new TrendyolMalformedResponseError();
    cursor = nextCursor;
  }
}

export interface StreamContent {
  content: unknown[];
  hasMore?: boolean | undefined;
  nextCursor?: string | undefined;
}

export interface StreamResult<T> {
  /** The cursor this page was loaded with; undefined for the first page. */
  cursor: string | undefined;
  /** Where to continue, or undefined when this was the last page. Only valid with the same filters. */
  nextCursor: string | undefined;
  page: T;
}

export interface StreamIterateOptions {
  /** Upper bound on pages fetched in one iteration; exceeding it throws a malformed-response error. */
  maxPages?: number;
  /** Resume from a `nextCursor` returned by an earlier iteration with the same filters. */
  start?: string;
}

export async function* iterateStream<T extends StreamContent>(
  fetchPage: (cursor: string | undefined) => Promise<T>,
  options: StreamIterateOptions = {},
): AsyncGenerator<StreamResult<T>> {
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  if (options.start === "") throw new TrendyolRequestError("`start` must not be empty");
  const seen = new Set<string>();
  let cursor = options.start;
  if (cursor !== undefined) seen.add(cursor);

  for (let fetched = 1; ; fetched++) {
    const page = await fetchPage(cursor);
    let nextCursor: string | undefined;
    if (page.hasMore === true) {
      // A missing or repeated cursor would loop forever or skip data; fail instead.
      if (!page.nextCursor || seen.has(page.nextCursor)) throw new TrendyolMalformedResponseError();
      seen.add(page.nextCursor);
      nextCursor = page.nextCursor;
    }
    yield { cursor, nextCursor, page };
    if (nextCursor === undefined) return;
    if (fetched >= maxPages) throw new TrendyolMalformedResponseError();
    cursor = nextCursor;
  }
}
