import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  TrendyolApiError,
  type TrendyolCategory,
  TrendyolClient,
  TrendyolTimeoutError,
} from "../src/index.ts";
import { brandPages } from "../src/testing/captures/brands.ts";
import { brandsByNameReads } from "../src/testing/captures/brands-by-name.ts";
import { cargoProviderReads } from "../src/testing/captures/cargo-providers.ts";
import { categoryAttributeValueReads } from "../src/testing/captures/category-attribute-values.ts";
import { categoryAttributeReads } from "../src/testing/captures/category-attributes.ts";
import { categoryTreeReads } from "../src/testing/captures/category-tree.ts";
import { productBaseReads } from "../src/testing/captures/product-base.ts";
import {
  stageBrandInvalidStorefront,
  stageContentUpdateFailed,
  stageUnlockStuck,
  stageUpdateAuditFail,
  stageUpdateAuditsNoStatus,
} from "../src/testing/captures/stage-errors.ts";
import {
  type CapturedPages,
  createFakeTrendyol,
  type FakeTrendyol,
  jsonResponse,
  type Reply,
  stageError,
} from "../src/testing.ts";
import { PNG_BYTES } from "./fixtures/orders.writes.ts";

// Sanitized captures of real reference-data responses (scripts/capture-fixtures.mjs), served by the fake
// Trendyol: they prove the schemas accept what Trendyol really sends. Reference lists are trimmed, so counts
// are those of the capture.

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
      const storefrontCode = read.headers?.storefrontcode;
      const tree = await client.catalog.getCategoryTree({
        ...(typeof read.params.name === "string" ? { name: read.params.name } : {}),
        ...(storefrontCode !== undefined ? { storefrontCode } : {}),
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

// Stage answers of 2026-12-07 (issues #37, #38, #39), replayed through the real methods. The library does
// not enforce any of these server rules (ADR-0003): the calls in the table and the createClaim loop reach the
// wire, and the typed error carries the status and the parsed body. The strict-`params` test is the one
// case that is refused locally, before any request.

const BRANDS = "POST /product/sellers/{sellerId}/brands";
const UPDATE_AUDITS = "GET /product/sellers/{sellerId}/products/{contentId}/update-audits";
const BATCH_RESULT = "GET /product/sellers/{sellerId}/products/batch-requests/{batchRequestId}";

const fakes: FakeTrendyol[] = [];

function make() {
  const fake = createFakeTrendyol({ sellerId: 12345 });
  fakes.push(fake);
  const client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
  return { fake, client, requests: fake.requests };
}

/** A fake whose `routes` always answer `reply`. */
function answering(routes: string | readonly string[], reply: Reply) {
  const made = make();
  for (const route of typeof routes === "string" ? [routes] : routes) {
    made.fake.route(route, () => reply);
  }
  return made;
}

const PRODUCTS = "https://apigw.trendyol.com/integration/product/sellers/12345";

type Case = [
  name: string,
  call: (c: TrendyolClient) => Promise<unknown>,
  status: number,
  body: unknown,
  method: string,
  url: string,
  route: string,
];

const refusals: Case[] = [
  [
    "brand: storefront code AZ",
    (c) => c.products.createBrand({ name: "X", images: [PNG_BYTES] }, { storefrontCode: "AZ" }),
    400,
    stageBrandInvalidStorefront,
    "POST",
    `${PRODUCTS}/brands`,
    BRANDS,
  ],
  [
    "update audits without a status",
    (c) => c.products.getUpdateAudits(5001),
    500,
    stageUpdateAuditsNoStatus,
    "GET",
    `${PRODUCTS}/products/5001/update-audits`,
    UPDATE_AUDITS,
  ],
];

describe("stage answers of 2026-12-07 replayed through the methods", () => {
  afterEach(() => {
    for (const fake of fakes.splice(0)) fake.assertDone();
  });

  it.each(refusals)("%s", async (_name, call, status, body, method, url, route) => {
    const { client, requests } = answering(route, stageError(body, { status }));
    const error = await call(client).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect((error as TrendyolApiError).status).toBe(status);
    expect((error as TrendyolApiError).body).toEqual(body);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe(method);
    expect(requests[0]?.url.href).toBe(url);
  });

  it("getUpdateAudits sends no status filter unless asked", async () => {
    const { client, requests } = answering(
      UPDATE_AUDITS,
      stageError(stageUpdateAuditsNoStatus, { status: 500 }),
    );
    await client.products.getUpdateAudits(5001).catch(() => undefined);
    expect(requests[0]?.url.searchParams.has("status")).toBe(false);
  });

  it("getUpdateAudits parses the FAIL audit of a not-for-sale product", async () => {
    const { client, requests } = answering(UPDATE_AUDITS, jsonResponse(stageUpdateAuditFail));
    const page = await client.products.getUpdateAudits(5001, { status: "FAIL" });
    expect(requests[0]?.url.href).toContain("status=FAIL");
    expect(page.content[0]?.updates[0]?.rejectReasons[0]).toMatchObject({
      type: "LISTING_NOT_SALEABLE",
      reason: "Product Not Found",
    });
  });

  it("reads a title-only content update failure and a stuck unlock batch from the batch result", async () => {
    const { fake, client } = make();
    fake.route(BATCH_RESULT, [
      jsonResponse(stageContentUpdateFailed),
      jsonResponse(stageUnlockStuck),
    ]);
    const failed = await client.products.getBatchRequestResult("b");
    expect(failed.items[0]?.failureReasons[0]).toContain("Açıklama veya HTML açıklama");
    const stuck = await client.products.getBatchRequestResult("b");
    expect(stuck).toMatchObject({ status: "IN_PROGRESS", items: [] });
  });

  it("waitForBatch times out on a batch that stays IN_PROGRESS", async () => {
    const { client } = answering(BATCH_RESULT, jsonResponse(stageUnlockStuck));
    await expect(
      client.products.waitForBatch("b", { intervalMs: 10, timeoutMs: 50 }),
    ).rejects.toBeInstanceOf(TrendyolTimeoutError);
  });
});
