import type { HttpMethod } from "./client.ts";
import type { Clock } from "./clock.ts";
import type { EndpointKind } from "./endpoint.ts";
import {
  TrendyolApiError,
  TrendyolForbiddenError,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRedirectError,
  TrendyolResponseTooLargeError,
  TrendyolTimeoutError,
  TrendyolUnauthorizedError,
} from "./errors.ts";
import type { Pacer, PacingWindow } from "./rate-limit.ts";

const BACKOFF_BASE_MS = 1_000;
/** Caps every 429 wait, the exponential backoff and `Retry-After` alike. */
const BACKOFF_CAP_MS = 30_000;
const BACKOFF_JITTER_MS = 250;

/**
 * The client's send seam: pacing per attempt, the per-attempt timeout, redirect refusal, 429 backoff and
 * retry, the response size cap (a 2xx over it is refused; a larger non-2xx body is dropped) and
 * status-to-error mapping. Internal: not exported from any entry point.
 */
export interface Transport {
  /** Sends one prepared call and resolves its payload: parsed JSON, the text when not JSON, or `undefined`. */
  send(request: TransportRequest): Promise<unknown>;
}

export interface TransportOptions {
  fetch: typeof globalThis.fetch;
  clock: Clock;
  /** Returns a number in [0, 1), like `Math.random`; sizes the backoff jitter. */
  random: () => number;
  /** Per-attempt timeout, covering the response body. */
  timeoutMs: number;
  maxResponseBytes: number;
  /** Paces each attempt through the request's windows. Without one, nothing is paced. */
  pacer?: Pacer | undefined;
  /** Headers under the request's own, such as the client's default headers. */
  defaultHeaders?: Record<string, string>;
  /** Headers over the request's own, such as `Authorization` and `User-Agent`. */
  fixedHeaders?: Record<string, string>;
}

/** One prepared call: the URL is final and the caller's input has been checked. */
export interface TransportRequest {
  method: HttpMethod;
  url: string;
  /** A lost response leaves the outcome unknown only for a `write`. */
  kind: EndpointKind;
  windows: readonly PacingWindow[];
  headers?: Record<string, string> | undefined;
  /** JSON-serialized. Mutually exclusive with `form`. */
  body?: unknown;
  form?: FormData | undefined;
  signal?: AbortSignal | undefined;
  /** How often a 429 is retried; 0 throws on the first. */
  maxRetries: number;
}

export function createTransport(options: TransportOptions): Transport {
  const { clock, timeoutMs, maxResponseBytes, pacer } = options;

  /** `min(Retry-After, 30 s)` for a valid integer header, else exponential backoff with jitter, capped at 30 s. */
  const backoffMs = (retry: number, retryAfter: string | null): number => {
    if (retryAfter !== null && /^[0-9]{1,6}$/.test(retryAfter)) {
      return Math.min(Number(retryAfter) * 1000, BACKOFF_CAP_MS);
    }
    return (
      Math.min(BACKOFF_BASE_MS * 2 ** retry, BACKOFF_CAP_MS) +
      Math.floor(options.random() * BACKOFF_JITTER_MS)
    );
  };

  /** `acceptedWrite`: a 2xx write, so an oversized answer is an accepted write (and outcomeUnknown until #109). */
  const readBody = async (response: Response, acceptedWrite: boolean): Promise<unknown> => {
    const tooLarge = () =>
      new TrendyolResponseTooLargeError(maxResponseBytes, {
        outcomeUnknown: acceptedWrite,
        writeAccepted: acceptedWrite,
      });
    const declared = Number(response.headers.get("content-length"));
    if (declared > maxResponseBytes) {
      await discard(response);
      throw tooLarge();
    }
    const reader = response.body?.getReader();
    if (!reader) return undefined;

    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxResponseBytes) {
        await reader.cancel().catch(() => undefined);
        throw tooLarge();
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
  };

  const send = async (request: TransportRequest): Promise<unknown> => {
    const { method, url, windows, maxRetries } = request;
    const isWrite = request.kind === "write";
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...options.defaultHeaders,
      ...request.headers,
      ...options.fixedHeaders,
    };
    let body: string | FormData | undefined;
    if (request.form !== undefined) {
      body = request.form;
    } else if (request.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(request.body);
    }

    for (let retry = 0; ; retry++) {
      request.signal?.throwIfAborted();
      if (pacer && windows.length > 0) await pacer.acquire(windows, request.signal);
      request.signal?.throwIfAborted();

      const timeout = clock.timeout(timeoutMs);
      const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;
      const failure = (error: unknown): unknown => {
        if (request.signal?.aborted) return error;
        if (timeout.aborted)
          return new TrendyolTimeoutError(timeoutMs, { outcomeUnknown: isWrite });
        return new TrendyolNetworkError(error, { outcomeUnknown: isWrite });
      };

      let response: Response;
      try {
        // "manual" never follows a redirect; a 3xx is refused below.
        response = await options.fetch(url, {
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
        await clock.sleep(backoffMs(retry, retryAfter), request.signal);
        continue;
      }

      let payload: unknown;
      try {
        // Only a 2xx write may already have happened; a refused 429 or 4xx proves the write did not apply.
        payload = await readBody(response, isWrite && response.ok);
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
  };

  return { send };
}

async function discard(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // the body was already consumed or closed
  }
}
