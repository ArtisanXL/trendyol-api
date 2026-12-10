/**
 * Per-call controls every endpoint accepts, reads and writes alike. Lives on its own so the pagination core
 * can name it without importing the endpoint module.
 */
export interface CallOptions {
  signal?: AbortSignal;
  /** `false` throws on the first 429 instead of waiting and resending (ADR-0002). Only exactly `false` disables. */
  retry?: boolean;
}

/** @deprecated Use {@link CallOptions}, the same type. Removed in 0.7.0. */
export type WriteOptions = CallOptions;

/** @deprecated Use {@link CallOptions}, the same type. Removed in 0.7.0. */
export type WriteCallOptions = CallOptions;

/** @deprecated Use {@link CallOptions}, the same type. Removed in 0.7.0. */
export type ProductWriteOptions = CallOptions;

/** Only the `signal` and `retry` of `options`, so paging options such as `size` never reach a request. */
export function callOptionsOf({ signal, retry }: CallOptions = {}): CallOptions {
  return {
    ...(signal !== undefined && { signal }),
    ...(retry !== undefined && { retry }),
  };
}
