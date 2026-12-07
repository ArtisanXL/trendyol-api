import { TrendyolRequestError } from "./errors.ts";

/**
 * Strict request-input validation (ADR-0003): small composable rules that check a value against documented
 * hard limits and return it (or a cleaned copy). A rule is a function of the value and its path, such as
 * `items[2].barcode`; combinators extend the path, so an error names the field and the list index that failed.
 *
 * Messages name paths and limits only. The offending value is never part of an error (ADR-0005), because
 * write bodies carry personal data and errors get logged.
 */
export type Rule<T> = (value: unknown, path: string) => T;

/** The type a rule produces. */
export type Infer<R> = R extends Rule<infer T> ? T : never;

/** Throws a `TrendyolRequestError` reading "`path` message". The message must not contain input values. */
export function fail(path: string, message: string): never {
  throw new TrendyolRequestError(`\`${path}\` ${message}`);
}

/** Runs `rule` on `value`; `name` is the path root in error messages (a parameter name, or `input`). */
export function parseInput<T>(rule: Rule<T>, value: unknown, name: string): T {
  return rule(value, name);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function lengthBounds(
  path: string,
  length: number,
  min: number | undefined,
  max: number | undefined,
) {
  if (min !== undefined && length < min) fail(path, `must be at least ${min} characters`);
  if (max !== undefined && length > max) fail(path, `must be at most ${max} characters`);
}

/** Any string, including an empty one. `max` and `min` count UTF-16 code units. */
export const string =
  (limits: { min?: number; max?: number } = {}): Rule<string> =>
  (value, path) => {
    if (typeof value !== "string") fail(path, "must be a string");
    lengthBounds(path, value.length, limits.min, limits.max);
    return value;
  };

/** A non-empty string; a whitespace-only one is refused too. `max` and `min` count UTF-16 code units. */
export const text =
  (limits: { min?: number; max?: number } = {}): Rule<string> =>
  (value, path) => {
    if (typeof value !== "string" || value.trim() === "") fail(path, "must be a non-empty string");
    lengthBounds(path, value.length, limits.min, limits.max);
    return value;
  };

/** A string that is not empty; whitespace-only passes (for values where only "" is known to be refused). */
export const nonEmptyString =
  (limits: { min?: number; max?: number } = {}): Rule<string> =>
  (value, path) => {
    if (typeof value !== "string" || value === "") fail(path, "must be a non-empty string");
    lengthBounds(path, value.length, limits.min, limits.max);
    return value;
  };

/**
 * An id given as a string or a whole number (safe integer range), returned as a trimmed, non-empty string.
 * Whitespace-only strings and the string `NaN` (what `String(NaN)` produces) are refused.
 */
export const trimmedId: Rule<string> = (value, path) => {
  const trimmed =
    typeof value === "string" ? value.trim() : Number.isSafeInteger(value) ? String(value) : "";
  if (trimmed === "" || trimmed === "NaN")
    fail(path, "must be a non-empty string or a whole number");
  return trimmed;
};

/** Runs `first`, then `next` on its result; errors keep the same path. */
export const pipe =
  <A, B>(first: Rule<A>, next: Rule<B>): Rule<B> =>
  (value, path) =>
    next(first(value, path), path);

/** A whole number within the safe integer range, optionally bounded. */
export const integer =
  (limits: { min?: number; max?: number } = {}): Rule<number> =>
  (value, path) => {
    if (!Number.isSafeInteger(value)) fail(path, "must be a whole number");
    const n = value as number;
    if (limits.min !== undefined && n < limits.min) fail(path, `must be at least ${limits.min}`);
    if (limits.max !== undefined && n > limits.max) fail(path, `must be at most ${limits.max}`);
    return n;
  };

/** A positive whole number within the safe integer range (ids, quantities, counts). */
export const positiveId: Rule<number> = (value, path) => {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    fail(path, "must be a positive whole number");
  }
  return value as number;
};

/** A `positiveId` that may also be given as a digit string of up to 16 digits; always returns the number. */
export const looseId: Rule<number> = (value, path) =>
  positiveId(
    typeof value === "string" && /^[0-9]{1,16}$/.test(value) ? Number(value) : value,
    path,
  );

/** A finite number; `positive` demands > 0, `min` demands >= `min`, `max` demands <= `max`. */
export const finite =
  (limits: { positive?: boolean; min?: number; max?: number } = {}): Rule<number> =>
  (value, path) => {
    if (typeof value !== "number" || !Number.isFinite(value)) fail(path, "must be a finite number");
    const n = value as number;
    if (limits.positive && n <= 0) fail(path, "must be a positive number");
    if (limits.min !== undefined && n < limits.min) fail(path, `must be at least ${limits.min}`);
    if (limits.max !== undefined && n > limits.max) fail(path, `must be at most ${limits.max}`);
    return n;
  };

export const boolean: Rule<boolean> = (value, path) => {
  if (typeof value !== "boolean") fail(path, "must be a boolean");
  return value as boolean;
};

/** One of a fixed set of values. The message lists the allowed values, never the given one. */
export const oneOf =
  <const T extends string>(allowed: readonly T[]): Rule<T> =>
  (value, path) => {
    if (!(allowed as readonly unknown[]).includes(value)) {
      fail(path, `must be one of ${allowed.join(", ")}`);
    }
    return value as T;
  };

/** A `Blob` or `Uint8Array` (file content; a path is never read). */
export const bytes: Rule<Blob | Uint8Array> = (value, path) => {
  if (!(value instanceof Blob) && !(value instanceof Uint8Array)) {
    fail(path, "must be a Blob or a Uint8Array");
  }
  return value as Blob | Uint8Array;
};

/** `undefined` passes through; anything else must satisfy `rule`. */
export const optional =
  <T>(rule: Rule<T>): Rule<T | undefined> =>
  (value, path) =>
    value === undefined ? undefined : rule(value, path);

/** `undefined` and `null` pass through unchanged; anything else must satisfy `rule`. */
export const nullish =
  <T>(rule: Rule<T>): Rule<T | null | undefined> =>
  (value, path) =>
    value === undefined || value === null ? (value as null | undefined) : rule(value, path);

/** Adds a check on the parsed value. `check` returns a message completing "`path` ..." or `undefined` when fine. */
export const refine =
  <T>(rule: Rule<T>, check: (parsed: T) => string | undefined): Rule<T> =>
  (value, path) => {
    const parsed = rule(value, path);
    const problem = check(parsed);
    if (problem !== undefined) fail(path, problem);
    return parsed;
  };

type Shape = Record<string, Rule<unknown>>;
type ObjectOf<S extends Shape> = { [K in keyof S]: Infer<S[K]> };

/**
 * A plain object (not null, not an array) whose listed keys satisfy their rules. Fields run in declaration
 * order, so the first failing field is the one reported. Keys with an `undefined` result are left out.
 * Unlisted keys are dropped, or copied untouched with `keep: true`.
 */
export const object =
  <S extends Shape>(shape: S, options: { keep?: boolean } = {}): Rule<ObjectOf<S>> =>
  (value, path) => {
    if (!isPlainObject(value)) fail(path, "must be an object");
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = options.keep ? { ...source } : {};
    for (const key of Object.keys(shape)) {
      const parsed = (shape[key] as Rule<unknown>)(source[key], `${path}.${key}`);
      if (parsed === undefined) delete out[key];
      else out[key] = parsed;
    }
    return out as ObjectOf<S>;
  };

/** An array whose entries satisfy `item`; errors name the entry as `path[index]`. */
export const list =
  <T>(item: Rule<T>, limits: { min?: number; max?: number } = {}): Rule<T[]> =>
  (value, path) => {
    if (!Array.isArray(value)) fail(path, "must be an array");
    const entries = value as unknown[];
    if (limits.min === 1 && entries.length === 0) fail(path, "must not be empty");
    else if (limits.min !== undefined && entries.length < limits.min) {
      fail(path, `must hold at least ${limits.min} entries`);
    }
    if (limits.max !== undefined && entries.length > limits.max) {
      fail(path, `must hold at most ${limits.max} entries`);
    }
    return entries.map((entry, index) => item(entry, `${path}[${index}]`));
  };

/** An object whose values are all strings. Keys come from the caller, so a message never names one. */
export const stringMap: Rule<Record<string, string>> = (value, path) => {
  if (!isPlainObject(value)) fail(path, "must be an object");
  for (const entry of Object.values(value as Record<string, unknown>)) {
    if (typeof entry !== "string") fail(path, "must hold string values only");
  }
  return value as Record<string, string>;
};

/** A string matching `regex`. `expectation` completes "must be ...", for example "two uppercase letters". */
export const pattern =
  (regex: RegExp, expectation: string): Rule<string> =>
  (value, path) => {
    if (typeof value !== "string" || !regex.test(value)) fail(path, `must be ${expectation}`);
    return value as string;
  };

/** A `Blob` (a `File` is one). */
export const blob: Rule<Blob> = (value, path) => {
  if (!(value instanceof Blob)) fail(path, "must be a Blob");
  return value as Blob;
};

/** Any value; used for list entries whose content is passed on untouched. */
export const unknown: Rule<unknown> = (value) => value;
