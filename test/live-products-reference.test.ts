import { describe, expect, it } from "vitest";
import { type TrendyolCategory, TrendyolClient } from "../src/index.ts";
import { brandPages } from "./fixtures/live/brands.ts";
import { brandsByNameReads } from "./fixtures/live/brands-by-name.ts";
import { cargoProviderReads } from "./fixtures/live/cargo-providers.ts";
import { categoryAttributeValueReads } from "./fixtures/live/category-attribute-values.ts";
import { categoryAttributeReads } from "./fixtures/live/category-attributes.ts";
import { categoryTreeReads } from "./fixtures/live/category-tree.ts";
import { productBaseReads } from "./fixtures/live/product-base.ts";

// Sanitized captures of real reference-data responses (scripts/capture-fixtures.mjs): they prove the schemas
// accept what Trendyol really sends. Reference lists are trimmed, so counts are those of the capture.

interface Read {
  params: Record<string, number | string>;
  pages: unknown[];
}

function clientServing(pages: unknown[]) {
  const queue = [...pages];
  return new TrendyolClient({
    sellerId: 1111,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    fetch: async () => {
      const next = queue.shift();
      if (next === undefined) throw new Error("fake fetch ran out of captured pages");
      return new Response(JSON.stringify(next));
    },
  });
}

function reads(value: unknown): [string, Read][] {
  return Object.entries(value as Record<string, Read[]>).map(([key, [read]]) => {
    if (!read) throw new Error(`empty capture ${key}`);
    return [key, read];
  });
}

function countNodes(nodes: TrendyolCategory[]): number {
  return nodes.reduce((n, node) => n + 1 + countNodes(node.subCategories), 0);
}

describe("captured product base reads", () => {
  it("parses every captured barcode lookup", async () => {
    const captured = productBaseReads as unknown as { parentId: string; pages: unknown[] }[];
    expect(captured.length).toBeGreaterThan(0);
    for (const { parentId, pages } of captured) {
      const result = await clientServing(pages).products.getBase(parentId);
      expect(result.barcode).toBe(parentId);
    }
  });
});

describe("captured brands", () => {
  it("parses every captured page, including the null one past the end", async () => {
    for (const [key, read] of reads(brandPages)) {
      const page = await clientServing(read.pages).catalog.getBrands({
        page: Number(read.params.page),
        size: Number(read.params.size),
      });
      const raw = (read.pages[0] as { brands: unknown[] | null }).brands;
      expect(page.content).toHaveLength(raw?.length ?? 0);
      if (key === "past-the-end") expect(page.content).toEqual([]);
      else expect(page.content.length).toBeGreaterThan(0);
    }
  });

  it("parses the by-name lookups and finds no match for the nonsense name", async () => {
    let matches = 0;
    for (const [name, read] of reads(brandsByNameReads)) {
      const result = await clientServing(read.pages).catalog.getBrandsByName(name);
      expect(result).toHaveLength((read.pages[0] as unknown[]).length);
      matches += result.length;
      if (name === "zzzzqqxx") expect(result).toEqual([]);
    }
    expect(matches).toBeGreaterThan(0);
  });
});

describe("captured categories", () => {
  it("parses every captured tree and keeps the nesting", async () => {
    for (const [key, read] of reads(categoryTreeReads)) {
      const tree = await clientServing(read.pages).catalog.getCategoryTree();
      const raw = (read.pages[0] as { categories: unknown[] }).categories;
      expect(tree).toHaveLength(raw.length);
      expect(countNodes(tree), key).toBeGreaterThan(tree.length);
      for (const root of tree) expect(root.parentId).toBeUndefined();
    }
  });

  it("parses every captured attribute list", async () => {
    const captured = categoryAttributeReads as unknown as { parentId: number; pages: unknown[] }[];
    expect(captured.length).toBeGreaterThan(0);
    for (const { parentId, pages } of captured) {
      const result = await clientServing(pages).catalog.getCategoryAttributes(parentId);
      const raw = (pages[0] as { categoryAttributes: unknown[] }).categoryAttributes;
      expect(result.categoryAttributes).toHaveLength(raw.length);
      for (const attribute of result.categoryAttributes) {
        expect(attribute.attribute.id).toEqual(expect.any(Number));
      }
    }
  });

  it("parses every captured attribute value page", async () => {
    const captured = categoryAttributeValueReads as unknown as {
      categoryId: number;
      attributeId: number;
      pages: { content: unknown[] | null; page: number; size: number }[];
    }[];
    expect(captured.length).toBeGreaterThan(0);
    for (const { categoryId, attributeId, pages } of captured) {
      const client = clientServing(pages);
      for (const raw of pages) {
        const result = await client.catalog.getCategoryAttributeValues(categoryId, attributeId, {
          page: raw.page,
          size: raw.size,
        });
        expect(result.content).toHaveLength(raw.content?.length ?? 0);
      }
    }
  });
});

describe("captured cargo providers", () => {
  it("parses the provider list", async () => {
    const [[, read]] = reads(cargoProviderReads) as [[string, Read]];
    const result = await clientServing(read.pages).catalog.getCargoProviders();
    expect(result).toHaveLength((read.pages[0] as unknown[]).length);
    expect(result.length).toBeGreaterThan(0);
    for (const provider of result) expect(provider.code).not.toBe("");
  });
});
