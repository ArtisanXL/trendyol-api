// The forgiven-value walker (#100, ADR-0013): after a `json(schema)` answer parsed, it walks the schema and the
// raw payload side by side and reports where the leniency rule lost data. It runs only when the client has an
// `onForgivenField` callback, so parsing without one does no extra work.
//
// Internal: no package entry re-exports this module (test/architecture.test.ts). It reads the leniency helpers'
// explicit tags (`leniencyOf`, schemas.ts) and, for the plain structure in between (objects, optional and
// nullable wrappers, lazy schemas, pipes, arrays), zod's def. A zod type it does not know throws when the plan
// is built; `test/endpoint-registry.leniency.test.ts` builds the plan of every declared schema, so a zod
// upgrade that breaks the walker fails CI.
import type * as z from "zod/mini";
import type { ForgivenField } from "./client.ts";
import { isRecord, leniencyOf, markerOf } from "./schemas.ts";

type Schema = z.ZodMiniType;

/** What the walker does at one schema position. */
export type Plan =
  | { readonly kind: "none" }
  | { readonly kind: "reader"; readonly lost: (value: unknown) => boolean }
  | { readonly kind: "entries"; readonly dropped: (entry: unknown) => boolean }
  | { readonly kind: "object"; readonly fields: [key: string, plan: Plan][] }
  | { readonly kind: "list"; readonly item: Plan; readonly forgiving: boolean }
  | { readonly kind: "droppable"; readonly schema: Schema; readonly item: Plan }
  | { readonly kind: "nested"; readonly schema: Schema; readonly object: Plan }
  | { readonly kind: "unwrap"; readonly key: string; readonly inner: Plan };

const NONE: Plan = { kind: "none" };

// biome-ignore lint/suspicious/noExplicitAny: zod's def is read structurally
const defOf = (schema: Schema): any => (schema as unknown as { _zod: { def: unknown } })._zod.def;

const plans = new WeakMap<Schema, Plan>();

/**
 * The walk plan of `schema`, built once and cached. Throws on a zod type the walker does not handle, or on a
 * plain leaf outside an identity or structural field (every forgiving leaf is a tagged reader).
 */
export function planOf(schema: Schema): Plan {
  return build(schema, false);
}

function build(schema: Schema, checked: boolean): Plan {
  const cached = plans.get(schema);
  if (cached) return cached;
  const marker = markerOf(schema);
  const inChecked = checked || marker === "identity" || marker === "structural";
  const leniency = leniencyOf(schema);
  if (leniency) {
    switch (leniency.kind) {
      case "reader":
        return remember(schema, { kind: "reader", lost: leniency.lost });
      case "entries":
        return remember(schema, { kind: "entries", dropped: leniency.dropped });
      case "list":
        return remember(schema, {
          kind: "list",
          item: build(leniency.item, false),
          forgiving: true,
        });
      case "droppable":
        return remember(schema, {
          kind: "droppable",
          schema: leniency.item,
          item: build(leniency.item, false),
        });
      case "nested":
        return remember(schema, {
          kind: "nested",
          schema: leniency.object,
          object: build(leniency.object, false),
        });
      case "unwrap":
        return remember(schema, {
          kind: "unwrap",
          key: leniency.key,
          inner: build(leniency.inner, false),
        });
      case "inner":
        return remember(schema, build(leniency.inner, false));
    }
  }

  const def = defOf(schema);
  switch (def.type) {
    case "object": {
      // Cached before its fields are built, so a recursive shape (the category tree) ends.
      const fields: [string, Plan][] = [];
      const plan = remember(schema, { kind: "object", fields });
      for (const [key, field] of Object.entries(def.shape as Record<string, Schema>)) {
        const fieldPlan = build(field, inChecked);
        if (fieldPlan !== NONE) fields.push([key, fieldPlan]);
      }
      return plan;
    }
    case "array":
      return remember(schema, { kind: "list", item: build(def.element, false), forgiving: false });
    case "pipe": {
      // A transform after the parse (`lenient`, a page rename) leaves the wire shape to the input side.
      if (defOf(def.out).type === "transform") return remember(schema, build(def.in, inChecked));
      throw new Error(
        `forgiven-value walker: unhandled pipe (${defOf(def.in).type} -> ${defOf(def.out).type})`,
      );
    }
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
      return remember(schema, build(def.innerType, inChecked));
    case "lazy":
      return remember(schema, build(def.getter(), inChecked));
    default:
      // A plain leaf is checked, never forgiven, inside an identity or structural field.
      if (inChecked) return NONE;
      throw new Error(`forgiven-value walker: unhandled zod type "${def.type}"`);
  }
}

function remember(schema: Schema, plan: Plan): Plan {
  plans.set(schema, plan);
  return plan;
}

type ForgivenReason = ForgivenField["reason"];

type Found = Map<string, { path: string; reason: ForgivenReason; count: number }>;

const fieldPath = (path: string, key: string) => (path === "" ? key : `${path}.${key}`);
const itemPath = (path: string) => `${path}[]`;
const present = (value: unknown) => value !== undefined && value !== null;

function add(found: Found, path: string, reason: ForgivenReason, count = 1): void {
  const key = `${reason} ${path}`;
  const entry = found.get(key);
  if (entry) entry.count += count;
  else found.set(key, { path, reason, count });
}

function walk(plan: Plan, value: unknown, path: string, found: Found): void {
  switch (plan.kind) {
    case "none":
      break;
    case "reader":
      if (plan.lost(value)) add(found, path, "wrong-type");
      break;
    case "entries":
      if (!present(value)) break;
      if (!Array.isArray(value)) {
        add(found, path, "wrong-type");
        break;
      }
      {
        const dropped = value.filter(plan.dropped).length;
        if (dropped > 0) add(found, itemPath(path), "dropped-entry", dropped);
      }
      break;
    case "object":
      if (!isRecord(value)) break;
      for (const [key, field] of plan.fields) walk(field, value[key], fieldPath(path, key), found);
      break;
    case "list":
      if (!present(value)) break;
      if (!Array.isArray(value)) {
        if (plan.forgiving) add(found, path, "wrong-type");
        break;
      }
      for (const entry of value) walk(plan.item, entry, itemPath(path), found);
      break;
    case "droppable":
      // `path` is already the list's item path. A null entry is dropped too, but it is not a forgiven value.
      if (!present(value)) break;
      if (plan.schema.safeParse(value).success) walk(plan.item, value, path, found);
      else add(found, path, "dropped-entry");
      break;
    case "nested":
      if (!present(value)) break;
      // A dropped object reports once; nothing inside it does.
      if (isRecord(value) && plan.schema.safeParse(value).success) {
        walk(plan.object, value, path, found);
      } else {
        add(found, path, "dropped-object");
      }
      break;
    case "unwrap":
      if (isRecord(value)) walk(plan.inner, value[plan.key], fieldPath(path, plan.key), found);
      else walk(plan.inner, value, path, found);
      break;
  }
}

/**
 * Reports the forgiven values of one successfully parsed answer to `onForgivenField`: once per distinct path
 * and reason, with a count. The callback runs synchronously; what it returns is ignored (a rejected promise is
 * absorbed) and anything it throws is swallowed, so the read result never changes.
 */
export function reportForgivenValues(
  schema: Schema,
  payload: unknown,
  operation: string,
  onForgivenField: (field: ForgivenField) => void,
): void {
  const found: Found = new Map();
  walk(planOf(schema), payload, "", found);
  for (const { path, reason, count } of found.values()) {
    try {
      const returned: unknown = onForgivenField({ operation, path, reason, count });
      if (returned instanceof Promise) returned.catch(() => {});
    } catch {
      // Swallowed on purpose (ADR-0013): a broken callback must not break a read.
    }
  }
}
