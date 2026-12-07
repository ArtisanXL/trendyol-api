import type * as z from "zod/mini";
import type { HttpMethod, QueryValue, TrendyolClient } from "./client.ts";
import { TrendyolConfigError } from "./errors.ts";
import {
  ENDPOINT_PACING,
  type EndpointPacing,
  isPacingGroup,
  type PacingGroup,
} from "./rate-limit.ts";

/**
 * Whether a lost response leaves the outcome unknown (`write`) or not (`read`). Declared per endpoint, never
 * derived from the HTTP verb: a POST can be a pure read and a GET can issue a resource.
 */
export type EndpointKind = "read" | "write";

/**
 * Per-call controls every endpoint accepts, reads and writes alike. Exported as `WriteOptions` for the
 * methods that have always taken it (a few of them are read-kind endpoints, where the options still apply).
 */
export interface CallOptions {
  signal?: AbortSignal;
  /** `false` throws on the first 429 instead of waiting and resending (ADR-0002). Only exactly `false` disables. */
  retry?: boolean;
}

/** Options every write method accepts. Same type as {@link CallOptions}. */
export type WriteOptions = CallOptions;

// --- response modes ---------------------------------------------------------

/** How the executor turns a 2xx payload into the method's result. */
export type ResponseMode<Out> =
  | { readonly mode: "json"; readonly schema: z.ZodMiniType<Out> }
  | { readonly mode: "none" }
  | { readonly mode: "raw"; readonly parse: (payload: unknown) => Out };

/** Parses the payload with `schema`; a payload it rejects throws `TrendyolMalformedResponseError`. */
export const json = <Out>(schema: z.ZodMiniType<Out>): ResponseMode<Out> => ({
  mode: "json",
  schema,
});

/** The body is ignored and the call resolves `undefined`. */
export const noBody: ResponseMode<void> = { mode: "none" };

/**
 * Escape hatch: `parse` receives the payload untouched and owns its failure behaviour. Use it only where a
 * malformed body must not throw, such as a split result after the write already happened (ADR-0003).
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

export interface EndpointSpec<P extends string, Out> {
  method: HttpMethod;
  /** Template with `{name}` placeholders. Also the pacing key (`${method} ${path}`). */
  path: P;
  /** Decides `outcomeUnknown` and nothing else today (retry stays 429-only for both kinds, ADR-0002). */
  kind: EndpointKind;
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

declare const brand: unique symbol;

/** A frozen, validated endpoint declaration. Only {@link defineEndpoint} creates one. */
export interface Endpoint<P extends string, Out> extends Readonly<EndpointSpec<P, Out>> {
  readonly [brand]: true;
}

/** Validates the pacing group names at module load (throws `TrendyolConfigError`), then freezes the spec. */
export function defineEndpoint<const P extends string, Out>(
  spec: EndpointSpec<P, Out>,
): Endpoint<P, Out> {
  let pacing = spec.pacing;
  if (pacing !== ENDPOINT_PACING) {
    const groups: readonly unknown[] = Array.isArray(pacing) ? pacing : [pacing];
    // An empty list would leave the endpoint unpaced; `ENDPOINT_PACING` is the way to choose that default.
    if (groups.length === 0) {
      throw new TrendyolConfigError("`pacing` needs at least one group or `ENDPOINT_PACING`");
    }
    for (const group of groups) {
      if (!isPacingGroup(group)) {
        throw new TrendyolConfigError(`Unknown pacing group \`${String(group)}\``);
      }
    }
    // Copy, so the caller's array cannot change the declaration after validation.
    // The cast is needed because the non-empty tuple type is erased at runtime.
    if (Array.isArray(pacing)) pacing = Object.freeze([...pacing]) as typeof pacing;
  }
  return Object.freeze({ ...spec, pacing }) as Endpoint<P, Out>;
}

// --- call -------------------------------------------------------------------

export type CallInput<P extends string> = (keyof ParamsOf<P> extends never
  ? { params?: undefined }
  : { params: ParamsOf<P> }) & {
  query?: Record<string, QueryValue>;
  /** JSON-serialized. Mutually exclusive with `form`. */
  body?: unknown;
  /** Multipart body, sent as is. */
  form?: FormData;
  /** Per-call headers, such as the catalog storefront header. Must not set protected headers. */
  headers?: Record<string, string>;
};

/** Internal key of the client's executor. Not re-exported from `index.ts`, so it is not public API. */
export const EXECUTE: unique symbol = Symbol("trendyol.execute");

/**
 * Calls a declared endpoint. The client owns everything behind it: path building, pacing (keyed by the
 * template), the `kind` policy for `outcomeUnknown`, retry on 429, error mapping and response parsing.
 */
export function callEndpoint<P extends string, Out>(
  client: TrendyolClient,
  endpoint: Endpoint<P, Out>,
  input: CallInput<P>,
  options?: CallOptions,
): Promise<Out> {
  return client[EXECUTE](endpoint, input, options);
}
