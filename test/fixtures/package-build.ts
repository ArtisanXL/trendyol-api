// Readers for the package build that `test/setup/build-package.ts` makes (ADR-0012). Regex-based: the
// `typescript` package is the native port, with no JS compiler API.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The entry modules of package.json `exports`, by subpath. */
export const ENTRIES = { ".": "index", "./stage": "stage", "./testing": "testing" } as const;
export type Subpath = keyof typeof ENTRIES;

/** `source` without comments, so a JSDoc mention never counts as a reference. */
export function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

/** Every name a built entry `.d.ts` exports: declarations marked `export` and `export { ... }` lists. */
export function exportedNames(dts: string): string[] {
  const code = withoutComments(dts);
  const names = new Set<string>();
  const declared = /^export (?:declare )?(?:const|function|class|interface|type|enum) (\w+)/gm;
  for (const [, name] of code.matchAll(declared)) names.add(name as string);
  for (const [, list] of code.matchAll(/^export (?:type )?\{([^}]*)\}/gm)) {
    for (const entry of (list as string).split(",")) {
      const name = entry
        .trim()
        .replace(/^type /, "")
        .split(/ as /)
        .at(-1);
      if (name) names.add(name);
    }
  }
  return [...names].sort();
}

/** The text of every `.d.ts` in `dist`, without comments, import lines and `export { ... }` lists. */
export function declarationBodies(dist: string): string {
  return readdirSync(dist)
    .filter((file) => file.endsWith(".d.ts"))
    .map((file) => withoutComments(readFileSync(join(dist, file), "utf8")))
    .join("\n")
    .replace(/^export (?:type )?\{[^}]*\};?/gm, "")
    .replace(/^import [^;]*;/gm, "");
}

/**
 * How often `name` is used in `bodies` beyond its own declaration: in a member, parameter or result type, or
 * in another type. Zero means no public signature can reach it.
 */
export function referencesTo(name: string, bodies: string): number {
  const all = bodies.match(new RegExp(`\\b${name}\\b`, "g"))?.length ?? 0;
  const declaration = new RegExp(
    `^(?:export )?(?:declare )?(?:interface|type|class|const|function) ${name}\\b`,
    "gm",
  );
  return all - (bodies.match(declaration)?.length ?? 0);
}
