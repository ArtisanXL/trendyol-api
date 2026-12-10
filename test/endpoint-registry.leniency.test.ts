import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import type { ForgivenField } from "../src/client.ts";
import { ENDPOINTS } from "../src/endpoint-registry.ts";
import { planOf, reportForgivenValues } from "../src/forgiven-values.ts";
import { markerOf, opaque } from "../src/schemas.ts";

// The leniency rule (ADR-0003, #63), checked for every declared response schema. The walker reads each schema's
// shape, builds a valid synthetic body, then puts a wrong-typed value at every leaf and every container:
// - a forgiving leaf reads as undefined (a list as []) and nothing else changes;
// - an identity or structural leaf, a list item that is not an object, and a checked list fail the parse;
// - inside a nested single object (`nested`), a broken identity makes that object read as undefined;
// - inside the inventory's drop-and-count list, a broken variant is dropped (the documented exception).
// The walker throws on any zod type it does not handle, unions included, so no shape slips past.

/**
 * Split writes hand the payload over untouched through `raw(parse)`, outside the rule: their answer is not the
 * record of the write, the order stream is (ADR-0003, #101).
 */
const SKIPPED_RAW = [
  "multiSplitShipmentPackage",
  "splitMultiPackagesByQuantity",
  "splitShipmentPackage",
  "splitShipmentPackageByQuantity",
];

type Schema = z.ZodMiniType;
type Key = string | number;
/** What a wrong value must do: fail the parse, read as undefined/[] in place, or be absorbed by a container. */
type Outcome = "throws" | "forgiven" | "nested" | "dropped";
type Absorber = "none" | "nested" | "dropped";
type Position = "root" | "field" | "item";

interface Probe {
  path: readonly Key[];
  wrong: unknown;
  outcome: Outcome;
  /** Set on an identity or structural leaf. */
  marker?: "identity" | "structural";
}

interface Walked {
  sample: unknown;
  probes: Probe[];
}

interface Context {
  path: readonly Key[];
  position: Position;
  absorber: Absorber;
  stack: ReadonlySet<Schema>;
}

// biome-ignore lint/suspicious/noExplicitAny: zod's def is read structurally
const defOf = (schema: Schema): any => (schema as unknown as { _zod: { def: unknown } })._zod.def;

const SAMPLES: readonly unknown[] = ["1", 1, true, { key: "value" }, ["1"]];
const WRONG: readonly unknown[] = [{ wrong: true }, "wrong", ["wrong"]];

const where = (path: readonly Key[]) => path.join(".") || "(root)";

function readLeaf(schema: Schema, value: unknown): { ok: boolean; value?: unknown } {
  const parsed = z.object({ v: schema }).safeParse({ v: value });
  return parsed.success ? { ok: true, value: parsed.data.v } : { ok: false };
}

const isForgivenValue = (value: unknown) =>
  value === undefined || (Array.isArray(value) && value.length === 0);

function sampleOf(schema: Schema, path: readonly Key[], forgiving: boolean): unknown {
  const sample = SAMPLES.find((candidate) => {
    const read = readLeaf(schema, candidate);
    return read.ok && !(forgiving && isForgivenValue(read.value));
  });
  if (sample === undefined) throw new Error(`no valid sample for ${where(path)}`);
  return sample;
}

/** The element schema when `schema` is a list (a checked `listOf` or a `forgivingList`), else undefined. */
function elementOf(schema: Schema): Schema | undefined {
  const def = defOf(schema);
  switch (def.type) {
    case "array":
      return def.element;
    case "pipe":
      return (
        elementOf(def.out) ?? (defOf(def.out).type === "transform" ? elementOf(def.in) : undefined)
      );
    case "optional":
    case "nullable":
      return elementOf(def.innerType);
    default:
      return undefined;
  }
}

/** The object shape a `nested` (or the inventory's caught variant) wraps. */
function caughtObjectOf(schema: Schema): Schema | undefined {
  const def = defOf(schema);
  switch (def.type) {
    case "object":
      return schema;
    case "pipe":
      return caughtObjectOf(def.in);
    case "optional":
    case "nullable":
      return caughtObjectOf(def.innerType);
    default:
      return undefined;
  }
}

function walkItems(element: Schema, ctx: Context): Walked {
  const item = walk(element, { ...ctx, path: [...ctx.path, 0], position: "item" });
  return { sample: item.sample === undefined ? [] : [item.sample], probes: item.probes };
}

function walk(schema: Schema, ctx: Context): Walked {
  const { path } = ctx;
  const marker = markerOf(schema);
  const absorbed: Outcome = ctx.absorber === "none" ? "throws" : ctx.absorber;

  if (marker === "forgiving") {
    const sample = sampleOf(schema, path, true);
    const wrong = WRONG.find((candidate) => isForgivenValue(readLeaf(schema, candidate).value));
    if (wrong === undefined) {
      // Only `opaque` keeps every value; any other reader must turn some wrong type into undefined.
      if (schema !== opaque) throw new Error(`forgiving leaf ${where(path)} keeps every value`);
      return { sample, probes: [] };
    }
    return { sample, probes: [{ path, wrong, outcome: "forgiven" }] };
  }
  if (marker === "identity" || marker === "structural") {
    const wrong = WRONG.find((candidate) => !readLeaf(schema, candidate).ok);
    if (wrong === undefined) throw new Error(`${marker} field ${where(path)} accepts every value`);
    const self: Probe = {
      path,
      wrong,
      outcome: marker === "structural" ? "throws" : absorbed,
      marker,
    };
    const element = elementOf(schema);
    if (element === undefined) {
      return { sample: sampleOf(schema, path, false), probes: [self] };
    }
    const items = walkItems(element, ctx);
    return { sample: items.sample, probes: [self, ...items.probes] };
  }

  const def = defOf(schema);
  switch (def.type) {
    case "object": {
      if (ctx.position === "field") {
        throw new Error(`plain object at ${where(path)}: a nested object must be \`nested\``);
      }
      const sample: Record<string, unknown> = {};
      const probes: Probe[] = [];
      for (const [key, field] of Object.entries(def.shape as Record<string, Schema>)) {
        const walked = walk(field, { ...ctx, path: [...path, key], position: "field" });
        if (walked.sample !== undefined) sample[key] = walked.sample;
        probes.push(...walked.probes);
      }
      if (ctx.position === "item") probes.push({ path, wrong: "wrong", outcome: absorbed });
      return { sample, probes };
    }
    case "catch": {
      const object = caughtObjectOf(def.innerType);
      if (object === undefined) throw new Error(`catch without an object at ${where(path)}`);
      const absorber: Absorber = ctx.position === "item" ? "dropped" : "nested";
      const inner = walk(object, { ...ctx, position: "root", absorber });
      return {
        sample: inner.sample,
        probes: [...inner.probes, { path, wrong: "wrong", outcome: absorber }],
      };
    }
    case "pipe": {
      if (defOf(def.out).type === "array") {
        // A forgivingList: a non-array reads as [].
        const items = walkItems(defOf(def.out).element, ctx);
        return {
          sample: items.sample,
          probes: [{ path, wrong: "wrong", outcome: "forgiven" }, ...items.probes],
        };
      }
      if (defOf(def.out).type === "transform") return walk(def.in, ctx);
      if (defOf(def.in).type === "transform") return walk(def.out, ctx);
      throw new Error(`unhandled pipe at ${where(path)}`);
    }
    case "array": {
      if (ctx.position !== "root") {
        throw new Error(`checked list at ${where(path)}: mark it structural or use forgivingList`);
      }
      return walkItems(def.element, ctx);
    }
    case "optional":
    case "nullable":
    case "prefault":
    case "default":
      return walk(def.innerType, ctx);
    case "lazy": {
      if (ctx.stack.has(schema)) return { sample: undefined, probes: [] };
      return walk(def.getter(), { ...ctx, stack: new Set([...ctx.stack, schema]) });
    }
    default:
      throw new Error(`unhandled zod type "${def.type}" at ${where(path)}`);
  }
}

function walkRoot(schema: Schema): Walked {
  return walk(schema, { path: [], position: "root", absorber: "none", stack: new Set() });
}

function withValue(value: unknown, path: readonly Key[], replacement: unknown): unknown {
  if (path.length === 0) return replacement;
  const [key, ...rest] = path as [Key, ...Key[]];
  const copy = (Array.isArray(value) ? [...value] : { ...(value as object) }) as Record<
    Key,
    unknown
  >;
  copy[key] = withValue(copy[key], rest, replacement);
  return copy;
}

interface Change {
  path: string;
  before: unknown;
  after: unknown;
}

/** Where `after` differs from `before`; a changed list length is one change at the list. */
function changes(before: unknown, after: unknown, path: readonly Key[] = []): Change[] {
  if (Object.is(before, after)) return [];
  const bothObjects =
    typeof before === "object" &&
    before !== null &&
    typeof after === "object" &&
    after !== null &&
    Array.isArray(before) === Array.isArray(after);
  if (!bothObjects) return [{ path: where(path), before, after }];
  if (Array.isArray(before) && before.length !== (after as unknown[]).length) {
    return [{ path: where(path), before, after }];
  }
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].flatMap((key) =>
    changes((before as Record<string, unknown>)[key], (after as Record<string, unknown>)[key], [
      ...path,
      key,
    ]),
  );
}

/** Every declared `json` response schema, once, with the operations that declare it. */
function declaredSchemas() {
  const byName = new Map<Schema, string[]>();
  const raw: string[] = [];
  for (const [op, endpoint] of Object.entries(ENDPOINTS)) {
    const response = endpoint.response;
    if (response.mode === "raw") raw.push(op);
    if (response.mode !== "json") continue;
    byName.set(response.schema, [...(byName.get(response.schema) ?? []), op]);
  }
  return {
    schemas: [...byName].map(([schema, ops]) => ({ name: ops.sort().join(", "), schema })),
    raw: [...new Set(raw)].sort(),
  };
}

const { schemas, raw } = declaredSchemas();

/**
 * Every checked field, per declared schema: `i` an identity field, `s` a structural field (GLOSSARY "Responses").
 * Written from the list in #63, not derived from the schemas, so a field that silently changes kind fails here.
 */
const CHECKED: Record<string, readonly string[]> = {
  getBrands: ["s brands", "i brands.0.id"],
  getBrandsByName: ["i 0.id"],
  getCategoryTree: ["i 0.id", "i 0.subCategories.0.id"],
  getCategoryAttributes: ["i categoryAttributes.0.attribute.id"],
  getCategoryAttributeValues: [
    "s totalPages",
    "s size",
    "s nextPageToken",
    "s content",
    "i content.0.attributeValueId",
  ],
  getCargoProviders: ["i 0.code"],
  getClaims: [
    "s totalPages",
    "s size",
    "s nextPageToken",
    "s content",
    "i content.0.claimId",
    "i content.0.items.0.claimItems.0.id",
  ],
  getClaimItemAudits: [],
  getClaimIssueReasons: ["i 0.id"],
  getCompensationTickets: ["s data"],
  createClaim: ["i claimId"],
  "getOtherFinancials, getSettlements": [
    "s totalPages",
    "s size",
    "s nextPageToken",
    "s content",
    "i content.0.id",
  ],
  getPaymentOrders: ["s totalPages", "s size", "s nextPageToken", "s content", "i content.0.id"],
  getCargoInvoiceItems: ["s totalPages", "s size", "s nextPageToken", "s content"],
  getCountries: ["i 0.id"],
  "getAzerbaijanCities, getAzerbaijanDistricts, getTurkeyCities, getTurkeyDistricts": ["i 0.id"],
  getTurkeyNeighborhoods: ["i 0.id"],
  "getCitiesByCountry, getDistrictsByCity": ["i 0.id"],
  getShipmentPackagesStream: [
    "s content",
    "i content.0.shipmentPackageId",
    "i content.0.orderNumber",
    "i content.0.lines.0.lineId",
    "s size",
    "s hasMore",
    "s nextCursor",
  ],
  getCommonLabel: [],
  "archiveProducts, createProducts, deleteProducts, unlockProducts, updateContentBulk, updateDeliveryInfoBulk, updatePriceAndInventory, updateUnapprovedProducts, updateVariantBulk":
    ["i batchRequestId"],
  createBrand: ["i brandId"],
  getBuyboxInformation: ["i buyboxInfo.0.barcode"],
  getBatchRequestResult: [],
  getUpdateAudits: ["s content"],
  getProductBase: ["i barcode"],
  filterApprovedProducts: [
    "s totalPages",
    "s size",
    "s nextPageToken",
    "s content",
    "i content.0.contentId",
    "i content.0.productMainId",
    "i content.0.variants.0.barcode",
  ],
  filterUnapprovedProducts: [
    "s totalPages",
    "s size",
    "s nextPageToken",
    "s content",
    "i content.0.variants.0.barcode",
  ],
  filterApprovedProductsInventoryAndPrice: [
    "s totalPages",
    "s size",
    "s nextPageToken",
    "s content",
    "i content.0.contentId",
    "i content.0.productMainId",
    "i content.0.variants.0.barcode",
  ],
  getQuestionFilter: ["s totalPages", "s size", "s nextPageToken", "s content", "i content.0.id"],
  getQuestion: ["i id"],
  getSuppliersAddresses: [
    "i supplierAddresses.0.id",
    "i defaultShipmentAddress.id",
    "i defaultInvoiceAddress.id",
  ],
  createTestOrder: ["i orderNumber"],
  getWebhooks: ["i 0.id"],
  createWebhook: ["i id"],
};

describe("leniency rule", () => {
  it("skips exactly the raw(parse) endpoints", () => {
    expect(raw).toEqual(SKIPPED_RAW);
    expect(schemas.length).toBeGreaterThan(30);
  });

  it.each(schemas)(
    "$name: a wrong type fails only identity and structural fields",
    ({ schema }) => {
      const { sample, probes } = walkRoot(schema);
      const baseline = schema.safeParse(sample);
      expect(baseline.success, "the synthetic body parses").toBe(true);
      expect(probes.length).toBeGreaterThan(0);

      for (const { path, wrong, outcome } of probes) {
        const label = `${where(path)} = ${JSON.stringify(wrong)} (${outcome})`;
        const parsed = schema.safeParse(withValue(sample, path, wrong));
        if (outcome === "throws") {
          expect(parsed.success, label).toBe(false);
          continue;
        }
        expect(parsed.success, label).toBe(true);
        const changed = changes(baseline.data, parsed.data);
        if (outcome === "dropped") {
          expect(changed.length, label).toBeGreaterThan(0);
          continue;
        }
        expect(changed, label).toHaveLength(1);
        expect(isForgivenValue(changed[0]?.after), label).toBe(true);
      }
    },
  );
});

describe("checked fields", () => {
  it("are exactly the identity and structural fields #63 lists", () => {
    const actual = Object.fromEntries(
      schemas.map(({ name, schema }) => [
        name,
        walkRoot(schema).probes.flatMap((probe) =>
          probe.marker ? [`${probe.marker[0]} ${where(probe.path)}`] : [],
        ),
      ]),
    );
    expect(actual).toEqual(CHECKED);
  });
});

/** The forgiven values the walker reports for `payload`, without the operation. */
function forgiven(schema: Schema, payload: unknown) {
  const found: Omit<ForgivenField, "operation">[] = [];
  reportForgivenValues(schema, payload, "op", ({ operation: _, ...field }) => found.push(field));
  return found;
}

/** A probe path in the walker's wire notation: `content.0.price` -> `content[].price`. */
const wirePath = (path: readonly Key[]) =>
  path.reduce<string>(
    (out, key) => (typeof key === "number" ? `${out}[]` : out === "" ? key : `${out}.${key}`),
    "",
  );

describe("forgiven-value plans and reports (#100)", () => {
  it("throws when building the plan of a zod type it does not handle, such as a union", () => {
    expect(() => planOf(z.object({ a: z.union([z.string(), z.number()]) }))).toThrow(/union/);
  });

  it.each(schemas)("$name: builds a walk plan", ({ schema }) => {
    expect(() => planOf(schema)).not.toThrow();
  });

  it.each(schemas)("$name: reports each probe's wrong value at its wire path", ({ schema }) => {
    const { sample, probes } = walkRoot(schema);
    expect(forgiven(schema, sample), "the synthetic body").toEqual([]);

    for (const { path, wrong, outcome } of probes) {
      if (outcome === "throws") continue;
      const label = `${where(path)} = ${JSON.stringify(wrong)} (${outcome})`;
      const reports = forgiven(schema, withValue(sample, path, wrong));
      expect(reports, label).toHaveLength(1);
      const [report] = reports;
      if (outcome === "forgiven") {
        expect(report, label).toEqual({ path: wirePath(path), reason: "wrong-type", count: 1 });
        continue;
      }
      // Absorbed by a container: reported once, at the nested object or the list that drops the entry.
      const reason = outcome === "nested" ? "dropped-object" : "dropped-entry";
      expect(report?.reason, label).toBe(reason);
      expect(report?.count, label).toBe(1);
      expect(wirePath(path).startsWith(report?.path ?? "\0"), label).toBe(true);
    }
  });
});

describe("probe walker", () => {
  it("throws on a zod type it does not handle, such as a union", () => {
    expect(() => walkRoot(z.object({ a: z.union([z.string(), z.number()]) }))).toThrow(/union/);
  });

  it("throws on an unmarked strict field and a plain nested object", () => {
    expect(() => walkRoot(z.object({ a: z.number() }))).toThrow(/number/);
    expect(() => walkRoot(z.object({ a: z.object({}) }))).toThrow(/nested/);
  });
});
