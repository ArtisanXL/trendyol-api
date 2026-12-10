import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type * as z from "zod/mini";
import { ENDPOINTS } from "../src/endpoint-registry.ts";

// Capture coverage (#63): every declared response schema is proven against a real Trendyol answer. A capture
// covers a schema when it is typed with that schema (`Wire<typeof Schema>`) or with what the schema wraps at its
// root, such as the item schema of a list body. A capture of a field's schema (a page's item) does not count.
// The allowlist names today's uncaptured schemas; it may only shrink: a schema that gains a capture must leave it,
// and a new schema without one fails.

const UNCAPTURED = [
  "TrendyolBatchAccepted",
  "TrendyolContentPage",
  "TrendyolCreatedBrand",
  "TrendyolInventoryPage",
  "TrendyolUnapprovedContentPage",
  "TrendyolUpdateAuditPage",
  "TrendyolWebhookCreated",
];

type Schema = z.ZodMiniType;

const SRC = new URL("../src/", import.meta.url);
const CAPTURES = new URL("testing/captures/", SRC);

/** Every exported schema of the `*-schemas.ts` modules, by instance. */
const schemaNames = new Map<unknown, string>();
for (const file of readdirSync(SRC).filter((name) => name.endsWith("-schemas.ts"))) {
  const module: Record<string, unknown> = await import(new URL(file, SRC).href);
  for (const [name, value] of Object.entries(module)) {
    if (name.startsWith("Trendyol") && typeof value === "object") schemaNames.set(value, name);
  }
}
const schemaByName = new Map([...schemaNames].map(([schema, name]) => [name, schema as Schema]));

/** Schema names the captures are typed with. */
const capturedNames = new Set(
  readdirSync(CAPTURES)
    .filter((name) => name.endsWith(".ts"))
    .flatMap((file) =>
      [...readFileSync(new URL(file, CAPTURES), "utf8").matchAll(/Wire<typeof (\w+)>/g)].map(
        (match) => match[1] as string,
      ),
    )
    .filter((name) => name !== "Schema"),
);

/** `schema` and what it wraps at its root (pipe ends, inner types, list items), never an object's fields. */
function rootChain(schema: Schema, seen = new Set<unknown>()): Set<unknown> {
  if (seen.has(schema)) return seen;
  seen.add(schema);
  // biome-ignore lint/suspicious/noExplicitAny: zod's def is read structurally
  const def = (schema as unknown as { _zod: { def: any } })._zod.def;
  for (const child of [def.in, def.out, def.innerType, def.element].filter(Boolean)) {
    rootChain(child, seen);
  }
  return seen;
}

/** Every declared `json` response schema, by name (its export name, else its operations). */
function declared(): Map<string, Schema> {
  const result = new Map<string, Schema>();
  for (const [op, endpoint] of Object.entries(ENDPOINTS)) {
    if (endpoint.response.mode !== "json") continue;
    const schema = endpoint.response.schema;
    result.set(schemaNames.get(schema) ?? op, schema);
  }
  return result;
}

describe("capture coverage", () => {
  it("reads the captures and the schema modules", () => {
    expect(capturedNames.size).toBeGreaterThan(20);
    for (const name of capturedNames) expect(schemaByName.has(name), name).toBe(true);
  });

  it("captures every declared response schema outside the shrinking allowlist", () => {
    const captured = [...capturedNames].map((name) => schemaByName.get(name));
    const uncaptured = [...declared()]
      .filter(([, schema]) => {
        const inside = rootChain(schema);
        return !captured.some((capture) => inside.has(capture));
      })
      .map(([name]) => name)
      .sort();
    expect(uncaptured).toEqual(UNCAPTURED);
  });
});
