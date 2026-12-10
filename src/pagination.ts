import { type CallOptions, callOptionsOf } from "./call-options.ts";
import {
  TrendyolConfigError,
  TrendyolMalformedResponseError,
  TrendyolRequestError,
} from "./errors.ts";

// The pure paging core: rule resolution and the page-walking generators. It knows no client and does not
// import the endpoint module; the endpoint module imports from here (ADR-0010).

/** Trendyol answers HTTP 400 for any larger page size on the product listings. */
export const MAX_PAGE_SIZE = 100;
/** Plain page numbers only work below this many items; beyond it a page token is required. */
export const PAGE_TOKEN_THRESHOLD = 10_000;
export const DEFAULT_MAX_PAGES = 5_000;

export interface PageCursor {
  page: number;
  /**
   * Required by Trendyol once `(page + 1) * size` passes `PAGE_TOKEN_THRESHOLD`. Only the three product reads use
   * page tokens; every other paged read refuses one with `TrendyolRequestError` (our own rule, ADR-0003).
   */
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

/** Paging rules with every default filled in, validated and frozen. */
export interface ResolvedPagingRules {
  readonly maxSize: number;
  readonly allowedSizes?: readonly number[];
  readonly pageTokens: boolean;
  readonly defaultSize: number;
  readonly echoesSize: boolean;
}

function isPageSize(value: number): boolean {
  return Number.isInteger(value) && value >= 1;
}

/**
 * Fills the defaults and checks the rules hang together; inconsistent rules throw `TrendyolConfigError`. The
 * result is frozen and owns a copy of `allowedSizes`, so the caller's array cannot change it afterwards.
 */
export function resolvePagingRules(rules: PagingRules = {}): ResolvedPagingRules {
  const maxSize = rules.maxSize ?? MAX_PAGE_SIZE;
  const defaultSize = rules.defaultSize ?? maxSize;
  if (!isPageSize(maxSize)) {
    throw new TrendyolConfigError("paging `maxSize` must be a whole number of at least 1");
  }
  if (!isPageSize(defaultSize) || defaultSize > maxSize) {
    throw new TrendyolConfigError(
      `paging \`defaultSize\` must be a whole number from 1 to ${maxSize}`,
    );
  }
  const allowedSizes = rules.allowedSizes && Object.freeze([...rules.allowedSizes]);
  if (allowedSizes) {
    if (allowedSizes.some((size) => !isPageSize(size) || size > maxSize)) {
      throw new TrendyolConfigError(
        `paging \`allowedSizes\` must hold whole numbers from 1 to ${maxSize}`,
      );
    }
    if (!allowedSizes.includes(defaultSize)) {
      throw new TrendyolConfigError("paging `defaultSize` must be one of `allowedSizes`");
    }
  }
  return Object.freeze({
    maxSize,
    pageTokens: rules.pageTokens ?? true,
    defaultSize,
    echoesSize: rules.echoesSize ?? true,
    ...(allowedSizes && { allowedSizes }),
  });
}

/**
 * `signal` and `retry` reach every page fetch. `retry: false` applies per page: the first 429 on any page
 * throws `TrendyolRateLimitError` and ends the iteration; resume from the last yielded `nextCursor`. An aborted
 * `signal` rejects with its `reason` before the next page; pages already yielded stay valid.
 */
export interface IterateOptions extends CallOptions {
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
  get(request: PageRequest, options?: CallOptions): Promise<P>;
  iterate(options?: IterateOptions): AsyncGenerator<PageResult<P>>;
}

/**
 * `load` fetches one already-parsed page (an endpoint declaration parses it) with the call options, so the
 * cross-page checks are the only malformed-response source here.
 */
export function pagedListing<P extends PagedContent>(
  load: (request: PageRequest, options: CallOptions) => Promise<P>,
  pagingRules?: PagingRules,
): PagedPages<P> {
  const rules = resolvePagingRules(pagingRules);
  async function get(request: PageRequest, options?: CallOptions): Promise<P> {
    validatePageRequest(request, rules);
    return await load(request, callOptionsOf(options));
  }
  return { get, iterate: (options) => iteratePages(load, rules, options) };
}

function needsPageToken(page: number, size: number, rules: ResolvedPagingRules): boolean {
  return rules.pageTokens && (page + 1) * size > PAGE_TOKEN_THRESHOLD;
}

function validatePageRequest(request: PageRequest, rules: ResolvedPagingRules): void {
  if (!Number.isInteger(request.page) || request.page < 0) {
    throw new TrendyolRequestError("`page` must be a non-negative integer");
  }
  if (!Number.isInteger(request.size) || request.size < 1 || request.size > rules.maxSize) {
    throw new TrendyolRequestError(`\`size\` must be an integer from 1 to ${rules.maxSize}`);
  }
  if (rules.allowedSizes && !rules.allowedSizes.includes(request.size)) {
    throw new TrendyolRequestError(`\`size\` must be one of ${rules.allowedSizes.join(", ")}`);
  }
  if (request.nextPageToken !== undefined && !rules.pageTokens) {
    throw new TrendyolRequestError(
      "`nextPageToken` is not accepted: this endpoint has no page tokens",
    );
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
  fetchPage: (request: PageRequest, options: CallOptions) => Promise<T>,
  rules: ResolvedPagingRules,
  options: IterateOptions = {},
): AsyncGenerator<PageResult<T>> {
  const size = options.size ?? rules.defaultSize;
  let cursor: PageCursor = options.start ?? { page: 0 };
  validatePageRequest({ ...cursor, size }, rules);

  const callOptions = callOptionsOf(options);
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  const seenTokens = new Set<string>();
  if (cursor.nextPageToken !== undefined) seenTokens.add(cursor.nextPageToken);

  for (let fetched = 1; ; fetched++) {
    // Validated before any page, so an input error still wins over an aborted signal.
    callOptions.signal?.throwIfAborted();
    const page = await fetchPage({ ...cursor, size }, callOptions);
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

/** `signal` and `retry` reach every page fetch, as for {@link IterateOptions}. */
export interface StreamIterateOptions extends CallOptions {
  /** Upper bound on pages fetched in one iteration; exceeding it throws a malformed-response error. */
  maxPages?: number;
  /** Resume from a `nextCursor` returned by an earlier iteration with the same filters. */
  start?: string;
}

export async function* iterateStream<T extends StreamContent>(
  fetchPage: (cursor: string | undefined, options: CallOptions) => Promise<T>,
  options: StreamIterateOptions = {},
): AsyncGenerator<StreamResult<T>> {
  const callOptions = callOptionsOf(options);
  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  if (options.start === "") throw new TrendyolRequestError("`start` must not be empty");
  const seen = new Set<string>();
  let cursor = options.start;
  if (cursor !== undefined) seen.add(cursor);

  for (let fetched = 1; ; fetched++) {
    callOptions.signal?.throwIfAborted();
    const page = await fetchPage(cursor, callOptions);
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
