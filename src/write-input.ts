import type { WriteOptions } from "./endpoint.ts";

export type { WriteOptions } from "./endpoint.ts";

export function signalOption(signal: AbortSignal | undefined): { signal?: AbortSignal } {
  return signal ? { signal } : {};
}

/** Maps `WriteOptions` to client request options; `retry: false` is passed on only when set to exactly `false`. */
export function writeRequestOptions(options: WriteOptions): {
  signal?: AbortSignal;
  retry?: false;
} {
  return {
    ...signalOption(options.signal),
    ...(options.retry === false && { retry: false as const }),
  };
}
