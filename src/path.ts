import { TrendyolRequestError } from "./errors.ts";

const NUMERIC_ID_PATTERN = /^[0-9]{1,19}$/;

/**
 * Encodes one value for use as a single URL path segment. `.` and `..` are refused because `new URL`
 * resolves dot-segments, which would let an id escape the base path (ADR-0004).
 */
export function pathSegment(value: string | number, name = "id"): string {
  const text = String(value);
  if (text === "" || text === "." || text === "..") {
    throw new TrendyolRequestError(`\`${name}\` is not a valid path segment`);
  }
  return encodeURIComponent(text);
}

/**
 * Like {@link pathSegment}, but the value must be a digits-only id. A `number` must also be a safe integer:
 * above 2^53 it has already lost digits, and its string form would send a different id. Larger ids (up to
 * 19 digits) are passed as a string.
 */
export function numericPathId(value: string | number, name = "id"): string {
  if (typeof value === "number" && !Number.isSafeInteger(value)) {
    throw new TrendyolRequestError(
      `\`${name}\` must be a whole number within the safe range; pass larger values as a string`,
    );
  }
  const text = String(value);
  if (!NUMERIC_ID_PATTERN.test(text)) {
    throw new TrendyolRequestError(`\`${name}\` must be a numeric id`);
  }
  return text;
}

/**
 * Fills `{name}` placeholders with structurally encoded values. Names listed in `numeric` must also be
 * digits-only. Write methods build every id-bearing path through this and never concatenate by hand.
 */
export function buildPath(
  template: string,
  params: Record<string, string | number>,
  numeric: readonly string[] = [],
): string {
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (_match, name: string) => {
    const value = params[name];
    if (value === undefined) {
      throw new TrendyolRequestError(`Missing path parameter \`${name}\``);
    }
    return numeric.includes(name) ? numericPathId(value, name) : pathSegment(value, name);
  });
}

/** Rejects a final request path that could change the query, the fragment or the resolved location. */
export function assertSafePath(path: string): void {
  if (path.includes("?") || path.includes("#")) {
    throw new TrendyolRequestError("A request path must not contain `?` or `#`; use `query`");
  }
  if (path.includes("\\")) {
    throw new TrendyolRequestError("A request path must not contain a backslash");
  }
  for (const segment of path.split("/")) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      throw new TrendyolRequestError("A request path contains invalid percent-encoding");
    }
    if (decoded === "." || decoded === "..") {
      throw new TrendyolRequestError("A request path must not contain dot-segments");
    }
  }
}
