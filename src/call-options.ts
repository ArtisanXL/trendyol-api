/**
 * Per-call controls every endpoint accepts, reads and writes alike. Exported as `WriteOptions` for the
 * methods that have always taken it (a few of them are read-kind endpoints, where the options still apply).
 * Lives on its own so the pagination core can name it without importing the endpoint module.
 */
export interface CallOptions {
  signal?: AbortSignal;
  /** `false` throws on the first 429 instead of waiting and resending (ADR-0002). Only exactly `false` disables. */
  retry?: boolean;
}

/** Only the `signal` and `retry` of `options`, so paging options such as `size` never reach a request. */
export function callOptionsOf({ signal, retry }: CallOptions = {}): CallOptions {
  return {
    ...(signal !== undefined && { signal }),
    ...(retry !== undefined && { retry }),
  };
}
