import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type TrendyolCategory, TrendyolClient } from "../src/index.ts";
import { brandPages } from "../src/testing/captures/brands.ts";
import { brandsByNameReads } from "../src/testing/captures/brands-by-name.ts";
import { cargoProviderReads } from "../src/testing/captures/cargo-providers.ts";
import { categoryAttributeValueReads } from "../src/testing/captures/category-attribute-values.ts";
import { categoryAttributeReads } from "../src/testing/captures/category-attributes.ts";
import { categoryTreeReads } from "../src/testing/captures/category-tree.ts";
import { productBaseReads } from "../src/testing/captures/product-base.ts";
import {
  type CapturedPages,
  createFakeTrendyol,
  type FakeTrendyol,
  jsonResponse,
} from "../src/testing.ts";

// Sanitized captures of real reference-data responses (scripts/capture-fixtures.mjs), served by the fake
// Trendyol: they prove the schemas accept what Trendyol really sends. Reference lists are trimmed, so counts
// are those of the capture.

const CATEGORY_TREE = "GET /product/product-categories";

let fake: FakeTrendyol;
let client: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol();
  client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
});

afterEach(() => {
  fake.assertDone();
});

/** The single capture under each key. */
function reads<Page>(
  record: Record<string, CapturedPages<Page>[]>,
): [string, CapturedPages<Page>][] {
  return Object.entries(record).map(([key, [read]]) => {
    if (!read) throw new Error(`empty capture ${key}`);
    return [key, read];
  });
}

function countNodes(nodes: TrendyolCategory[]): number {
  return nodes.reduce((n, node) => n + 1 + countNodes(node.subCategories), 0);
}

describe("captured product base reads", () => {
  it("parses every captured barcode lookup", async () => {
    const captured = productBaseReads;
    expect(captured.length).toBeGreaterThan(0);
    for (const { parentId } of captured) {
      const result = await client.products.getBase(String(parentId));
      expect(result.barcode).toBe(String(parentId));
    }
  });
});

describe("captured brands", () => {
  it("parses every captured page, including the null one past the end", async () => {
    for (const [key, read] of reads(brandPages)) {
      const page = await client.catalog.getBrands({
        page: Number(read.params.page),
        size: Number(read.params.size),
      });
      const raw = read.pages[0]?.brands;
      expect(page.content).toHaveLength(raw?.length ?? 0);
      if (key === "past-the-end") expect(page.content).toEqual([]);
      else expect(page.content.length).toBeGreaterThan(0);
    }
  });

  it("parses the by-name lookups and finds no match for the nonsense name", async () => {
    let matches = 0;
    for (const [name, read] of reads(brandsByNameReads)) {
      const result = await client.catalog.getBrandsByName(name);
      expect(result).toHaveLength(read.pages[0]?.length ?? -1);
      matches += result.length;
      if (name === "zzzzqqxx") expect(result).toEqual([]);
    }
    expect(matches).toBeGreaterThan(0);
  });
});

describe("captured categories", () => {
  it("parses every captured tree and keeps the nesting", async () => {
    for (const [key, read] of reads(categoryTreeReads)) {
      // The fake matches captures by path and query only, so the `storefrontcode: AE` capture (same path
      // and query as `all`) is scripted explicitly.
      if (key === "ae") fake.script(CATEGORY_TREE, jsonResponse(read.pages[0]));
      const tree = await client.catalog.getCategoryTree({
        ...(typeof read.params.name === "string" ? { name: read.params.name } : {}),
        ...(key === "ae" ? { storefrontCode: "AE" } : {}),
      });
      const first = read.pages[0];
      const raw = Array.isArray(first) ? first : (first?.categories ?? []);
      expect(tree).toHaveLength(raw.length);
      expect(countNodes(tree), key).toBeGreaterThan(tree.length);
      for (const root of tree) expect(root.parentId).toBeUndefined();
    }
  });

  it("parses every captured attribute list", async () => {
    const captured = categoryAttributeReads;
    expect(captured.length).toBeGreaterThan(0);
    for (const { parentId, pages } of captured) {
      const result = await client.catalog.getCategoryAttributes(Number(parentId));
      const raw = pages[0]?.categoryAttributes ?? [];
      expect(result.categoryAttributes).toHaveLength(raw.length);
      for (const attribute of result.categoryAttributes) {
        expect(attribute.attribute.id).toEqual(expect.any(Number));
      }
    }
  });

  it("parses every captured attribute value page", async () => {
    const captured = categoryAttributeValueReads;
    expect(captured.length).toBeGreaterThan(0);
    for (const { categoryId, attributeId, pages } of captured) {
      for (const raw of pages) {
        const result = await client.catalog.getCategoryAttributeValues(categoryId, attributeId, {
          page: raw.page ?? 0,
          size: raw.size ?? 0,
        });
        expect(result.content).toHaveLength(raw.content?.length ?? 0);
      }
    }
  });
});

describe("captured cargo providers", () => {
  it("parses the provider list", async () => {
    const [entry] = reads(cargoProviderReads);
    const result = await client.catalog.getCargoProviders();
    expect(result).toHaveLength(entry?.[1].pages[0]?.length ?? -1);
    expect(result.length).toBeGreaterThan(0);
    for (const provider of result) expect(provider.code).not.toBe("");
  });
});
