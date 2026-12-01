import { TrendyolApiError, TrendyolError, TrendyolTimeoutError } from "./errors.ts";

export const DEFAULT_BASE_URL = "https://apigw.trendyol.com/integration";
export const DEFAULT_INTEGRATOR_NAME = "SelfIntegration";
export const DEFAULT_TIMEOUT_MS = 30_000;

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type QueryValue = string | number | boolean | null | undefined;

export interface TrendyolClientOptions {
  sellerId: string | number;
  apiKey: string;
  apiSecret: string;
  /** Sent as `User-Agent: {sellerId} - {integratorName}`, which Trendyol requires. */
  integratorName?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}

export interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export class TrendyolClient {
  readonly sellerId: string;
  readonly #authorization: string;
  readonly #userAgent: string;
  readonly #baseUrl: string;
  readonly #timeoutMs: number;
  readonly #fetch: typeof globalThis.fetch;

  constructor(options: TrendyolClientOptions) {
    const sellerId = String(options.sellerId).trim();
    if (!sellerId) throw new TrendyolError("`sellerId` is required");
    if (!options.apiKey) throw new TrendyolError("`apiKey` is required");
    if (!options.apiSecret) throw new TrendyolError("`apiSecret` is required");

    this.sellerId = sellerId;
    this.#authorization = `Basic ${Buffer.from(`${options.apiKey}:${options.apiSecret}`).toString("base64")}`;
    this.#userAgent = `${sellerId} - ${options.integratorName ?? DEFAULT_INTEGRATOR_NAME}`;
    this.#baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#fetch = options.fetch ?? globalThis.fetch;
  }

  async request<T = unknown>(
    method: HttpMethod,
    path: string,
    options: RequestOptions = {},
  ): Promise<T> {
    const url = this.#buildUrl(path, options.query);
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

    const timeout = AbortSignal.timeout(this.#timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

    let response: Response;
    try {
      response = await this.#fetch(url, { method, headers, signal, ...(body && { body }) });
    } catch (error) {
      if (timeout.aborted && !options.signal?.aborted)
        throw new TrendyolTimeoutError(this.#timeoutMs);
      throw error;
    }

    const payload = await parseBody(response);
    if (!response.ok) {
      throw new TrendyolApiError({ status: response.status, method, url, body: payload });
    }
    return payload as T;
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
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
