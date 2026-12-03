import { TrendyolRequestError } from "./errors.ts";

/** Options every write method accepts. */
export type WriteOptions = { signal?: AbortSignal };

export function signalOption(signal: AbortSignal | undefined): { signal?: AbortSignal } {
  return signal ? { signal } : {};
}

/** A positive whole number within the safe integer range (ids, quantities, counts). */
export function assertPositiveId(value: unknown, name: string): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    throw new TrendyolRequestError(`\`${name}\` must be a positive whole number`);
  }
}
