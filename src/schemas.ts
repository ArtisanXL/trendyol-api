// Generic response-shape helpers: leniency, ids, lists and page envelopes. Trendyol-agnostic on purpose: every
// `Trendyol*` schema lives in the module of its domain concept (`<concept>-schemas.ts`) and builds on these.
import * as z from "zod/mini";

// z.object strips unknown keys, so only the fields listed here leave the client.

/** Absent and null both become undefined. */
export function lenient<T extends z.ZodMiniType>(schema: T) {
  return z.pipe(
    z.nullish(schema),
    z.transform((value) => value ?? undefined),
  );
}

function forgivingBy<T>(read: (value: unknown) => T | undefined) {
  return z.optional(z.pipe(z.unknown(), z.transform(read)));
}

/**
 * Like `lenient`, but a value of the wrong type also becomes undefined instead of failing the whole parent.
 * For fields where absence carries meaning, so a malformed value must not be mistaken for any real one.
 */
export const forgivingFinite = forgivingBy((value) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined,
);
export const forgivingBoolean = forgivingBy((value) =>
  typeof value === "boolean" ? value : undefined,
);
export const forgivingString = forgivingBy((value) =>
  typeof value === "string" ? value : undefined,
);

/** A finite number, sent either as a JSON number or as a numeric string. Anything else becomes undefined. */
export const forgivingNumeric = forgivingBy((value) => {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : undefined;
});

/**
 * A list of strings that never fails its parent: absent, null or a non-array becomes an empty array (as in `listOf`),
 * and entries that are not strings are dropped, keeping the rest in order.
 */
export const forgivingStringList = z.pipe(
  forgivingBy((value) =>
    Array.isArray(value)
      ? value.filter((entry): entry is string => typeof entry === "string")
      : undefined,
  ),
  z.transform((value) => value ?? []),
);

/** Ids arrive as numbers or strings depending on the endpoint; they are normalized to strings. */
export const anyId = z.pipe(
  z.union([z.string().check(z.minLength(1)), z.number()]),
  z.transform(String),
);

/** Null and absent both become an empty array. */
export function listOf<T extends z.ZodMiniType>(item: T) {
  return z.pipe(
    z.nullish(z.array(item)),
    z.transform((value) => value ?? []),
  );
}

export const pageEnvelope = {
  totalElements: z.optional(z.int()),
  totalPages: z.optional(z.int()),
  page: z.optional(z.int()),
  size: z.optional(z.int()),
  nextPageToken: lenient(z.string()),
};

export function pagedOf<I extends z.ZodMiniType>(item: I) {
  return z.object({ ...pageEnvelope, content: z.array(item) });
}

/** Like `pagedOf`, but Trendyol's `content: null` for an empty result becomes an empty array. */
export function nullablePagedOf<I extends z.ZodMiniType>(item: I) {
  return z.object({ ...pageEnvelope, content: listOf(item) });
}
