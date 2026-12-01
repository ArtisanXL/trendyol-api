export type TrendyolErrorCode =
  | "invalid_config"
  | "invalid_request"
  | "unauthorized"
  | "forbidden"
  | "rate_limited"
  | "timeout"
  | "network"
  | "redirect"
  | "response_too_large"
  | "http_error"
  | "malformed_response";

export class TrendyolError extends Error {
  override name = "TrendyolError";
  readonly code: TrendyolErrorCode;

  constructor(code: TrendyolErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

/** The client was constructed with unusable options. */
export class TrendyolConfigError extends TrendyolError {
  override name = "TrendyolConfigError";

  constructor(message: string) {
    super("invalid_config", message);
  }
}

/** A call was rejected locally, before any request, because its input cannot be valid. */
export class TrendyolRequestError extends TrendyolError {
  override name = "TrendyolRequestError";

  constructor(message: string) {
    super("invalid_request", message);
  }
}

/** The API answered with a non-2xx status. */
export class TrendyolApiError extends TrendyolError {
  override name = "TrendyolApiError";
  readonly status: number;
  readonly method: string;
  readonly url: string;
  readonly body: unknown;

  constructor(
    init: { status: number; method: string; url: string; body: unknown },
    code: TrendyolErrorCode = "http_error",
  ) {
    super(code, `Trendyol API ${init.method} ${init.url} failed with status ${init.status}`);
    this.status = init.status;
    this.method = init.method;
    this.url = init.url;
    this.body = init.body;
  }
}

/** HTTP 401: wrong API key or secret. */
export class TrendyolUnauthorizedError extends TrendyolApiError {
  override name = "TrendyolUnauthorizedError";

  constructor(init: { method: string; url: string; body: unknown }) {
    super({ ...init, status: 401 }, "unauthorized");
  }
}

/** HTTP 403: the IP address or `User-Agent` was rejected, or the key lacks access. */
export class TrendyolForbiddenError extends TrendyolApiError {
  override name = "TrendyolForbiddenError";

  constructor(init: { method: string; url: string; body: unknown }) {
    super({ ...init, status: 403 }, "forbidden");
  }
}

/** HTTP 429 still returned after the configured number of retries. */
export class TrendyolRateLimitError extends TrendyolApiError {
  override name = "TrendyolRateLimitError";

  constructor(init: { method: string; url: string; body: unknown }) {
    super({ ...init, status: 429 }, "rate_limited");
  }
}

export class TrendyolTimeoutError extends TrendyolError {
  override name = "TrendyolTimeoutError";

  constructor(timeoutMs: number) {
    super("timeout", `Trendyol API request timed out after ${timeoutMs}ms`);
  }
}

/** Transport failure before a complete response was received. The cause is attached. */
export class TrendyolNetworkError extends TrendyolError {
  override name = "TrendyolNetworkError";

  constructor(cause: unknown) {
    super("network", "Trendyol API request failed before a response was received", { cause });
  }
}

/** A 3xx response. Redirects are never followed, so credentials cannot reach another host. */
export class TrendyolRedirectError extends TrendyolError {
  override name = "TrendyolRedirectError";

  constructor(status: number) {
    super("redirect", `Trendyol API responded with a redirect (${status}), which is not followed`);
  }
}

export class TrendyolResponseTooLargeError extends TrendyolError {
  override name = "TrendyolResponseTooLargeError";

  constructor(maxBytes: number) {
    super("response_too_large", `Trendyol API response exceeded the ${maxBytes} byte limit`);
  }
}

/** A 2xx response whose body did not match the expected shape. */
export class TrendyolMalformedResponseError extends TrendyolError {
  override name = "TrendyolMalformedResponseError";

  constructor(message = "Trendyol API response did not match the expected shape") {
    super("malformed_response", message);
  }
}
