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

export interface IterateOptions {
  /** Defaults to `MAX_PAGE_SIZE`. */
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

export interface PagedListing<S extends z.ZodMiniType<PagedContent>> {
  /** Validates the request, loads one page and parses it. Applies no cross-page checks. */
  get(request: PageRequest): Promise<z.output<S>>;
  iterate(options?: IterateOptions): AsyncGenerator<PageResult<z.output<S>>>;
}

/** `load` fetches the raw payload for one page; `schema` parses it. */
export function pagedListing<S extends z.ZodMiniType<PagedContent>>(
  load: (request: PageRequest) => Promise<unknown>,
  schema: S,
): PagedListing<S> {
  async function get(request: PageRequest): Promise<z.output<S>> {
    validatePageRequest(request);
    const parsed = schema.safeParse(await load(request));
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }
  return { get, iterate: (options) => iteratePages(get, options) };
}

function needsPageToken(page: number, size: number): boolean {
  return (page + 1) * size > PAGE_TOKEN_THRESHOLD;
}

function validatePageRequest(request: PageRequest): void {
  if (!Number.isInteger(request.page) || request.page < 0) {
    throw new TrendyolRequestError("`page` must be a non-negative integer");
  }
  if (!Number.isInteger(request.size) || request.size < 1 || request.size > MAX_PAGE_SIZE) {
    throw new TrendyolRequestError(`\`size\` must be an integer from 1 to ${MAX_PAGE_SIZE}`);
  }
  if (request.nextPageToken === "") {
    throw new TrendyolRequestError("`nextPageToken` must not be empty");
  }
  if (request.nextPageToken === undefined && needsPageToken(request.page, request.size)) {
    throw new TrendyolRequestError(
      `\`nextPageToken\` is required once page * size reaches ${PAGE_TOKEN_THRESHOLD}`,
    );
  }
}

async function* iteratePages<T extends PagedContent>(
  fetchPage: (request: PageRequest) => Promise<T>,
  options: IterateOptions = {},
): AsyncGenerator<PageResult<T>> {
  const size = options.size ?? MAX_PAGE_SIZE;
  let cursor: PageCursor = options.start ?? { page: 0 };
  validatePageRequest({ ...cursor, size });

  const maxPages = options.maxPages ?? DEFAULT_MAX_PAGES;
  const seenTokens = new Set<string>();
  if (cursor.nextPageToken !== undefined) seenTokens.add(cursor.nextPageToken);

  for (let fetched = 1; ; fetched++) {
    const page = await fetchPage({ ...cursor, size });
    // A silently smaller page size would change what a short page means; fail instead of losing data.
    if (page.size !== undefined && page.size < size) throw new TrendyolMalformedResponseError();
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
      if (needsPageToken(nextPage, size)) {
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
