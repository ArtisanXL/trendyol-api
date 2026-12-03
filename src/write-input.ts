import { TrendyolRequestError } from "./errors.ts";

/** Options every write method accepts. */
export type WriteOptions = { signal?: AbortSignal; retry?: boolean };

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

/** A positive whole number within the safe integer range (ids, quantities, counts). */
export function assertPositiveId(value: unknown, name: string): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    throw new TrendyolRequestError(`\`${name}\` must be a positive whole number`);
  }
}
