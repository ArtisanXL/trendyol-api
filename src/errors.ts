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

/** Replaces every query value with `***`, keeping the keys, so the URL is safe to log (ADR-0005). */
export function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    for (const key of [...new Set(parsed.searchParams.keys())]) {
      parsed.searchParams.set(key, "***");
    }
    return parsed.toString().replace(/%2A%2A%2A/g, "***");
  } catch {
    return url.split(/[?#]/, 1)[0] ?? "";
  }
}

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
  /** The request URL with every query value masked as `***`. */
  readonly url: string;
  /**
   * The parsed response body, or `undefined` when it was over `maxResponseBytes`. Request bodies are never
   * attached.
   */
  readonly body: unknown;

  constructor(
    init: { status: number; method: string; url: string; body: unknown },
    code: TrendyolErrorCode = "http_error",
  ) {
    const url = redactUrl(init.url);
    super(code, `Trendyol API ${init.method} ${url} failed with status ${init.status}`);
    this.status = init.status;
    this.method = init.method;
    this.url = url;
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
  /**
   * True for a call to a `write`-kind endpoint (for the raw `client.get/post/...`, any verb but `GET`): the
   * server may already have applied the write. Reconcile by reading back.
   */
  readonly outcomeUnknown: boolean;

  constructor(timeoutMs: number, options: { outcomeUnknown?: boolean } = {}) {
    super("timeout", `Trendyol API request timed out after ${timeoutMs}ms`);
    this.outcomeUnknown = options.outcomeUnknown ?? false;
  }
}

/** Transport failure before a complete response was received. The cause is attached. */
export class TrendyolNetworkError extends TrendyolError {
  override name = "TrendyolNetworkError";
  /**
   * True for a call to a `write`-kind endpoint (for the raw `client.get/post/...`, any verb but `GET`): the
   * server may already have applied the write. Reconcile by reading back.
   */
  readonly outcomeUnknown: boolean;

  constructor(cause: unknown, options: { outcomeUnknown?: boolean } = {}) {
    super("network", "Trendyol API request failed before a response was received", { cause });
    this.outcomeUnknown = options.outcomeUnknown ?? false;
  }
}

/** A 3xx response. Redirects are never followed, so credentials cannot reach another host. */
export class TrendyolRedirectError extends TrendyolError {
  override name = "TrendyolRedirectError";

  constructor(status: number) {
    super("redirect", `Trendyol API responded with a redirect (${status}), which is not followed`);
  }
}

/**
 * A 2xx body passed `maxResponseBytes`. An oversized non-2xx body is dropped instead, and the
 * `TrendyolApiError` (or subclass) for its status surfaces with `body: undefined`.
 */
export class TrendyolResponseTooLargeError extends TrendyolError {
  override name = "TrendyolResponseTooLargeError";
  /**
   * True for a write (for the raw `client.get/post/...`, any verb but `GET`): the 2xx says the server may
   * already have applied it. Always false for reads. Set together with `writeAccepted` until #109, and
   * `writeAccepted` takes precedence: do not send the write again.
   */
  readonly outcomeUnknown: boolean;
  /**
   * True for a write (for the raw `client.get/post/...`, any verb but `GET`): Trendyol answered 2xx, so the
   * write took effect (ADR-0002). Do not send it again; read it back to find it, allowing for lag. Always false
   * for reads.
   */
  readonly writeAccepted: boolean;

  constructor(
    maxBytes: number,
    options: { outcomeUnknown?: boolean; writeAccepted?: boolean } = {},
  ) {
    const writeAccepted = options.writeAccepted ?? false;
    super(
      "response_too_large",
      writeAccepted
        ? `Trendyol accepted the write (2xx) but its answer exceeded the ${maxBytes} byte limit; do not send it again, read it back to find it.`
        : `Trendyol API response exceeded the ${maxBytes} byte limit`,
    );
    this.outcomeUnknown = options.outcomeUnknown ?? false;
    this.writeAccepted = writeAccepted;
  }
}

/**
 * A 2xx response whose body did not match the expected shape. The message never names the operation, the status
 * or the body (ADR-0005).
 */
export class TrendyolMalformedResponseError extends TrendyolError {
  override name = "TrendyolMalformedResponseError";
  /**
   * True when the answer belongs to a `write`-kind endpoint: Trendyol answered 2xx, so the write took effect
   * even though its answer could not be read (an accepted write, ADR-0002). Do not send it again; read it back
   * to find it, allowing for lag. Always false for reads, a POST that only reads included.
   */
  readonly writeAccepted: boolean;

  constructor(options: { writeAccepted?: boolean } = {}) {
    const writeAccepted = options.writeAccepted ?? false;
    super(
      "malformed_response",
      writeAccepted
        ? "Trendyol accepted the write (2xx) but its answer did not match the expected shape; do not send it again, read it back to find it."
        : "Trendyol API response did not match the expected shape",
    );
    this.writeAccepted = writeAccepted;
  }
}

/**
 * Classifies an error thrown by a write call, so the caller knows whether the write may have taken effect
 * (ADR-0002). Only meaningful for writes: a read's 4xx also returns `"rejected"`, which means nothing there.
 *
 * The rules are checked in this order:
 *
 * 1. `"accepted"`: a `TrendyolError` with `writeAccepted: true`. Trendyol answered 2xx, so the write took effect
 *    (an accepted write, GLOSSARY). Never send it again; read it back, allowing for it not being visible yet.
 *    This wins over `outcomeUnknown`, which an oversized 2xx write answer still sets until #109.
 * 2. `"rejected"`: a `TrendyolApiError` (its 401, 403 and 429 subclasses included, a 429 after its retries)
 *    with a 4xx status, a `TrendyolRequestError` or a `TrendyolConfigError`. Trendyol refused the request, or
 *    it was never sent. That proves no more than a refusal; it is safe to fix the input and send it again.
 * 3. `"unknown"`: everything else, such as an `outcomeUnknown` timeout or network error, any 5xx, a
 *    `TrendyolRedirectError`, an abort reason, or any value that is not a `TrendyolError`. Read the resource back
 *    before sending again.
 *
 * Only this copy's error classes are classified (`instanceof`): an error from another installed copy of the
 * package, or a lookalike object, is `"unknown"`, which errs toward a read-back and never toward a resend.
 *
 * An abort through your own `signal` is always `"unknown"`, even when nothing was sent (an abort while the
 * request waited for pacing or in the backoff after a 429): the abort reason is rethrown unchanged and does not
 * say where it happened.
 */
export function writeOutcome(error: unknown): "accepted" | "unknown" | "rejected" {
  if (!(error instanceof TrendyolError)) return "unknown";
  if ("writeAccepted" in error && error.writeAccepted === true) return "accepted";
  if (error instanceof TrendyolApiError && error.status >= 400 && error.status <= 499) {
    return "rejected";
  }
  if (error instanceof TrendyolRequestError || error instanceof TrendyolConfigError) {
    return "rejected";
  }
  return "unknown";
}
