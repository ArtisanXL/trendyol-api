import { DEFAULT_BASE_URL, stripTrailingSlashes } from "./base-urls.ts";
import type { CallOptions } from "./call-options.ts";
import { CatalogApi } from "./catalog.ts";
import { ClaimsApi } from "./claims.ts";
import { contextOf, registerContext } from "./client-context.ts";
import { type Clock, resolveClock } from "./clock.ts";
import { MAX_LOOKBACK_DAYS } from "./dates.ts";
import { type EndpointKind, type ResponseMode, raw } from "./endpoint.ts";
import {
  TrendyolConfigError,
  TrendyolMalformedResponseError,
  TrendyolRequestError,
} from "./errors.ts";
import { FinanceApi } from "./finance.ts";
import { reportForgivenValues } from "./forgiven-values.ts";
import { InvoicesApi } from "./invoices.ts";
import { LocationApi } from "./location.ts";
import { OrdersApi } from "./orders.ts";
import { assertSafePath, buildPath } from "./path.ts";
import { ProductsApi } from "./products.ts";
import { QuestionsApi } from "./questions.ts";
import {
  assertPacingGroup,
  DEFAULT_RATE_LIMIT,
  ENDPOINT_PACING,
  type EndpointPacing,
  isPacingTier,
  Pacer,
  type PacingChoice,
  type PacingConfig,
  type PacingGroup,
  type PacingOptions,
  type PacingSpec,
  pacingWindows,
  type RateLimit,
  TIERS,
} from "./rate-limit.ts";
import { SellerApi } from "./seller.ts";
import { createTransport, type Transport } from "./transport.ts";
import { WebhooksApi } from "./webhooks.ts";

export { DEFAULT_BASE_URL, STAGE_BASE_URL } from "./base-urls.ts";
// Option defaults. Internal (ADR-0012): the README documents the values, and they may change in a minor release.
export const DEFAULT_INTEGRATOR_NAME = "SelfIntegration";
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_RETRIES = 4;
export const DEFAULT_MAX_RESPONSE_BYTES = 20_000_000;

const SELLER_ID_PATTERN = /^[0-9]{1,12}$/;
const PROTECTED_HEADERS = new Set(["authorization", "user-agent", "content-type"]);

/**
 * `value` if it is a usable base URL: absolute, `http:` or `https:`, and free of credentials, query string
 * and fragment (an empty `?` or `#` counts). Otherwise throws `TrendyolConfigError` at construction, so a bad
 * `baseUrl` never waits for the first request.
 */
function checkBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TrendyolConfigError("`baseUrl` must be an absolute URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TrendyolConfigError("`baseUrl` must use http or https");
  }
  if (url.username !== "" || url.password !== "") {
    throw new TrendyolConfigError("`baseUrl` must not contain credentials");
  }
  // `href` keeps an empty `#` or `?` that `hash` and `search` report as "". With the fragment refused first,
  // any `?` left in `href` starts the query.
  if (url.href.includes("#"))
    throw new TrendyolConfigError("`baseUrl` must not contain a fragment");
  if (url.href.includes("?")) {
    throw new TrendyolConfigError("`baseUrl` must not contain a query string");
  }
  return value;
}

/** `a, b or c`. */
function listOf(values: readonly string[]): string {
  return values.length < 2
    ? values.join("")
    : `${values.slice(0, -1).join(", ")} or ${values.at(-1)}`;
}

function protectedHeader(headers: Record<string, string> | undefined): string | undefined {
  return Object.keys(headers ?? {}).find((name) => PROTECTED_HEADERS.has(name.toLowerCase()));
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type QueryValue = string | number | boolean | null | undefined;

/**
 * One report of `onForgivenField`: where an answer lost data to the leniency rule. It never carries the value
 * itself, a seller id, a record id or a query value (ADR-0005).
 *
 * Semver: the four keys and their types, the `operation` format and the `path` format are promised. A single
 * `path` string is not: it may change in a minor release when a schema changes or Trendyol renames a key, with
 * a changelog note.
 */
export interface ForgivenField {
  /**
   * The HTTP method and the endpoint's unresolved path template, such as
   * `"GET order/sellers/{sellerId}/orders/stream"`: the same string as the per-endpoint pacing key.
   */
  operation: string;
  /**
   * Where in the answer, in dot notation with Trendyol's wire key names (before any renaming by the client);
   * `[]` marks list items, with no index and no value. A paged answer's envelope appears as sent, such as
   * `content[].lines[].lineUnitPrice`.
   */
  path: string;
  /**
   * - `"wrong-type"`: a value the client could not read, passed on as `undefined` (a list as `[]`);
   * - `"dropped-object"`: a nested single object passed on as `undefined`, because it was not an object or its
   *   own key was broken; nothing inside it is reported;
   * - `"dropped-entry"`: entries left out of a list, such as unreadable ids or inventory variants without a
   *   usable barcode.
   */
  reason: "wrong-type" | "dropped-object" | "dropped-entry";
  /** How often this path and reason occurred in this one answer; for `"dropped-entry"`, the entries dropped. */
  count: number;
}

export interface TrendyolClientOptions {
  /** Numeric seller (supplier) ID, 1 to 12 digits. */
  sellerId: string | number;
  apiKey: string;
  apiSecret: string;
  /** Sent as `User-Agent: {sellerId} - {integratorName}`, which Trendyol requires. */
  integratorName?: string;
  baseUrl?: string;
  /** Per-attempt timeout, covering the response body. */
  timeoutMs?: number;
  /** How often a 429 is retried before `TrendyolRateLimitError` is thrown. Default 4. */
  maxRetries?: number;
  /** Responses larger than this many bytes are refused. Default 20 MB. */
  maxResponseBytes?: number;
  /** Per-endpoint pacing. Default 50 requests per 10 seconds; `false` disables it. */
  rateLimit?: RateLimit | false;
  /**
   * Pacing of requests that name a service group (write endpoints). `tier` picks the built-in group limits
   * (default `"50k"`); `groups` overrides single groups. Ignored when `rateLimit` is `false`.
   */
  pacing?: PacingOptions;
  /**
   * Default headers on every request. Must not set `Authorization`, `User-Agent` or `Content-Type`.
   * Per-request headers win over these.
   */
  headers?: Record<string, string>;
  fetch?: typeof globalThis.fetch;
  /**
   * Source of time: `now`, every sleep (retry backoff, pacing, `wait`) and the per-attempt timeout
   * signal. Default: a real clock (`Date.now`, `setTimeout`, `AbortSignal.timeout`). Pass the virtual
   * clock from `./testing` in tests. Cannot be combined with `now` or `sleep`.
   */
  clock?: Clock;
  /** Injectable for tests. Superseded by `clock`, which also owns the timeout. */
  sleep?: (ms: number) => Promise<void>;
  /** Returns a number in [0, 1), like `Math.random`. Injectable for tests. */
  random?: () => number;
  /** Returns epoch milliseconds. Injectable for tests. Superseded by `clock`. */
  now?: () => number;
  /**
   * How many days back a `startDate` may reach in the order stream, claims and finance windows.
   * Default 85. Raise it for a one-off historical backfill; the other window rules still apply.
   */
  maxLookbackDays?: number;
  /**
   * Called for each forgiven value in an answer: a value in a forgiving field that was neither absent nor
   * `null` but that the client could not read, and so passed on as absent, or a list entry or nested object it
   * left out. Absent and `null` values, numeric strings read as numbers, `""` in an id field and opaque values
   * are not reported. The report names the operation and the field path, never the value (ADR-0013).
   *
   * Fires once per distinct `path` and `reason` per successfully parsed answer, with a `count`. Every page of a
   * paged walk or stream reports on its own, and `waitForBatch` reports on every poll. An answer that throws
   * `TrendyolMalformedResponseError` reports nothing, and neither do raw `client.request` calls or calls that
   * read no body. The callback runs synchronously and its return value is ignored (a promise is not awaited);
   * anything it throws is swallowed, so catch inside it if you care. Without it, no extra work is done.
   */
  onForgivenField?: (field: ForgivenField) => void;
}

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  /** JSON-serialized. Mutually exclusive with `form`. */
  body?: unknown;
  /**
   * Multipart body. Sent as is: no JSON serialization and no `Content-Type`, so `fetch` adds the multipart
   * boundary itself. `FormData` is buffered, so a 429 retry resends it unchanged.
   */
  form?: FormData;
  /** Extra headers. Must not set `Authorization`, `User-Agent` or `Content-Type`. */
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /**
   * Service-group pacing; when set, it replaces the default per-endpoint window. Pass
   * `ENDPOINT_PACING` (`"per-endpoint"`) to choose the per-endpoint default on purpose, for calls Trendyol
   * documents no group for.
   */
  pacing?: PacingSpec | readonly PacingSpec[] | EndpointPacing;
  /** `false` disables the 429 retry for this call, so the first 429 throws `TrendyolRateLimitError`. */
  retry?: boolean;
}

/**
 * What the executor runs: a declaration from `defineEndpoint`, or the throwaway one a raw call builds. A raw
 * declaration's `path` is already resolved, so it is not run through `buildPath` (a literal `{x}` is no
 * placeholder), and its default pacing key is the resolved path.
 */
interface Declaration<Out> {
  readonly method: HttpMethod;
  readonly path: string;
  readonly kind: EndpointKind;
  readonly pacing: PacingChoice;
  readonly response: ResponseMode<Out>;
  readonly numeric?: readonly string[] | undefined;
  readonly minIntervalMs?: number | undefined;
  readonly headers?: ((context: { sellerId: string }) => Record<string, string>) | undefined;
  readonly resolved?: true;
}

/** The call input the executor reads; `CallInput` and `RequestOptions` both fit it. */
interface ExecuteInput {
  readonly params?: Readonly<Record<string, string | number>> | undefined;
  readonly query?: Record<string, QueryValue> | undefined;
  readonly body?: unknown;
  readonly form?: FormData | undefined;
  readonly headers?: Record<string, string> | undefined;
}

/** A raw call's pacing as declaration groups. Unknown groups are left for `pacingWindows` to reject. */
function rawPacing(pacing: RequestOptions["pacing"]): PacingChoice {
  if (pacing === undefined || pacing === ENDPOINT_PACING) return ENDPOINT_PACING;
  // A JS caller can pass `null` (or `null` entries); its group is then `undefined`, an unknown group.
  const specs: readonly (PacingSpec | null)[] = Array.isArray(pacing)
    ? pacing
    : [pacing as PacingSpec];
  return specs.map((spec) => spec?.group as PacingGroup);
}

const passThrough = raw((payload: unknown) => payload);

export class TrendyolClient {
  readonly sellerId: string;
  /**
   * The resolved `maxLookbackDays` option: how many days back a `startDate` may reach in the order stream,
   * claims and finance windows. Public on purpose (ADR-0012), so callers can build windows that pass.
   */
  readonly maxLookbackDays: number;
  readonly products: ProductsApi = new ProductsApi(this);
  readonly orders: OrdersApi = new OrdersApi(this);
  readonly invoices: InvoicesApi = new InvoicesApi(this);
  readonly claims: ClaimsApi = new ClaimsApi(this);
  readonly questions: QuestionsApi = new QuestionsApi(this);
  readonly finance: FinanceApi = new FinanceApi(this);
  readonly seller: SellerApi = new SellerApi(this);
  readonly location: LocationApi = new LocationApi(this);
  readonly catalog: CatalogApi = new CatalogApi(this);
  readonly webhooks: WebhooksApi = new WebhooksApi(this);
  readonly #maxRetries: number;
  readonly #pacingConfig: PacingConfig;
  readonly #transport: Transport;
  readonly #onForgivenField: ((field: ForgivenField) => void) | undefined;

  constructor(options: TrendyolClientOptions) {
    const sellerId = String(options.sellerId).trim();
    if (!SELLER_ID_PATTERN.test(sellerId)) {
      throw new TrendyolConfigError("`sellerId` must be a numeric ID of 1 to 12 digits");
    }
    if (!options.apiKey) throw new TrendyolConfigError("`apiKey` is required");
    if (!options.apiSecret) throw new TrendyolConfigError("`apiSecret` is required");

    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new TrendyolConfigError("`timeoutMs` must be a positive number");
    }
    const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    if (!Number.isInteger(maxRetries) || maxRetries < 0) {
      throw new TrendyolConfigError("`maxRetries` must be a non-negative integer");
    }
    const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
    if (!Number.isFinite(maxResponseBytes) || maxResponseBytes <= 0) {
      throw new TrendyolConfigError("`maxResponseBytes` must be a positive number");
    }
    const maxLookbackDays = options.maxLookbackDays ?? MAX_LOOKBACK_DAYS;
    if (!Number.isFinite(maxLookbackDays) || maxLookbackDays <= 0) {
      throw new TrendyolConfigError("`maxLookbackDays` must be a positive number");
    }
    const baseUrl = stripTrailingSlashes(checkBaseUrl(options.baseUrl ?? DEFAULT_BASE_URL));
    const rateLimit = options.rateLimit ?? DEFAULT_RATE_LIMIT;
    if (rateLimit && (!(rateLimit.limit >= 1) || !(rateLimit.windowMs > 0))) {
      throw new TrendyolConfigError("`rateLimit` needs a limit >= 1 and a positive windowMs");
    }

    if (options.pacing?.tier !== undefined && !isPacingTier(options.pacing.tier)) {
      throw new TrendyolConfigError(`\`pacing.tier\` must be ${listOf(TIERS)}`);
    }
    for (const [group, limit] of Object.entries(options.pacing?.groups ?? {})) {
      assertPacingGroup(group, "pacing.groups");
      if (limit && (!(limit.limit >= 1) || !((limit.windowMs ?? 1) > 0))) {
        throw new TrendyolConfigError(
          `\`pacing.groups.${group}\` needs a limit >= 1 and a windowMs`,
        );
      }
    }
    const forbidden = protectedHeader(options.headers);
    if (forbidden) {
      throw new TrendyolConfigError(`\`headers\` must not set ${forbidden}`);
    }
    if (options.onForgivenField !== undefined && typeof options.onForgivenField !== "function") {
      throw new TrendyolConfigError("`onForgivenField` must be a function");
    }
    if (options.clock && (options.now !== undefined || options.sleep !== undefined)) {
      throw new TrendyolConfigError("Pass either `clock` or `now`/`sleep`, not both");
    }

    this.sellerId = sellerId;
    this.maxLookbackDays = maxLookbackDays;
    this.#maxRetries = maxRetries;
    this.#pacingConfig = { rateLimit, pacing: options.pacing };
    this.#onForgivenField = options.onForgivenField;
    const clock = resolveClock(options);
    registerContext(this, {
      clock,
      lookbackDays: maxLookbackDays,
      baseUrl,
      execute: (endpoint, input, callOptions = {}) =>
        this.#execute(endpoint, input as ExecuteInput, callOptions),
    });
    this.#transport = createTransport({
      fetch: options.fetch ?? ((input, init) => globalThis.fetch(input, init)),
      clock,
      random: options.random ?? Math.random,
      timeoutMs,
      maxResponseBytes,
      pacer: rateLimit
        ? new Pacer(
            () => clock.now(),
            (ms, signal) => clock.sleep(ms, signal),
          )
        : undefined,
      defaultHeaders: { ...options.headers },
      fixedHeaders: {
        Authorization: `Basic ${Buffer.from(`${options.apiKey}:${options.apiSecret}`).toString("base64")}`,
        "User-Agent": `${sellerId} - ${options.integratorName ?? DEFAULT_INTEGRATOR_NAME}`,
      },
    });
  }

  /** The effective base URL, without trailing slashes. Read-only: it is the very value requests are built from. */
  get baseUrl(): string {
    return contextOf(this).baseUrl;
  }

  /**
   * Raw front door. The call runs through the executor as a throwaway declaration: the verb decides the kind
   * (`GET` is a read, anything else a write), the default pacing key is the resolved path, and the payload is
   * returned unparsed. Declared endpoints (`defineEndpoint`) choose kind and key explicitly.
   */
  async request<T = unknown>(
    method: HttpMethod,
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    const declaration: Declaration<unknown> = {
      method,
      path,
      kind: method === "GET" ? "read" : "write",
      pacing: rawPacing(options.pacing),
      response: passThrough,
      resolved: true,
    };
    // `RequestOptions` carries both the call input (query, body, form, headers) and the call options.
    const input: ExecuteInput = options;
    return (await this.#execute(declaration, input, options)) as T;
  }

  /** The one send path: path and URL, input checks, pacing windows, transport and response parsing. */
  async #execute<Out>(
    declaration: Declaration<Out>,
    input: ExecuteInput,
    options: CallOptions,
  ): Promise<Out> {
    const { method } = declaration;
    const path = declaration.resolved
      ? declaration.path
      : buildPath(
          declaration.path,
          { ...input.params, sellerId: this.sellerId },
          declaration.numeric,
        );
    const url = this.#buildUrl(path, input.query);
    const headers = { ...declaration.headers?.({ sellerId: this.sellerId }), ...input.headers };
    this.#assertCallInput(headers, input.body, input.form);
    // A declaration's key is its template, so per-id paths share one window; a raw call's is the resolved path.
    const pacingKey = declaration.resolved
      ? `${method} ${new URL(url).pathname}`
      : `${method} ${declaration.path}`;
    const payload = await this.#transport.send({
      method,
      url,
      kind: declaration.kind,
      windows: pacingWindows(
        pacingKey,
        declaration.pacing,
        declaration.minIntervalMs,
        this.#pacingConfig,
      ),
      headers,
      body: input.body,
      form: input.form,
      signal: options.signal,
      maxRetries: options.retry === false ? 0 : this.#maxRetries,
    });
    const response = declaration.response;
    if (response.mode === "none") return undefined as Out;
    if (response.mode === "raw") return response.parse(payload);
    const parsed = response.schema.safeParse(payload);
    // The transport hands over only a 2xx payload: an unreadable write answer is an accepted write (ADR-0002).
    if (!parsed.success) {
      throw new TrendyolMalformedResponseError({ writeAccepted: declaration.kind === "write" });
    }
    if (this.#onForgivenField) {
      // Only declarations parse with a schema, so `declaration.path` is the unresolved template here.
      reportForgivenValues(
        response.schema,
        payload,
        `${method} ${declaration.path}`,
        this.#onForgivenField,
      );
    }
    return parsed.data;
  }

  #assertCallInput(
    headers: Record<string, string> | undefined,
    body: unknown,
    form: FormData | undefined,
  ): void {
    const forbidden = protectedHeader(headers);
    if (forbidden) {
      throw new TrendyolRequestError(`\`headers\` must not set ${forbidden}`);
    }
    if (body !== undefined && form !== undefined) {
      throw new TrendyolRequestError("Pass either `body` or `form`, not both");
    }
  }

  get<T = unknown>(path: string, options?: Omit<RequestOptions, "body">): Promise<T> {
    return this.request<T>("GET", path, options);
  }

  post<T = unknown>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>("POST", path, options);
  }

  put<T = unknown>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>("PUT", path, options);
  }

  patch<T = unknown>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>("PATCH", path, options);
  }

  delete<T = unknown>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>("DELETE", path, options);
  }

  #buildUrl(path: string, query?: Record<string, QueryValue>): string {
    assertSafePath(path);
    const url = new URL(`${contextOf(this).baseUrl}/${path.replace(/^\/+/, "")}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    return url.toString();
  }
}
