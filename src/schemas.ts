// Generic response-shape helpers: the leniency rule, ids, lists and page envelopes. Trendyol-agnostic on purpose:
// every `Trendyol*` schema lives in the module of its domain concept (`<concept>-schemas.ts`) and builds on these.
//
// The leniency rule (ADR-0003, amended for #63) is one rule for every response schema:
// - an identity field (`identity(...)`, a record's own key) is checked: a wrong type fails the answer;
// - a structural field (`structural(...)`, an envelope field the pager reads) may be absent or null, but a wrong
//   type fails the answer;
// - every other field is forgiving: absent, null or a wrong type reads as `undefined` (a list as `[]`), and never
//   as a placeholder such as `""` or `0`.
// A nested single object (`nested`) that is not an object, or whose identity field is broken, reads as
// `undefined`. A list item that is not an object or whose identity field is broken fails the answer, so no
// record is ever silently dropped.
import * as z from "zod/mini";

// z.object strips unknown keys, so only the fields listed here leave the client. A forgiving field's key is
// required in the output type (`T | undefined`); `z.optional(...)` around a reader keeps a key optional where the
// public type already had it so, and changes nothing at runtime.

/** How the leniency rule treats a schema: checked as an identity or structural field, or a forgiving reader. */
export type Marker = "identity" | "structural" | "forgiving";

const markers = new WeakMap<z.ZodMiniType, Marker>();

/** Marks a copy, so marking a shared schema (such as `anyId`) never marks its other uses. */
function mark<T extends z.ZodMiniType>(schema: T, marker: Marker): T {
  const copy = schema.clone() as T;
  markers.set(copy, marker);
  return copy;
}

/** An identity field: a record's own key, which a seller passes back to address it. A wrong type fails the answer. */
export const identity = <T extends z.ZodMiniType>(schema: T): T => mark(schema, "identity");

/** A structural field: an envelope field the pager reads. Absent or null is allowed; a wrong type fails the answer. */
export const structural = <T extends z.ZodMiniType>(schema: T): T => mark(schema, "structural");

/**
 * The marker of a schema, `undefined` for an unmarked one (an object, a list or a wrapper). Internal: the leniency
 * tests read it, and no package entry re-exports it (test/architecture.test.ts).
 */
export function markerOf(schema: z.ZodMiniType): Marker | undefined {
  return markers.get(schema);
}

/** Absent and null both become undefined; any other value must match `schema`. For structural fields. */
export function lenient<T extends z.ZodMiniType>(schema: T) {
  return z.pipe(
    z.nullish(schema),
    z.transform((value) => value ?? undefined),
  );
}

/** A forgiving field: `read` returns the value, or `undefined` for anything it does not accept. Never fails. */
function reader<T>(read: (value: unknown) => T) {
  const schema = z.pipe(z.optional(z.unknown()), z.transform(read));
  markers.set(schema, "forgiving");
  return schema;
}

/** A JSON object: not null and not an array. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A plain decimal: no hex, exponent, sign other than a leading minus, or surrounding whitespace. */
const DECIMAL = /^-?\d+(\.\d+)?$/;

function numberOf(value: unknown): number | undefined {
  const number = typeof value === "string" && DECIMAL.test(value) ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : undefined;
}

function idStringOf(value: unknown): string | undefined {
  if (typeof value === "string") return value === "" ? undefined : value;
  return typeof value === "number" && Number.isFinite(value) ? String(value) : undefined;
}

export const forgivingString = reader((value) => (typeof value === "string" ? value : undefined));

/** Only a JSON boolean; `"true"` is not coerced. */
export const forgivingBoolean = reader((value) => (typeof value === "boolean" ? value : undefined));

/** A finite number, sent as a JSON number or as a plain decimal string such as `"12.5"`. */
export const forgivingNumber = reader(numberOf);

/** Like {@link forgivingNumber}, but only a whole number. Epoch-millisecond dates use it too. */
export const forgivingInt = reader((value) => {
  const number = numberOf(value);
  return number !== undefined && Number.isInteger(number) ? number : undefined;
});

/**
 * A key that points at another record, read like an id: a string or a number becomes a string; `""`, an object
 * or anything else becomes undefined (never `"[object Object]"`).
 */
export const forgivingId = reader(idStringOf);

/** A date sent as a string or as a number, kept as received. */
export const forgivingDate = reader((value) =>
  typeof value === "string" || (typeof value === "number" && Number.isFinite(value))
    ? value
    : undefined,
);

/** An opaque record whose shape Trendyol does not fix: kept as a whole when it is an object. */
export const forgivingRecord = reader((value) => (isRecord(value) ? value : undefined));

/** An opaque value of any type, kept as received; only null becomes undefined. */
export const opaque = reader((value) => value ?? undefined);

/** A list of strings: a non-array becomes an empty array, and entries that are not strings are dropped. */
export const forgivingStringList = reader((value) =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [],
);

/** A list of ids, each read like {@link forgivingId}: a non-array becomes an empty array, bad entries are dropped. */
export const forgivingIdList = reader((value) =>
  Array.isArray(value) ? value.flatMap((entry) => idStringOf(entry) ?? []) : [],
);

/** Ids arrive as numbers or strings depending on the endpoint; they are normalized to strings. Checked. */
export const anyId = z.pipe(
  z.union([z.string().check(z.minLength(1)), z.number()]),
  z.transform(String),
);

/**
 * A list field: a non-array (absent and null included) becomes an empty array. Each item must match `item`, so an
 * item that is not an object, or whose identity field is broken, fails the answer.
 */
export function forgivingList<T extends z.ZodMiniType>(item: T) {
  return z.pipe(
    z.pipe(
      z.optional(z.unknown()),
      z.transform((value) => (Array.isArray(value) ? value : [])),
    ),
    z.array(item),
  );
}

/** A checked list: null and absent become an empty array, any other non-array fails. For bodies and page content. */
export function listOf<T extends z.ZodMiniType>(item: T) {
  return z.pipe(
    z.nullish(z.array(item)),
    z.transform((value) => value ?? []),
  );
}

/** A nested single object: a non-object, or one whose identity field is broken, reads as undefined. */
export function nested<Shape extends z.core.$ZodLooseShape>(shape: Shape) {
  return z.catch(lenient(z.object(shape)), undefined);
}

/** A page count or size the pager reads: absent or null reads as undefined, a wrong type fails the answer. */
export const pageCount = () => structural(z.optional(lenient(z.int())));

/** The envelope of a paged read: the fields the pager reads are structural, the counters forgiving. */
export const pageEnvelope = {
  totalElements: z.optional(forgivingInt),
  totalPages: pageCount(),
  page: z.optional(forgivingInt),
  size: pageCount(),
  nextPageToken: structural(lenient(z.string())),
};

/** A page; Trendyol's `content: null` for an empty result becomes an empty array. */
export function pagedOf<I extends z.ZodMiniType>(item: I) {
  return z.object({ ...pageEnvelope, content: structural(listOf(item)) });
}
