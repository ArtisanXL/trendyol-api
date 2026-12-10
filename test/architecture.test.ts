import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { OPERATIONS } from "../src/endpoint-registry.ts";

const SRC = new URL("../src/", import.meta.url);
const TEST = new URL("./", import.meta.url);
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/**
 * The rule (ADR-0003, #45): a schema is applied in one place, the endpoint executor in `client.ts`, so a
 * malformed body throws `TrendyolMalformedResponseError` once. Outside the allow-list below, no source file
 * may call `.safeParse(`, `.safeParseAsync(`, `.parse(` or `.parseAsync(`. `JSON.parse(` is not a schema call
 * and is exempt. Comments and string contents are ignored.
 *
 * Allowed callers, each with its reason:
 * - `client.ts`: the executor. Exactly one `safeParse` (the `json` mode) and one `response.parse(` (the `raw`
 *   escape hatch hands the payload to the declaration's function).
 * - `order-schemas.ts`: `parseSplitResult` never throws because the split write already happened; it is
 *   wired in as `raw(parseSplitResult)`. Only its two `safeParse` calls (the body and each id) are allowed,
 *   and both sit inside the split-result block, so the rest of the module stays covered.
 * - `forgiven-values.ts`: the forgiven-value walker (#100) runs only after the executor's parse succeeded. Its
 *   two `safeParse` calls ask whether a nested object or a droppable list entry was kept; they never throw and
 *   never change the result.
 */
const ALLOWED_CALLERS = new Set(["client.ts", "order-schemas.ts", "forgiven-values.ts"]);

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

/**
 * Module specifiers a file imports or re-exports: `import ... from "x"`, `import "x"`, `export ... from "x"`
 * and `import("x")`, type-only ones included. Comments are ignored, and so is anything that only looks like an
 * import inside a string: each literal is swapped for an index token before matching.
 */
function importSpecifiers(source: string): string[] {
  const literals: string[] = [];
  let code = "";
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
      let literal = "";
      i++;
      while (i < source.length && source[i] !== c) {
        if (source[i] === "\\") literal += source[i++];
        literal += source[i++];
      }
      i++;
      code += `"${literals.length}"`;
      literals.push(literal);
    } else {
      code += c;
      i++;
    }
  }
  const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*"(\d+)"/g;
  return [...code.matchAll(IMPORT)].map((match) => literals[Number(match[1])] as string);
}

/** The file a relative specifier points at, as an absolute path; `undefined` for a package import. */
function resolveImport(fromFile: string, specifier: string): string | undefined {
  if (!specifier.startsWith(".")) return undefined;
  const base = resolve(dirname(fromFile), specifier);
  const candidates = [base, `${base}.ts`, join(base, "index.ts")];
  return candidates.find((file) => statSync(file, { throwIfNoEntry: false })?.isFile()) ?? base;
}

/** Every file reachable from `entry` by following relative imports, `entry` included. */
function reachableFrom(entry: string, readSource: (file: string) => string): Set<string> {
  const seen = new Set<string>();
  const pending = [entry];
  while (pending.length > 0) {
    const file = pending.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const specifier of importSpecifiers(readSource(file))) {
      const target = resolveImport(file, specifier);
      if (target !== undefined && !seen.has(target)) pending.push(target);
    }
  }
  return seen;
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
const srcPath = (name: string) => fileURLToPath(new URL(name, SRC));
const readAbsolute = (file: string) => readFileSync(file, "utf8");

/**
 * The test hygiene rule (ADR-0011, #71): tests reach Trendyol only through the fake Trendyol and its virtual
 * clock. No test file may call `setTimeout(` or `AbortSignal.timeout` (a wait on the wall clock), script a
 * hand-written queue fake (`queue.shift`) or pass an inline `fetch: async` fake. The scan is recursive, so a
 * test file the layout rule rejects is still checked. Comments and string contents are ignored.
 *
 * Exempt: the fake's own tests (`FAKE_OWN_TESTS`, the tests of a module in `src/testing/*.ts`), which exercise
 * the fake and its clock from the outside. Any other exemption goes on `HYGIENE_ALLOWED` as `file -> reason`;
 * the goal is an empty list.
 */
const HYGIENE_ALLOWED = new Map<string, string>();

const HYGIENE_PATTERNS: readonly (readonly [string, RegExp])[] = [
  ["setTimeout(", /\bsetTimeout\s*\(/],
  ["AbortSignal.timeout", /\bAbortSignal\s*\.\s*timeout\b/],
  ["queue.shift", /\bqueue\s*\.\s*shift\b/],
  ["fetch: async", /\bfetch\s*:\s*async\b/],
];

/** The hygiene patterns `source` uses, once each, in pattern order. */
function hygieneViolations(source: string): string[] {
  const code = stripNonCode(source);
  return HYGIENE_PATTERNS.filter(([, pattern]) => pattern.test(code)).map(([name]) => name);
}

/** Every `.test.ts` under `test/`, nested ones included, as paths relative to `test/`. */
const testFiles = (readdirSync(TEST, { recursive: true }) as string[])
  .map((name) => name.replaceAll("\\", "/"))
  .filter((name) => name.endsWith(".test.ts"));

/**
 * The test layout rule (#74): test files sit flat in `test/`, named `<module>.test.ts` or
 * `<module>.<area>.test.ts`, so a module's tests are found by its name.
 *
 * - A module is the basename of a file in `src/*.ts` or `src/testing/*.ts`, `index` included. `*-schemas`
 *   files are not modules: their tests go to the API module that uses the schema. Captures
 *   (`src/testing/captures/*`) are not modules either.
 * - An area is one of `TEST_AREAS`. A new area is a one-line, reviewable addition here.
 * - The only other name is `architecture`, which tests the whole tree.
 *
 * The module set is read from the filesystem, so a new source file is a valid module at once.
 */
const TEST_AREAS = new Set([
  "writes",
  "captures",
  "splits",
  "create",
  "housekeeping",
  "transport",
  "declarations",
  "docs",
  "jsdoc",
  "exports",
  "build",
  "leniency",
]);
const WHOLE_TREE_TESTS = new Set(["architecture"]);

/** Basenames of the `.ts` files directly in `dir` (relative to `src/`) that count as modules. */
const modulesIn = (dir: string) =>
  readdirSync(new URL(dir, SRC), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => entry.name.slice(0, -".ts".length))
    .filter((name) => !name.endsWith("-schemas"));
const FAKE_MODULES = new Set(modulesIn("testing/"));
const TEST_MODULES = new Set([...modulesIn("./"), ...FAKE_MODULES]);

/** The module a test file name starts with: `orders.writes.test.ts` -> `orders`. */
const moduleOf = (name: string) => name.split(".")[0] as string;

/** Test file names (relative to `test/`) that break the layout rule, in input order. */
function layoutViolations(names: readonly string[], modules: ReadonlySet<string>): string[] {
  return names.filter((name) => {
    const match = /^([a-z0-9-]+)(?:\.([a-z0-9-]+))?\.test\.ts$/.exec(name);
    if (!match) return true;
    const [, module, area] = match as unknown as [string, string, string | undefined];
    if (area !== undefined && !TEST_AREAS.has(area)) return true;
    return !modules.has(module) && !WHOLE_TREE_TESTS.has(module);
  });
}

/** The fake's own tests: those of a module in `src/testing/*.ts`. */
const FAKE_OWN_TESTS = new Set(testFiles.filter((name) => FAKE_MODULES.has(moduleOf(name))));

/**
 * The source file of every entry point in package.json `exports`: `./dist/<name>.js` is built from
 * `src/<name>.ts` (tsdown.config.ts).
 */
const PUBLISHED_ENTRIES: readonly string[] = Object.values(
  JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).exports as Record<
    string,
    string | { default?: string }
  >,
)
  .map((target) => (typeof target === "string" ? target : target.default))
  .flatMap((target) => /^\.\/dist\/([\w-]+)\.js$/.exec(target ?? "")?.[1] ?? [])
  .map((name) => `${name}.ts`);

/** Every distinct reason string in the endpoint registry. */
const REASONS = [
  ...new Set(
    Object.values(OPERATIONS).flatMap((entry) =>
      entry.experimental ? [entry.experimental.reason] : [],
    ),
  ),
];

/** Test-only source: the `./testing` entry and the live captures it serves. Never shipped in the main or stage bundle. */
const TESTING_ONLY = [srcPath("testing.ts"), srcPath("testing/")];
const isTestingOnly = (file: string) =>
  TESTING_ONLY.some((path) => file === path || file.startsWith(path));

describe("detector", () => {
  it("flags a schema parse call and ignores comments, strings and JSON.parse", () => {
    expect(schemaCalls("const x = schema.parse(input);")).toEqual(["parse"]);
    expect(schemaCalls("const r = Schema.safeParse(input);")).toEqual(["safeParse"]);
    expect(schemaCalls("// schema.parse(x)\n/* a.safeParse(y) */")).toEqual([]);
    expect(schemaCalls('const s = "schema.parse(x)"; const t = `a.safeParse(y)`;')).toEqual([]);
    expect(schemaCalls("const v = JSON.parse(text);")).toEqual([]);
  });

  it("finds imports, re-exports and dynamic imports and ignores comments and strings", () => {
    const source = [
      'import { a } from "./a.ts";',
      "import type { B } from './b.ts';",
      'import "./side-effect.ts";',
      'export {\n  c,\n} from "./c.ts";',
      'export * from "./d.ts";',
      'const e = await import("./e.ts");',
      '// import { x } from "./commented.ts";',
      '/* export * from "./blocked.ts"; */',
      "const s = \"import { y } from './in-string.ts'\";",
      'import * as z from "zod/mini";',
    ].join("\n");
    expect(importSpecifiers(source)).toEqual([
      "./a.ts",
      "./b.ts",
      "./side-effect.ts",
      "./c.ts",
      "./d.ts",
      "./e.ts",
      "zod/mini",
    ]);
  });

  it("follows imports transitively and skips package imports", () => {
    const files: Record<string, string> = {
      "/p/entry.ts": 'import { a } from "./a.ts";\nimport * as z from "zod/mini";',
      "/p/a.ts": 'export * from "./deep/b.ts";',
      "/p/deep/b.ts": 'import { c } from "../c.ts";',
      "/p/c.ts": 'export const c = 1; // from "./not-followed.ts"',
    };
    const reached = reachableFrom("/p/entry.ts", (file) => files[file] ?? "");
    expect([...reached].sort()).toEqual(["/p/a.ts", "/p/c.ts", "/p/deep/b.ts", "/p/entry.ts"]);
  });
});

describe("test hygiene detector", () => {
  it("flags wall-clock waits, queue fakes and inline fetch fakes", () => {
    expect(hygieneViolations("setTimeout(done, 10);")).toEqual(["setTimeout("]);
    expect(hygieneViolations("const s = AbortSignal.timeout(5);")).toEqual(["AbortSignal.timeout"]);
    expect(hygieneViolations("const next = queue.shift();")).toEqual(["queue.shift"]);
    expect(hygieneViolations("new C({ fetch: async () => r });")).toEqual(["fetch: async"]);
    expect(hygieneViolations("new C({ fetch:async (i) => r });")).toEqual(["fetch: async"]);
  });

  it("ignores comments, strings and look-alike names", () => {
    expect(hygieneViolations("// setTimeout(x)\n/* queue.shift() */")).toEqual([]);
    expect(
      hygieneViolations('const s = "AbortSignal.timeout(1)"; const t = `fetch: async`;'),
    ).toEqual([]);
    expect(hygieneViolations("realSetTimeout(fn); steps.shift(); clock.timeout(5);")).toEqual([]);
    expect(hygieneViolations("new C({ ...fake.clientOptions(), fetch: fake.fetch });")).toEqual([]);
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

  it("calls schema parse methods in order-schemas.ts only to read a split result", () => {
    const code = stripNonCode(read("order-schemas.ts"));
    const start = code.indexOf("function idOf(");
    const end = code.indexOf("\n}\n", code.indexOf("export function parseSplitResult("));
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(schemaCalls(code.slice(start, end))).toEqual(["safeParse", "safeParse"]);
    expect(schemaCalls(code.slice(0, start) + code.slice(end))).toEqual([]);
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

  it("keeps wall-clock waits and hand-written fetch fakes out of the tests", () => {
    expect(testFiles).toContain("client.test.ts");
    expect(FAKE_OWN_TESTS).toContain("fake-trendyol.test.ts");
    const offenders = testFiles
      .filter((name) => !FAKE_OWN_TESTS.has(name) && !HYGIENE_ALLOWED.has(name))
      .flatMap((name) =>
        hygieneViolations(readFileSync(new URL(name, TEST), "utf8")).map(
          (hit) => `${name}: ${hit}`,
        ),
      );
    expect(offenders).toEqual([]);
  });

  it("names every test file after the src module it tests", () => {
    expect(TEST_MODULES).toContain("orders");
    expect(TEST_MODULES).toContain("fake-trendyol");
    expect(TEST_MODULES).not.toContain("order-schemas");
    expect(layoutViolations(testFiles, TEST_MODULES)).toEqual([]);
  });

  it("never imports the test tree from src", () => {
    const testDir = join(ROOT, "test") + sep;
    const offenders = sourceFiles.flatMap((name) =>
      importSpecifiers(read(name))
        .filter((specifier) => resolveImport(srcPath(name), specifier)?.startsWith(testDir))
        .map((specifier) => `${name} -> ${specifier}`),
    );
    expect(offenders).toEqual([]);
  });

  it("keeps the fake Trendyol's route table independent of the endpoint declarations", () => {
    // ADR-0011: a route table derived from the declarations would agree with them by construction. The fake
    // may reach neither `endpoint.ts` nor any module that declares an endpoint (which includes `client.ts`).
    const reached = [...reachableFrom(srcPath("testing/fake-trendyol.ts"), readAbsolute)];
    expect(reached).toContain(srcPath("testing/fake-routes.ts"));
    const declaring = reached
      .filter(
        (file) =>
          file === srcPath("endpoint.ts") ||
          /\bdefineEndpoint\(/.test(stripNonCode(readAbsolute(file))),
      )
      .map((file) => relative(ROOT, file));
    expect(declaring).toEqual([]);
  });

  it("imports the endpoint registry from test files only", () => {
    // ADR-0010: the registry is test-only. A `.test.ts` file may import it; no source file, fixture or
    // config file may.
    const registry = srcPath("endpoint-registry.ts");
    expect(statSync(registry, { throwIfNoEntry: false })?.isFile()).toBe(true);
    const testDir = fileURLToPath(TEST);
    const candidates = [
      ...sourceFiles.map(srcPath),
      ...(readdirSync(TEST, { recursive: true }) as string[])
        .map((name) => join(testDir, name))
        .filter((file) => /\.m?ts$/.test(file) && !file.endsWith(".test.ts")),
      ...readdirSync(ROOT)
        .filter((name) => /\.m?ts$/.test(name))
        .map((name) => join(ROOT, name)),
    ];
    const importers = candidates
      .filter((file) =>
        importSpecifiers(readAbsolute(file)).some(
          (specifier) => resolveImport(file, specifier) === registry,
        ),
      )
      .map((file) => relative(ROOT, file));
    expect(importers).toEqual([]);
  });

  it("imports the client context only from the client, the endpoint module, the *Api modules and the stage module", () => {
    // ADR-0012: the context is the internal route to a client's clock, look-back, base URL and executor.
    const context = srcPath("client-context.ts");
    const apiModules = sourceFiles.filter((name) => /^export class \w+Api\b/m.test(read(name)));
    expect(apiModules).toEqual(expect.arrayContaining(["orders.ts", "stage.ts", "webhooks.ts"]));
    const allowed = new Set(["client.ts", "endpoint.ts", ...apiModules]);
    const importers = sourceFiles.filter((name) =>
      importSpecifiers(read(name)).some(
        (specifier) => resolveImport(srcPath(name), specifier) === context,
      ),
    );
    expect(importers).toEqual(expect.arrayContaining(["client.ts", "endpoint.ts"]));
    expect(importers.filter((name) => !allowed.has(name))).toEqual([]);
  });

  it("calls schema parse methods in forgiven-values.ts exactly twice", () => {
    expect(schemaCalls(read("forgiven-values.ts"))).toEqual(["safeParse", "safeParse"]);
  });

  it.each(
    PUBLISHED_ENTRIES.flatMap((entry) =>
      ["client-context.ts", "forgiven-values.ts"].map((module) => [entry, module]),
    ),
  )("does not re-export from %s the internal module %s", (entry, module) => {
    // `stage.ts` imports the context and `client.ts` the forgiven-value walker (#100); no entry may hand either
    // on. Comments are stripped, string contents kept.
    const internal = srcPath(module);
    const code = read(entry)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    const reExported = [...code.matchAll(/^export\b[^;]*?\bfrom\s*"([^"]+)"/gm)]
      .map((match) => match[1] as string)
      .filter((specifier) => resolveImport(srcPath(entry), specifier) === internal);
    expect(reExported).toEqual([]);
  });

  it.each(PUBLISHED_ENTRIES)("does not export the leniency markers from %s", async (entry) => {
    // #63: `markerOf` and the `identity`/`structural` markers are internal; only the tests read them. #100: so
    // are the leniency tags and the forgiven-value walker.
    const internal = [
      "markerOf",
      "identity",
      "structural",
      "leniencyOf",
      "planOf",
      "reportForgivenValues",
    ];
    const exported = Object.keys(await import(new URL(entry, SRC).href));
    expect(exported.length).toBeGreaterThan(0);
    expect(exported.filter((name) => internal.includes(name))).toEqual([]);
  });

  it("lists every package entry point among the published entries", () => {
    expect([...PUBLISHED_ENTRIES].sort()).toEqual(["index.ts", "stage.ts", "testing.ts"]);
  });

  it.each(PUBLISHED_ENTRIES)(
    "keeps the endpoint registry out of everything %s reaches",
    (entry) => {
      const reached = reachableFrom(srcPath(entry), readAbsolute);
      expect(reached.size).toBeGreaterThan(1);
      expect(reached.has(srcPath("endpoint-registry.ts"))).toBe(false);
    },
  );

  it.each(PUBLISHED_ENTRIES)(
    "keeps the experimental reason strings out of every source %s reaches",
    (entry) => {
      // #93: the reasons live in the test-only registry, so they cannot reach the bundle. A reason copied
      // into shipped source would; this checks the bundle's inputs for every reason, verbatim.
      expect(REASONS.length).toBeGreaterThan(0);
      const leaks = [...reachableFrom(srcPath(entry), readAbsolute)].flatMap((file) => {
        const source = readAbsolute(file);
        return REASONS.filter((reason) => source.includes(reason)).map(
          (reason) => `${relative(ROOT, file)}: ${reason}`,
        );
      });
      expect(leaks).toEqual([]);
    },
  );

  it.each(["index.ts", "stage.ts"])(
    "keeps the captures and the testing entry out of everything %s reaches",
    (entry) => {
      const reached = [...reachableFrom(srcPath(entry), readAbsolute)];
      expect(reached).toContain(srcPath("client.ts"));
      const leaks = reached.filter(isTestingOnly).map((file) => relative(ROOT, file));
      expect(leaks).toEqual([]);
    },
  );
});
