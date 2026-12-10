import { DAY_MS } from "./dates.ts";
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

/**
 * A Trendyol id as the client returns it: a positive safe integer, or the same id as a digits-only string
 * (responses parse ids into strings, so `lineId: "123"` can be passed back as read). Always returns the
 * number, so the request body carries a JSON number. Strings outside the safe integer range are refused.
 */
export const looseId: Rule<number> = (value, path) => {
  const id = typeof value === "string" && /^[0-9]+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(id) || (id as number) < 1) {
    fail(path, "must be a positive whole number or a digit string within the safe integer range");
  }
  return id as number;
};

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

/** The size of file content in bytes. */
export const byteSize = (file: Blob | Uint8Array): number =>
  file instanceof Blob ? file.size : file.byteLength;

/** {@link bytes} holding at least one byte. */
export const nonEmptyBytes: Rule<Blob | Uint8Array> = (value, path) => {
  const file = bytes(value, path);
  if (byteSize(file) === 0) fail(path, "must not be empty");
  return file;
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

/** How far back a window may start, resolved from the client's context (`maxLookbackDays`, then the clock). */
export interface Lookback {
  days: number;
  now: number;
}

/**
 * The look-back limit of a client at this moment, read from its internal context (`client-context.ts`). The
 * client resolves the `maxLookbackDays` default once, at construction; this only reads it and the clock. The
 * parameter is structural so this module does not import the context module.
 */
export function lookbackOf(context: {
  readonly lookbackDays: number;
  readonly clock: { now(): number };
}): Lookback {
  return { days: context.lookbackDays, now: context.clock.now() };
}

/** Per-endpoint limits of a {@link dateWindow}; only documented limits belong here (ADR-0003). */
export interface DateWindowOptions<S extends string, E extends string> {
  /** Both ends must be given. Otherwise both or neither. */
  required?: boolean;
  /** Field names of the start and the end; `startDate` and `endDate` by default. */
  keys?: readonly [S, E];
  /** Largest span between the ends, in days. */
  maxDays?: number;
  /** The start may not be older than `days` before `now`. */
  lookback?: Lookback;
}

/**
 * A date window: two epoch-millisecond fields (safe integers) of the object at `path`, given both or neither (or both when
 * `required`), the end not before the start, within the endpoint's span and look-back limits. Only the two
 * fields are returned; other keys of the object are ignored. Errors name the failing field.
 */
export function dateWindow<S extends string = "startDate", E extends string = "endDate">(
  options: DateWindowOptions<S, E> & { required: true },
): Rule<Record<S | E, number>>;
export function dateWindow<S extends string = "startDate", E extends string = "endDate">(
  options?: DateWindowOptions<S, E>,
): Rule<Partial<Record<S | E, number>>>;
export function dateWindow(
  options: DateWindowOptions<string, string> = {},
): Rule<Partial<Record<string, number>>> {
  const [startKey, endKey] = options.keys ?? ["startDate", "endDate"];
  return (value, path) => {
    if (!isPlainObject(value)) fail(path, "must be an object");
    const source = value as Record<string, unknown>;
    const startPath = `${path}.${startKey}`;
    const endPath = `${path}.${endKey}`;
    if (!options.required) {
      if (source[startKey] === undefined && source[endKey] === undefined) return {};
      if (source[endKey] === undefined)
        fail(endPath, `must be given together with \`${startKey}\``);
      if (source[startKey] === undefined) {
        fail(startPath, `must be given together with \`${endKey}\``);
      }
    }
    const start = integer()(source[startKey], startPath);
    const end = integer()(source[endKey], endPath);
    if (end < start) fail(endPath, `must not be before \`${startKey}\``);
    if (options.maxDays !== undefined && end - start > options.maxDays * DAY_MS) {
      fail(endPath, `must be at most ${options.maxDays} days after \`${startKey}\``);
    }
    const { lookback } = options;
    if (lookback !== undefined && start < lookback.now - lookback.days * DAY_MS) {
      fail(startPath, `must not be more than ${lookback.days} days in the past`);
    }
    return { [startKey]: start, [endKey]: end };
  };
}

const PLAIN_HEADER_VALUE = /^[A-Za-z0-9 ,;=.*_-]+$/;

/** A non-blank header value made of plain characters only, so it cannot break or inject a header. */
const headerValue = refine(text(), (value) =>
  PLAIN_HEADER_VALUE.test(value) ? undefined : "must be a plain header value",
);

/** A per-endpoint limit on top of the header check: the value must match `pattern`. */
export interface HeaderLimit {
  pattern: RegExp;
  /** Completes "must be ...", for example "two uppercase letters, like TR". */
  expectation: string;
}

/**
 * A storefront country code, sent as the `storefrontcode` header. Always a safe header value; `limit` adds
 * an endpoint's own documented or stage-checked format.
 */
export const storefrontCode = (limit?: HeaderLimit): Rule<string> =>
  limit === undefined ? headerValue : pipe(headerValue, pattern(limit.pattern, limit.expectation));

/** A response language such as `tr` or `en`, sent as the `Accept-Language` header. */
export const acceptLanguage: Rule<string> = headerValue;

/** Storefront and language options of a call, as given by the caller. */
export interface StorefrontOptions {
  storefrontCode?: string | undefined;
  acceptLanguage?: string | undefined;
}

/**
 * Checks the storefront and language options and returns them as request headers; an option left out sends
 * no header. `limit` narrows the storefront code for one endpoint.
 */
export function storefrontHeaders(
  options: StorefrontOptions,
  limit?: HeaderLimit,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (options.storefrontCode !== undefined) {
    headers.storefrontcode = parseInput(
      storefrontCode(limit),
      options.storefrontCode,
      "storefrontCode",
    );
  }
  if (options.acceptLanguage !== undefined) {
    headers["Accept-Language"] = parseInput(
      acceptLanguage,
      options.acceptLanguage,
      "acceptLanguage",
    );
  }
  return headers;
}
