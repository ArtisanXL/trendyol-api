import type * as z from "zod/mini";
import type { CallOptions } from "./call-options.ts";
import type { HttpMethod, QueryValue, TrendyolClient } from "./client.ts";
import { contextOf } from "./client-context.ts";
import { TrendyolConfigError } from "./errors.ts";
import {
  type PagedContent,
  type PagedPages,
  type PagingRules,
  pagedListing,
  type ResolvedPagingRules,
  resolvePagingRules,
} from "./pagination.ts";
import {
  assertPacingGroup,
  ENDPOINT_PACING,
  type EndpointPacing,
  type PacingGroup,
} from "./rate-limit.ts";

/**
 * Whether a lost response leaves the outcome unknown (`write`) or not (`read`). Declared per endpoint, never
 * derived from the HTTP verb: a POST can be a pure read and a GET can issue a resource.
 */
export type EndpointKind = "read" | "write";

// --- response modes ---------------------------------------------------------

/** How the executor turns a 2xx payload into the method's result. */
export type ResponseMode<Out> =
  | { readonly mode: "json"; readonly schema: z.ZodMiniType<Out> }
  | { readonly mode: "none" }
  | { readonly mode: "raw"; readonly parse: (payload: unknown) => Out };

/**
 * Parses the payload with `schema`; a payload it rejects throws `TrendyolMalformedResponseError`, with
 * `writeAccepted: true` when the endpoint's kind is `write` (an accepted write, ADR-0002).
 */
export const json = <Out>(schema: z.ZodMiniType<Out>): ResponseMode<Out> => ({
  mode: "json",
  schema,
});

/** The body is ignored and the call resolves `undefined`. */
export const noBody: ResponseMode<void> = { mode: "none" };

/**
 * Escape hatch: `parse` receives the payload untouched and owns its failure behaviour. Use it only for answers
 * the caller does not use as the record of the write, where the method's documentation sends the caller to a
 * read for the outcome, such as a split result (`parseSplitResult`, then the order stream; ADR-0003).
 */
export const raw = <Out>(parse: (payload: unknown) => Out): ResponseMode<Out> => ({
  mode: "raw",
  parse,
});

// --- path typing ------------------------------------------------------------

type ParamNames<P extends string> = P extends `${string}{${infer N}}${infer Rest}`
  ? N | ParamNames<Rest>
  : never;
/** `sellerId` is supplied by the client, never by the caller. */
type CallerParamNames<P extends string> = Exclude<ParamNames<P>, "sellerId">;
type ParamsOf<P extends string> = { [K in CallerParamNames<P>]: string | number };

// --- declaration ------------------------------------------------------------

/** Everything a declaration states except its kind and paging, which constrain each other. */
interface EndpointBase<P extends string, Out> {
  method: HttpMethod;
  /** Template with `{name}` placeholders. Also the pacing key (`${method} ${path}`). */
  path: P;
  /** A service group, several groups, or `ENDPOINT_PACING` to choose the per-endpoint window on purpose. */
  pacing: PacingGroup | readonly [PacingGroup, ...PacingGroup[]] | EndpointPacing;
  response: ResponseMode<Out>;
  /** Path params that must also be digits-only. */
  numeric?: readonly CallerParamNames<P>[];
  /** Minimum gap between two calls to this endpoint; ignored when `rateLimit` is `false`. */
  minIntervalMs?: number;
  /** Default headers (stage `sellerID`). Per-call `headers` win. Must not set protected headers. */
  headers?: (context: { sellerId: string }) => Record<string, string>;
}

export interface EndpointSpec<P extends string, Out> extends EndpointBase<P, Out> {
  /**
   * Decides `outcomeUnknown` and `writeAccepted` and nothing else today (retry stays 429-only for both kinds,
   * ADR-0002).
   */
  kind: EndpointKind;
  /**
   * The paging rules of a paged read; only a `read` may have them, since walking the pages of a write would
   * resend it (ADR-0002). Checked and stored resolved when the endpoint is declared.
   */
  paging?: PagingRules;
}

/**
 * What {@link defineEndpoint} accepts: a spec whose `paging`, when present, forces `kind: "read"`. `G` is
 * inferred from `paging` alone, so a declaration without it stays a plain endpoint. Paging that may be present
 * already forces `kind: "read"`; only paging that is surely present makes a {@link PagedEndpoint}.
 */
type DefineSpec<P extends string, Out, G extends PagingRules | undefined> = EndpointBase<P, Out> & {
  kind: [G] extends [undefined] ? EndpointKind : "read";
  paging?: G;
};

declare const brand: unique symbol;

/** A frozen, validated endpoint declaration. Only {@link defineEndpoint} creates one. */
export interface Endpoint<P extends string, Out> extends Readonly<EndpointSpec<P, Out>> {
  readonly [brand]: true;
}

/** A declaration of a paged read: its paging rules are resolved and frozen. Internal. */
export interface PagedEndpoint<P extends string, Out> extends Endpoint<P, Out> {
  readonly kind: "read";
  readonly paging: ResolvedPagingRules;
}

/**
 * Validates the pacing group names and the paging rules at module load (throws `TrendyolConfigError`), then
 * freezes the spec. A spec with `paging` yields a {@link PagedEndpoint}.
 */
export function defineEndpoint<
  const P extends string,
  Out,
  G extends PagingRules | undefined = undefined,
>(
  spec: DefineSpec<P, Out, G>,
): [G] extends [PagingRules] ? PagedEndpoint<P, Out> : Endpoint<P, Out> {
  let pacing = spec.pacing;
  if (pacing !== ENDPOINT_PACING) {
    const groups: readonly unknown[] = Array.isArray(pacing) ? pacing : [pacing];
    // An empty list would leave the endpoint unpaced; `ENDPOINT_PACING` is the way to choose that default.
    if (groups.length === 0) {
      throw new TrendyolConfigError("`pacing` needs at least one group or `ENDPOINT_PACING`");
    }
    for (const group of groups) assertPacingGroup(group);
    // Copy, so the caller's array cannot change the declaration after validation.
    // The cast is needed because the non-empty tuple type is erased at runtime.
    if (Array.isArray(pacing)) pacing = Object.freeze([...pacing]) as typeof pacing;
  }
  if (spec.paging === undefined) {
    const { paging: _none, ...plain } = spec;
    return Object.freeze({ ...plain, pacing }) as never;
  }
  if (spec.kind !== "read") {
    throw new TrendyolConfigError("`paging` is only allowed on a `read` endpoint");
  }
  return Object.freeze({ ...spec, pacing, paging: resolvePagingRules(spec.paging) }) as never;
}

// --- call -------------------------------------------------------------------

type ParamsInput<P extends string> = keyof ParamsOf<P> extends never
  ? { params?: undefined }
  : { params: ParamsOf<P> };

export type CallInput<P extends string> = ParamsInput<P> & {
  query?: Record<string, QueryValue>;
  /** JSON-serialized. Mutually exclusive with `form`. */
  body?: unknown;
  /** Multipart body, sent as is. */
  form?: FormData;
  /** Per-call headers, such as the catalog storefront header. Must not set protected headers. */
  headers?: Record<string, string>;
};

/** Filters of a paged read. The paging helper owns `page`, `size` and `nextPageToken`. */
type PagedQuery = Record<string, QueryValue> & {
  page?: never;
  size?: never;
  nextPageToken?: never;
};

/** {@link CallInput} of a paged read: no body, and a query without the paging keys. */
export type PagedInput<P extends string> = ParamsInput<P> & {
  query?: PagedQuery;
  headers?: Record<string, string>;
};

/**
 * Calls a declared endpoint through the executor in the client's context (ADR-0010, ADR-0012). The client owns
 * everything behind it: path building, pacing (keyed by the template), the `kind` policy for `outcomeUnknown` and
 * `writeAccepted`, retry on 429, error mapping and response parsing. Throws `TrendyolConfigError` for a client
 * this copy of the package did not create.
 */
export function callEndpoint<P extends string, Out>(
  client: TrendyolClient,
  endpoint: Endpoint<P, Out>,
  input: CallInput<P>,
  options?: CallOptions,
): Promise<Out> {
  return contextOf(client).execute(endpoint, input, options);
}

/**
 * The pages of one paged read, bound to `input`: validate the filters once, then call this, because a page
 * token is only valid with the same filters. The helper adds `page` and `size` (and `nextPageToken` when the
 * endpoint uses page tokens) after the filters, and hands each page fetch the per-call `signal` and `retry`.
 */
export function pagedReads<P extends string, Out extends PagedContent>(
  client: TrendyolClient,
  endpoint: PagedEndpoint<P, Out>,
  input: PagedInput<P>,
): PagedPages<Out> {
  return pagedListing(({ page, size, nextPageToken }, options) => {
    const query = {
      ...input.query,
      page,
      size,
      ...(endpoint.paging.pageTokens && nextPageToken !== undefined && { nextPageToken }),
    };
    return callEndpoint(client, endpoint, { ...input, query } as CallInput<P>, options);
  }, endpoint.paging);
}
