// The JSDoc `@experimental` tags of the `*Api` classes against the endpoint registry (ADR-0008): a library
// method carries the tag if, and only if, an operation it sends is experimental.

import { readFileSync } from "node:fs";
import { describe, expect, expectTypeOf, it } from "vitest";
import { type LibraryApi, OPERATIONS } from "../src/endpoint-registry.ts";
import { API_CLASSES, classDocOf, nameOf } from "./fixtures/jsdoc.ts";

/**
 * Methods with no operation of their own, and the library method whose state they follow: the page
 * iterators follow their page read, `waitForBatch` polls `getBatchRequestResult`, and the deprecated
 * `seller.getWebhooks` calls `webhooks.list`.
 */
const FOLLOWS: Readonly<Record<string, string>> = {
  "products.iterateApproved": "products.getApproved",
  "products.iterateUnapproved": "products.getUnapproved",
  "products.iterateApprovedInventoryAndPrice": "products.getApprovedInventoryAndPrice",
  "products.waitForBatch": "products.getBatchRequestResult",
  "orders.iteratePackagesStream": "orders.getPackagesStream",
  "claims.iterateClaims": "claims.getClaims",
  "claims.iterateCompensationTickets": "claims.getCompensationTickets",
  "questions.iterateQuestions": "questions.getQuestions",
  "finance.iterateSettlements": "finance.getSettlements",
  "finance.iterateOtherFinancials": "finance.getOtherFinancials",
  "finance.iteratePaymentOrders": "finance.getPaymentOrders",
  "finance.iterateCargoInvoiceItems": "finance.getCargoInvoiceItems",
  "catalog.iterateBrands": "catalog.getBrands",
  "catalog.iterateCategoryAttributeValues": "catalog.getCategoryAttributeValues",
  "seller.getWebhooks": "webhooks.list",
};

/** Whether a library method should carry `@experimental`: any operation mapped to it is experimental. */
const experimentalLibrary = (name: string) =>
  Object.values(OPERATIONS).some((entry) => nameOf(entry.library) === name && entry.experimental);

const classDocs = new Map(
  (Object.entries(API_CLASSES) as [LibraryApi, readonly [string, string]][]).map(
    ([api, [file, className]]) => [
      api,
      classDocOf(readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8"), className),
    ],
  ),
);

/** Every public method of every `*Api` class, named as {@link nameOf} does, with whether its JSDoc is tagged. */
const libraryMethods = [...classDocs].flatMap(([api, doc]) =>
  [...doc.methods].map(([method, tagged]) => [nameOf({ api, method }), tagged] as const),
);

describe("JSDoc reader", () => {
  const source = [
    "/**",
    " * The class.",
    " * @experimental Not yet.",
    " */",
    "export class DemoApi {",
    "  readonly #client: unknown;",
    "  constructor(client: unknown) {",
    "    this.#client = client;",
    "  }",
    "  /**",
    "   * Plain.",
    "   */",
    "  plain(request: number): Promise<void> {",
    "    return run(request);",
    "  }",
    "  /**",
    "   * Async, tagged.",
    "   * @experimental Stage refused it.",
    "   */",
    "  async tagged(",
    "    input: number,",
    "  ): Promise<void> {}",
    "  /** Generator, tagged. @experimental is prose here, not a tag. */",
    "  async *iterate(options?: unknown): AsyncGenerator<number> {}",
    "  /**",
    "   * Generic, tagged.",
    "   * @experimental",
    "   */",
    "  generic<T = unknown>(path: string): Promise<T> {}",
    "  undocumented(): void {}",
    "  async #hidden(): Promise<void> {}",
    "}",
    "",
  ].join("\n");

  it("reads the class-level tag and each method's tag", () => {
    const doc = classDocOf(source, "DemoApi");
    expect(doc.experimental).toBe(true);
    expect(Object.fromEntries(doc.methods)).toEqual({
      plain: false,
      tagged: true,
      iterate: false,
      generic: true,
      undocumented: false,
    });
  });

  it("reads an untagged class", () => {
    expect(classDocOf("/** Plain. */\nexport class PlainApi {\n}\n", "PlainApi").experimental).toBe(
      false,
    );
  });
});

describe("JSDoc @experimental tags against the registry", () => {
  it("knows the class of every library api, and of nothing else", () => {
    expectTypeOf<keyof typeof API_CLASSES>().toEqualTypeOf<LibraryApi>();
  });

  it("finds the methods of every Api class", () => {
    expect(libraryMethods.length).toBeGreaterThan(60);
    expect(new Map(libraryMethods).has("products.waitForBatch")).toBe(true);
  });

  it("maps every public method to an operation, directly or through the follows list", () => {
    const mapped = new Set(Object.values(OPERATIONS).map((entry) => nameOf(entry.library)));
    const unmapped = libraryMethods
      .map(([method]) => method)
      .filter((method) => !mapped.has(method) && !Object.hasOwn(FOLLOWS, method));
    expect(unmapped).toEqual([]);
  });

  it("names only existing methods, in the registry and in the follows list", () => {
    const methods = new Set<string>(libraryMethods.map(([method]) => method));
    const libraries = Object.values(OPERATIONS).map((entry) => nameOf(entry.library));
    const named = [...libraries, ...Object.keys(FOLLOWS), ...Object.values(FOLLOWS)];
    expect(named.filter((method) => !methods.has(method))).toEqual([]);
    for (const target of Object.values(FOLLOWS)) expect(libraries, target).toContain(target);
  });

  it.each(libraryMethods)(
    "%s carries @experimental only if an operation of it is experimental",
    (method, tagged) => {
      expect(tagged).toBe(experimentalLibrary(FOLLOWS[method] ?? method));
    },
  );

  it("tags StageApi only if a stage operation is experimental", () => {
    const stageExperimental = Object.values(OPERATIONS).some(
      (entry) => entry.library.api === "StageApi" && entry.experimental,
    );
    expect(classDocs.get("StageApi")?.experimental).toBe(stageExperimental);
  });

  it("tags no other Api class", () => {
    for (const [api, doc] of classDocs) {
      if (api !== "StageApi") expect(doc.experimental, api).toBe(false);
    }
  });
});
