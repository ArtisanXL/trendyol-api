import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SRC = new URL("../src/", import.meta.url);

/**
 * The rule (ADR-0003, #45): a schema is applied in one place, the endpoint executor in `client.ts`, so a
 * malformed body throws `TrendyolMalformedResponseError` once. Outside the allow-list below, no source file
 * may call `.safeParse(`, `.safeParseAsync(`, `.parse(` or `.parseAsync(`. `JSON.parse(` is not a schema call
 * and is exempt. Comments and string contents are ignored.
 *
 * Allowed callers, each with its reason:
 * - `client.ts`: the executor. Exactly one `safeParse` (the `json` mode) and one `response.parse(` (the `raw`
 *   escape hatch hands the payload to the declaration's function).
 * - `order-split-schemas.ts`: `parseSplitResult` never throws because the split write already happened; it
 *   is wired in as `raw(parseSplitResult)`.
 */
const ALLOWED_CALLERS = new Set(["client.ts", "order-split-schemas.ts"]);

const SCHEMA_CALL = /\.(safeParse|safeParseAsync|parse|parseAsync)\(/g;

/** Blanks out comments and the contents of string/template literals, keeping everything else and the length. */
function stripNonCode(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const c = source[i] as string;
    const next = source[i + 1];
    if (c === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i++;
    } else if (c === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
    } else if (c === '"' || c === "'" || c === "`") {
      out += c;
      i++;
      while (i < source.length && source[i] !== c) {
        if (source[i] === "\\") i++;
        i++;
      }
      out += c;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Schema-style parse calls in `source`, with `JSON.parse(` excluded. */
function schemaCalls(source: string): string[] {
  const code = stripNonCode(source);
  const calls: string[] = [];
  for (const match of code.matchAll(SCHEMA_CALL)) {
    if (code.slice(Math.max(0, match.index - 4), match.index) === "JSON") continue;
    calls.push(match[1] as string);
  }
  return calls;
}

const sourceFiles = (readdirSync(SRC, { recursive: true }) as string[])
  .map((name) => name.replaceAll("\\", "/"))
  .filter((name) => /\.m?ts$/.test(name));
const read = (name: string) => readFileSync(new URL(name, SRC), "utf8");

describe("detector", () => {
  it("flags a schema parse call and ignores comments, strings and JSON.parse", () => {
    expect(schemaCalls("const x = schema.parse(input);")).toEqual(["parse"]);
    expect(schemaCalls("const r = Schema.safeParse(input);")).toEqual(["safeParse"]);
    expect(schemaCalls("// schema.parse(x)\n/* a.safeParse(y) */")).toEqual([]);
    expect(schemaCalls('const s = "schema.parse(x)"; const t = `a.safeParse(${y})`;')).toEqual([]);
    expect(schemaCalls("const v = JSON.parse(text);")).toEqual([]);
  });
});

describe("architecture", () => {
  it("scans the source tree", () => {
    expect(sourceFiles).toContain("client.ts");
  });

  it("calls schema parse methods only in the documented files", () => {
    const offenders = sourceFiles.filter(
      (name) => !ALLOWED_CALLERS.has(name) && schemaCalls(read(name)).length > 0,
    );
    expect(offenders).toEqual([]);
  });

  it("has exactly one safeParse and one raw parse hook in client.ts", () => {
    const calls = schemaCalls(read("client.ts"));
    expect(calls.filter((call) => call === "safeParse")).toHaveLength(1);
    expect(calls.filter((call) => call !== "safeParse")).toEqual(["parse"]);
  });

  it("keeps schema modules independent of the client", () => {
    const schemaFiles = sourceFiles.filter((name) => /(^|\/)[^/]*schemas\.m?ts$/.test(name));
    expect(schemaFiles.length).toBeGreaterThan(0);
    const importing = schemaFiles.filter((name) =>
      /from\s+["'][^"']*client(\.ts)?["']/.test(read(name)),
    );
    expect(importing).toEqual([]);
  });

  it("keeps pacingKey and minIntervalMs out of the public RequestOptions", () => {
    const client = read("client.ts");
    const block = client.slice(client.indexOf("export interface RequestOptions"));
    const body = block.slice(0, block.indexOf("\n}\n"));
    expect(body).not.toMatch(/pacingKey|minIntervalMs/);
  });
});
