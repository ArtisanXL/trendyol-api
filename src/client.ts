import { DEFAULT_BASE_URL, stripTrailingSlashes } from "./base-urls.ts";
import { CatalogApi } from "./catalog.ts";
import { ClaimsApi } from "./claims.ts";
import { type Clock, resolveClock } from "./clock.ts";
import { MAX_LOOKBACK_DAYS } from "./dates.ts";
import { type CallInput, type CallOptions, type Endpoint, EXECUTE } from "./endpoint.ts";
import {
  TrendyolApiError,
  TrendyolConfigError,
  TrendyolForbiddenError,
  TrendyolMalformedResponseError,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRedirectError,
  TrendyolRequestError,
  TrendyolResponseTooLargeError,
  TrendyolTimeoutError,
  TrendyolUnauthorizedError,
} from "./errors.ts";
import { FinanceApi } from "./finance.ts";
import { InvoicesApi } from "./invoices.ts";
import { LocationApi } from "./location.ts";
import { OrdersApi } from "./orders.ts";
import { assertSafePath, buildPath } from "./path.ts";
import { ProductsApi } from "./products.ts";
import { QuestionsApi } from "./questions.ts";
import {
  DEFAULT_RATE_LIMIT,
  ENDPOINT_PACING,
  type EndpointPacing,
  isPacingGroup,
  isPacingTier,
  Pacer,
  type PacingGroup,
  type PacingOptions,
  type PacingSpec,
  type PacingWindow,
  type RateLimit,
  resolvePacingLimit,
} from "./rate-limit.ts";
import { SellerApi } from "./seller.ts";
import { WebhooksApi } from "./webhooks.ts";

export { DEFAULT_BASE_URL, STAGE_BASE_URL } from "./base-urls.ts";
export const DEFAULT_INTEGRATOR_NAME = "SelfIntegration";
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_RETRIES = 4;
export const DEFAULT_MAX_RESPONSE_BYTES = 20_000_000;

const SELLER_ID_PATTERN = /^[0-9]{1,12}$/;
const BACKOFF_BASE_MS = 1_000;
const BACKOFF_CAP_MS = 30_000;
const BACKOFF_JITTER_MS = 250;
const MAX_RETRY_AFTER_SECONDS = 3_600;
const PROTECTED_HEADERS = new Set(["authorization", "user-agent", "content-type"]);

function protectedHeader(headers: Record<string, string> | undefined): string | undefined {
  return Object.keys(headers ?? {}).find((name) => PROTECTED_HEADERS.has(name.toLowerCase()));
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type QueryValue = string | number | boolean | null | undefined;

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

/** Rejects an unknown group up front, so it fails even when pacing is switched off (`rateLimit: false`). */
function assertKnownPacingGroups(pacing: RequestOptions["pacing"]): void {
  if (pacing === undefined || pacing === ENDPOINT_PACING) return;
  // A JS caller can pass `null` (or `null` entries); treat it like any other unknown group.
  for (const spec of Array.isArray(pacing) ? pacing : [pacing]) {
    const group: unknown = (spec as PacingSpec | null)?.group;
    if (!isPacingGroup(group)) {
      throw new TrendyolConfigError(`Unknown pacing group \`${String(group)}\``);
    }
  }
}

/** One prepared call, handed to `#send` by the raw front door and by the endpoint executor. */
interface SendPlan {
  method: HttpMethod;
  url: string;
  /** Caller headers, already checked against the protected set. */
  headers: Record<string, string> | undefined;
  body: unknown;
  form: FormData | undefined;
  windows: PacingWindow[];
  /** A lost response leaves the outcome unknown. */
  isWrite: boolean;
  signal?: AbortSignal;
  maxRetries: number;
}

function toSpecs(pacing: PacingGroup | readonly PacingGroup[]): PacingSpec[] {
  const groups: readonly PacingGroup[] = Array.isArray(pacing) ? pacing : [pacing as PacingGroup];
  return groups.map((group) => ({ group }));
}

export class TrendyolClient {
  readonly sellerId: string;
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
  readonly #authorization: string;
  readonly #userAgent: string;
  readonly #baseUrl: string;
  readonly #timeoutMs: number;
  readonly #maxRetries: number;
  readonly #maxResponseBytes: number;
  readonly #pacer: Pacer | undefined;
  readonly #pacing: PacingOptions | undefined;
  readonly #defaultHeaders: Record<string, string>;
  readonly #defaultRateLimit: RateLimit | undefined;
  readonly #fetch: typeof globalThis.fetch;
  readonly #clock: Clock;
  readonly #random: () => number;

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
    const rateLimit = options.rateLimit ?? DEFAULT_RATE_LIMIT;
    if (rateLimit && (!(rateLimit.limit >= 1) || !(rateLimit.windowMs > 0))) {
      throw new TrendyolConfigError("`rateLimit` needs a limit >= 1 and a positive windowMs");
    }

    if (options.pacing?.tier !== undefined && !isPacingTier(options.pacing.tier)) {
      throw new TrendyolConfigError("`pacing.tier` must be 50k, 75k, 150k, 500k or unlimited");
    }
    for (const [group, limit] of Object.entries(options.pacing?.groups ?? {})) {
      if (!isPacingGroup(group)) {
        throw new TrendyolConfigError(`\`pacing.groups.${group}\` is not a known pacing group`);
      }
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
    if (options.clock && (options.now !== undefined || options.sleep !== undefined)) {
      throw new TrendyolConfigError("Pass either `clock` or `now`/`sleep`, not both");
    }

    this.sellerId = sellerId;
    this.maxLookbackDays = maxLookbackDays;
    this.#authorization = `Basic ${Buffer.from(`${options.apiKey}:${options.apiSecret}`).toString("base64")}`;
    this.#userAgent = `${sellerId} - ${options.integratorName ?? DEFAULT_INTEGRATOR_NAME}`;
    this.#baseUrl = stripTrailingSlashes(options.baseUrl ?? DEFAULT_BASE_URL);
    this.#timeoutMs = timeoutMs;
    this.#maxRetries = maxRetries;
    this.#maxResponseBytes = maxResponseBytes;
    this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    const clock = resolveClock(options);
    this.#clock = clock;
    this.#random = options.random ?? Math.random;
    this.#pacer = rateLimit
      ? new Pacer(
          () => clock.now(),
          (ms, signal) => clock.sleep(ms, signal),
        )
      : undefined;
    this.#defaultRateLimit = rateLimit || undefined;
    this.#pacing = options.pacing;
    this.#defaultHeaders = { ...options.headers };
  }

  /** The effective base URL, without trailing slashes. Read-only: it is the very value requests are built from. */
  get baseUrl(): string {
    return this.#baseUrl;
  }

  /** Epoch milliseconds from the injected clock. */
  now(): number {
    return this.#clock.now();
  }

  /**
   * Raw front door. The verb decides the kind (`GET` is a read, anything else a write) and the default
   * pacing key is the resolved path. Declared endpoints (`defineEndpoint`) choose both explicitly.
   */
  async request<T = unknown>(
    method: HttpMethod,
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    const url = this.#buildUrl(path, options.query);
    this.#assertCallInput(options.headers, options.body, options.form);
    assertKnownPacingGroups(options.pacing);
    const pacingKey = `${method} ${new URL(url).pathname}`;
    const payload = await this.#send({
      method,
      url,
      headers: options.headers,
      body: options.body,
      form: options.form,
      windows: this.#windowsFor(pacingKey, options.pacing),
      isWrite: method !== "GET",
      ...(options.signal && { signal: options.signal }),
      maxRetries: options.retry === false ? 0 : this.#maxRetries,
    });
    return payload as T;
  }

  /**
   * Executor behind `callEndpoint`. Symbol-keyed so it stays out of the public API.
   * @internal
   */
  async [EXECUTE]<P extends string, Out>(
    endpoint: Endpoint<P, Out>,
    input: CallInput<P>,
    options: CallOptions = {},
  ): Promise<Out> {
    const params = { ...(input.params as Record<string, string | number> | undefined) };
    const path = buildPath(
      endpoint.path,
      { ...params, sellerId: this.sellerId },
      endpoint.numeric as readonly string[] | undefined,
    );
    const url = this.#buildUrl(path, input.query);
    const headers = { ...endpoint.headers?.({ sellerId: this.sellerId }), ...input.headers };
    this.#assertCallInput(headers, input.body, input.form);
    const pacing = endpoint.pacing === ENDPOINT_PACING ? undefined : toSpecs(endpoint.pacing);
    const payload = await this.#send({
      method: endpoint.method,
      url,
      headers,
      body: input.body,
      form: input.form,
      // The key is the template, so per-id paths share one window and the pacer's map cannot grow.
      windows: this.#windowsFor(
        `${endpoint.method} ${endpoint.path}`,
        pacing,
        endpoint.minIntervalMs,
      ),
      isWrite: endpoint.kind === "write",
      ...(options.signal && { signal: options.signal }),
      maxRetries: options.retry === false ? 0 : this.#maxRetries,
    });
    const response = endpoint.response;
    if (response.mode === "none") return undefined as Out;
    if (response.mode === "raw") return response.parse(payload);
    const parsed = response.schema.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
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

  /** Sends one prepared call: pacing, timeout, redirect refusal, 429 backoff, size cap and error mapping. */
  async #send(plan: SendPlan): Promise<unknown> {
    const { method, url, windows, isWrite, maxRetries } = plan;
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...this.#defaultHeaders,
      ...plan.headers,
      Authorization: this.#authorization,
      "User-Agent": this.#userAgent,
    };
    let body: string | FormData | undefined;
    if (plan.form !== undefined) {
      body = plan.form;
    } else if (plan.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(plan.body);
    }

    for (let retry = 0; ; retry++) {
      plan.signal?.throwIfAborted();
      for (const window of windows) {
        await this.#pacer?.acquire(window.key, window.rateLimit, window.minIntervalMs, plan.signal);
      }
      plan.signal?.throwIfAborted();

      const timeout = this.#clock.timeout(this.#timeoutMs);
      const signal = plan.signal ? AbortSignal.any([plan.signal, timeout]) : timeout;
      const failure = (error: unknown): unknown => {
        if (plan.signal?.aborted) return error;
        if (timeout.aborted) {
          return new TrendyolTimeoutError(this.#timeoutMs, { outcomeUnknown: isWrite });
        }
        return new TrendyolNetworkError(error, { outcomeUnknown: isWrite });
      };

      let response: Response;
      try {
        // "manual" never follows a redirect; a 3xx is refused below.
        response = await this.#fetch(url, {
          method,
          headers,
          signal,
          redirect: "manual",
          ...(body !== undefined && { body }),
        });
      } catch (error) {
        throw failure(error);
      }

      if (
        (response.type as string) === "opaqueredirect" ||
        response.status === 0 ||
        (response.status >= 300 && response.status < 400)
      ) {
        await discard(response);
        throw new TrendyolRedirectError(response.status);
      }

      if (response.status === 429 && retry < maxRetries) {
        const retryAfter = response.headers.get("retry-after");
        await discard(response);
        // The caller's abort ends the backoff at once, with the same error as the check before the retry.
        await this.#clock.sleep(this.#backoffMs(retry, retryAfter), plan.signal);
        continue;
      }

      let payload: unknown;
      try {
        // Only a 2xx write may already have happened; a refused 429 or 4xx proves the write did not apply.
        payload = await this.#readBody(response, isWrite && response.ok);
      } catch (error) {
        if (!(error instanceof TrendyolResponseTooLargeError)) throw failure(error);
        // Only a 2xx is refused as too large. On any other status the caller acts on the error class the
        // status maps to below, so an oversized error body is dropped instead of hiding that class.
        if (response.ok) throw error;
      }

      if (!response.ok) {
        const init = { status: response.status, method, url, body: payload };
        if (response.status === 401) throw new TrendyolUnauthorizedError(init);
        if (response.status === 403) throw new TrendyolForbiddenError(init);
        if (response.status === 429) throw new TrendyolRateLimitError(init);
        throw new TrendyolApiError(init);
      }
      return payload;
    }
  }

  /** Waits `ms` on the client's clock. For polling helpers; rejects as soon as `signal` aborts, even mid-sleep. */
  async wait(ms: number, signal?: AbortSignal): Promise<void> {
    await this.#clock.sleep(ms, signal);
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

  #windowsFor(
    pacingKey: string,
    pacing: RequestOptions["pacing"],
    // Only declared endpoints have a minimum interval; raw calls pass none.
    minIntervalMs?: number,
  ): PacingWindow[] {
    if (!this.#pacer) return [];
    if (pacing === undefined || pacing === ENDPOINT_PACING) {
      return this.#defaultRateLimit
        ? [{ key: pacingKey, rateLimit: this.#defaultRateLimit, minIntervalMs }]
        : [];
    }
    const specs = Array.isArray(pacing) ? pacing : [pacing];
    const windows: PacingWindow[] = [];
    for (const spec of specs as readonly PacingSpec[]) {
      const rateLimit = resolvePacingLimit(spec, this.#pacing);
      if (rateLimit) {
        // minIntervalMs belongs to the first window only; the others are plain limits.
        windows.push({
          key: spec.group,
          rateLimit,
          minIntervalMs: windows.length === 0 ? minIntervalMs : undefined,
        });
      }
    }
    return windows;
  }

  #buildUrl(path: string, query?: Record<string, QueryValue>): string {
    assertSafePath(path);
    const url = new URL(`${this.#baseUrl}/${path.replace(/^\/+/, "")}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    return url.toString();
  }

  #backoffMs(retry: number, retryAfter: string | null): number {
    if (retryAfter !== null && /^[0-9]{1,6}$/.test(retryAfter)) {
      return Math.min(Math.min(Number(retryAfter), MAX_RETRY_AFTER_SECONDS) * 1000, BACKOFF_CAP_MS);
    }
    return (
      Math.min(BACKOFF_BASE_MS * 2 ** retry, BACKOFF_CAP_MS) +
      Math.floor(this.#random() * BACKOFF_JITTER_MS)
    );
  }

  async #readBody(response: Response, outcomeUnknown: boolean): Promise<unknown> {
    const declared = Number(response.headers.get("content-length"));
    if (declared > this.#maxResponseBytes) {
      await discard(response);
      throw new TrendyolResponseTooLargeError(this.#maxResponseBytes, { outcomeUnknown });
    }
    const reader = response.body?.getReader();
    if (!reader) return undefined;

    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > this.#maxResponseBytes) {
        await reader.cancel().catch(() => undefined);
        throw new TrendyolResponseTooLargeError(this.#maxResponseBytes, {
          outcomeUnknown,
        });
      }
      chunks.push(value);
    }
    const text = Buffer.concat(chunks).toString("utf8");
    if (!text) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
}

async function discard(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // the body was already consumed or closed
  }
}
