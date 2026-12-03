import { CatalogApi } from "./catalog.ts";
import { ClaimsApi } from "./claims.ts";
import { MAX_LOOKBACK_DAYS } from "./dates.ts";
import {
  TrendyolApiError,
  TrendyolConfigError,
  TrendyolForbiddenError,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRedirectError,
  TrendyolResponseTooLargeError,
  TrendyolTimeoutError,
  TrendyolUnauthorizedError,
} from "./errors.ts";
import { FinanceApi } from "./finance.ts";
import { LocationApi } from "./location.ts";
import { OrdersApi } from "./orders.ts";
import { ProductsApi } from "./products.ts";
import { DEFAULT_RATE_LIMIT, Pacer, type RateLimit } from "./rate-limit.ts";
import { SellerApi } from "./seller.ts";

export const DEFAULT_BASE_URL = "https://apigw.trendyol.com/integration";
export const DEFAULT_INTEGRATOR_NAME = "SelfIntegration";
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_RETRIES = 4;
export const DEFAULT_MAX_RESPONSE_BYTES = 20_000_000;

const SELLER_ID_PATTERN = /^[0-9]{1,12}$/;
const BACKOFF_BASE_MS = 1_000;
const BACKOFF_CAP_MS = 30_000;
const BACKOFF_JITTER_MS = 250;
const MAX_RETRY_AFTER_SECONDS = 3_600;

function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) end--;
  return value.slice(0, end);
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
  fetch?: typeof globalThis.fetch;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Returns a number in [0, 1), like `Math.random`. Injectable for tests. */
  random?: () => number;
  /** Returns epoch milliseconds. Injectable for tests. */
  now?: () => number;
  /**
   * How many days back a `startDate` may reach in the order stream, claims and finance windows.
   * Default 85. Raise it for a one-off historical backfill; the other window rules still apply.
   */
  maxLookbackDays?: number;
}

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Minimum gap between two requests to this endpoint; ignored when `rateLimit` is `false`. */
  minIntervalMs?: number;
}

export class TrendyolClient {
  readonly sellerId: string;
  readonly maxLookbackDays: number;
  readonly products: ProductsApi = new ProductsApi(this);
  readonly orders: OrdersApi = new OrdersApi(this);
  readonly claims: ClaimsApi = new ClaimsApi(this);
  readonly finance: FinanceApi = new FinanceApi(this);
  readonly seller: SellerApi = new SellerApi(this);
  readonly location: LocationApi = new LocationApi(this);
  readonly catalog: CatalogApi = new CatalogApi(this);
  readonly #authorization: string;
  readonly #userAgent: string;
  readonly #baseUrl: string;
  readonly #timeoutMs: number;
  readonly #maxRetries: number;
  readonly #maxResponseBytes: number;
  readonly #pacer: Pacer | undefined;
  readonly #fetch: typeof globalThis.fetch;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #random: () => number;
  readonly #now: () => number;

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

    this.sellerId = sellerId;
    this.maxLookbackDays = maxLookbackDays;
    this.#authorization = `Basic ${Buffer.from(`${options.apiKey}:${options.apiSecret}`).toString("base64")}`;
    this.#userAgent = `${sellerId} - ${options.integratorName ?? DEFAULT_INTEGRATOR_NAME}`;
    this.#baseUrl = stripTrailingSlashes(options.baseUrl ?? DEFAULT_BASE_URL);
    this.#timeoutMs = timeoutMs;
    this.#maxRetries = maxRetries;
    this.#maxResponseBytes = maxResponseBytes;
    this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.#sleep =
      options.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    this.#random = options.random ?? Math.random;
    this.#now = options.now ?? Date.now;
    this.#pacer = rateLimit ? new Pacer(rateLimit, this.#now, this.#sleep) : undefined;
  }

  /** Epoch milliseconds from the injected clock. */
  now(): number {
    return this.#now();
  }

  async request<T = unknown>(
    method: HttpMethod,
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    const url = this.#buildUrl(path, options.query);
    const pacingKey = `${method} ${new URL(url).pathname}`;
    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: this.#authorization,
      "User-Agent": this.#userAgent,
      ...options.headers,
    };
    let body: string | undefined;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }

    for (let retry = 0; ; retry++) {
      options.signal?.throwIfAborted();
      await this.#pacer?.acquire(pacingKey, options.minIntervalMs);
      options.signal?.throwIfAborted();

      const timeout = AbortSignal.timeout(this.#timeoutMs);
      const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
      const failure = (error: unknown): unknown => {
        if (options.signal?.aborted) return error;
        if (timeout.aborted) return new TrendyolTimeoutError(this.#timeoutMs);
        return new TrendyolNetworkError(error);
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

      if (response.status === 429 && retry < this.#maxRetries) {
        const retryAfter = response.headers.get("retry-after");
        await discard(response);
        await this.#sleep(this.#backoffMs(retry, retryAfter));
        continue;
      }

      let payload: unknown;
      try {
        payload = await this.#readBody(response);
      } catch (error) {
        throw error instanceof TrendyolResponseTooLargeError ? error : failure(error);
      }

      if (!response.ok) {
        const init = { status: response.status, method, url, body: payload };
        if (response.status === 401) throw new TrendyolUnauthorizedError(init);
        if (response.status === 403) throw new TrendyolForbiddenError(init);
        if (response.status === 429) throw new TrendyolRateLimitError(init);
        throw new TrendyolApiError(init);
      }
      return payload as T;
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

  delete<T = unknown>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>("DELETE", path, options);
  }

  #buildUrl(path: string, query?: Record<string, QueryValue>): string {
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

  async #readBody(response: Response): Promise<unknown> {
    const declared = Number(response.headers.get("content-length"));
    if (declared > this.#maxResponseBytes) {
      await discard(response);
      throw new TrendyolResponseTooLargeError(this.#maxResponseBytes);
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
        throw new TrendyolResponseTooLargeError(this.#maxResponseBytes);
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
