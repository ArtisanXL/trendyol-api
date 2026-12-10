import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type AnyEndpoint,
  ENDPOINTS,
  type LibraryApi,
  type LibraryMethod,
  MODULE_ENDPOINTS,
  mergeEndpoints,
  OPERATIONS,
  type OperationEntry,
  operationsOf,
} from "../src/endpoint-registry.ts";
import { ENDPOINT_PACING, PACING_GROUPS } from "../src/index.ts";

/** One row of an endpoint table in docs/endpoints.md: a table whose header starts with `Operation`. */
interface DocRow {
  operation: string;
  sentAs: string;
  kind: string;
  group: string;
  line: number;
}

const DOCS = readFileSync(new URL("../docs/endpoints.md", import.meta.url), "utf8");

/** The cells of a Markdown table line, without the outer pipes, trimmed. */
const cellsOf = (line: string) =>
  line
    .slice(1, line.endsWith("|") ? -1 : undefined)
    .split("|")
    .map((cell) => cell.trim());

/**
 * The rows of every table whose header `accepts`, as a cell reader per row. An accepted table must have the
 * `required` columns, or this throws.
 */
function tableRows(
  text: string,
  accepts: (header: readonly string[]) => boolean,
  required: readonly string[],
): { cell: (name: string) => string; line: number }[] {
  const rows: { cell: (name: string) => string; line: number }[] = [];
  let columns: Map<string, number> | undefined;
  text.split("\n").forEach((line, index) => {
    if (!line.startsWith("|")) {
      columns = undefined;
      return;
    }
    const cells = cellsOf(line);
    if (columns === undefined) {
      if (!accepts(cells)) return;
      columns = new Map(cells.map((name, column) => [name, column]));
      for (const name of required) {
        if (!columns.has(name)) throw new Error(`line ${index + 1}: no "${name}" column`);
      }
      return;
    }
    if (/^-+$/.test(cells[0] ?? "")) return;
    const known = columns;
    rows.push({ cell: (name) => cells[known.get(name) as number] ?? "", line: index + 1 });
  });
  return rows;
}

/** Whether a table header is the verification-state table's: `Operation`, then `Library method`. */
const isStateTable = (header: readonly string[]) =>
  header[0] === "Operation" && header[1] === "Library method";

/**
 * Every row of every endpoint table. A table is an endpoint table when its first header cell is `Operation`
 * and it is not the verification-state table; it must then have `Sent as`, `Kind` and `Group` columns, or
 * this throws.
 */
function docRows(text: string): DocRow[] {
  return tableRows(text, (header) => header[0] === "Operation" && !isStateTable(header), [
    "Sent as",
    "Kind",
    "Group",
  ]).map(({ cell, line }) => ({
    operation: cell("Operation"),
    sentAs: cell("Sent as"),
    kind: cell("Kind"),
    group: cell("Group"),
    line,
  }));
}

/** One row of the verification-state table, as written. */
interface StateRow {
  operation: string;
  library: string;
  state: string;
  reason: string;
  issue: string;
  line: number;
}

/** Every row of the verification-state table(s). */
function stateRows(text: string): StateRow[] {
  return tableRows(text, isStateTable, ["Library method", "State", "Reason", "Issue"]).map(
    ({ cell, line }) => ({
      operation: cell("Operation"),
      library: cell("Library method"),
      state: cell("State"),
      reason: cell("Reason"),
      issue: cell("Issue"),
      line,
    }),
  );
}

/** How a library method is written in the docs and keyed here: `<api>.<method>`, e.g. `orders.getCommonLabel`. */
const nameOf = ({ api, method }: LibraryMethod) => `${api}.${method}`;

/** The cells a registry entry should have in the verification-state table. */
function stateCellsOf({ library, experimental }: OperationEntry) {
  return {
    library: `\`${nameOf(library)}\``,
    state: experimental ? "experimental" : "verified",
    reason: experimental?.reason ?? "",
    issue: experimental?.issue === undefined ? "" : `#${experimental.issue}`,
  };
}

/** The operation name of an Operation cell: exactly one backticked name. */
function operationOf(cell: string): string {
  const name = /^`([^`\s]+)`$/u.exec(cell)?.[1];
  if (name === undefined) throw new Error(`not an operation cell: ${cell}`);
  return name;
}

/** `METHOD /path` of a Sent as cell: exactly one backticked request line, nothing else. */
function sentAsOf(cell: string): string {
  const sent = /^`([A-Z]+ \/\S+)`$/.exec(cell)?.[1];
  if (sent === undefined) throw new Error(`not a Sent as cell: ${cell}`);
  return sent;
}

/** The pacing a Group cell names: its first backticked token, `unlisted` meaning the per-endpoint window. */
function pacingOf(cell: string): string {
  const group = /`([^`]+)`/.exec(cell)?.[1];
  if (group === undefined) throw new Error(`no backticked group in: ${cell}`);
  return group === "unlisted" ? ENDPOINT_PACING : group;
}

const rows = docRows(DOCS);
const keys = Object.keys(ENDPOINTS);

describe("docs table reader", () => {
  it("reads the operation, Sent as, Kind and Group cells of an endpoint table", () => {
    const table = [
      "| Operation | Sent as | Kind | Group | Docs |",
      "| --- | --- | --- | --- | --- |",
      "| `opA` | `GET /a/{id}` | read | `unlisted` (no limit) | [ref](x) |",
      "",
      "| Group | Members |",
      "| `x` | y |",
    ].join("\n");
    expect(docRows(table)).toEqual([
      {
        operation: "`opA`",
        sentAs: "`GET /a/{id}`",
        kind: "read",
        group: "`unlisted` (no limit)",
        line: 3,
      },
    ]);
  });

  it("refuses an endpoint table without a Kind column", () => {
    expect(() => docRows("| Operation | Sent as | Group |\n| `a` | `GET /a` | `x` |")).toThrow(
      /Kind/,
    );
  });

  it("refuses notes inside the Operation and Sent as cells", () => {
    expect(() => operationOf("`getQuestions` (read)")).toThrow();
    expect(() => sentAsOf("`DELETE /p` (JSON body)")).toThrow();
    expect(() => sentAsOf("`PUT .../{packageId}`")).toThrow();
  });

  it("reads the first backticked token of a Group cell, unlisted as the per-endpoint window", () => {
    expect(pacingOf("`product-write` (new regime) or 1000 per minute")).toBe("product-write");
    expect(pacingOf("`unlisted` (limits table shows a dash)")).toBe(ENDPOINT_PACING);
  });
});

describe("docs/endpoints.md against the endpoint registry", () => {
  it("has endpoint tables", () => {
    expect(rows.length).toBeGreaterThan(50);
  });

  it("gives every registry key exactly one docs row", () => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const op = operationOf(row.operation);
      counts.set(op, (counts.get(op) ?? 0) + 1);
    }
    const missing = keys.filter((key) => !counts.has(key));
    const repeated = [...counts].filter(([, count]) => count > 1).map(([op]) => op);
    expect(missing).toEqual([]);
    expect(repeated).toEqual([]);
  });

  it.each(rows.map((row) => [operationOf(row.operation), row] as const))(
    "%s: the docs row matches its declaration",
    (op, row) => {
      const endpoint = ENDPOINTS[op];
      if (endpoint === undefined) throw new Error(`line ${row.line}: ${op} is not a registry key`);
      const path = endpoint.path.startsWith("/") ? endpoint.path : `/${endpoint.path}`;
      expect(sentAsOf(row.sentAs), "Sent as").toBe(`${endpoint.method} ${path}`);
      expect(row.kind.replaceAll("`", ""), "Kind").toBe(endpoint.kind);
      expect(pacingOf(row.group), "Group").toBe(endpoint.pacing);
    },
  );

  it("names only known groups", () => {
    for (const row of rows) {
      const pacing = pacingOf(row.group);
      if (pacing !== ENDPOINT_PACING)
        expect(Object.keys(PACING_GROUPS), row.operation).toContain(pacing);
    }
  });
});

const states = stateRows(DOCS);

describe("verification-state table reader", () => {
  it("reads the state table and leaves it out of the endpoint tables", () => {
    const table = [
      "| Operation | Library method | State | Reason | Issue |",
      "| --- | --- | --- | --- | --- |",
      "| `opA` | `a.b` | experimental | Never accepted. | #38 |",
    ].join("\n");
    expect(docRows(table)).toEqual([]);
    expect(stateRows(table)).toEqual([
      {
        operation: "`opA`",
        library: "`a.b`",
        state: "experimental",
        reason: "Never accepted.",
        issue: "#38",
        line: 3,
      },
    ]);
  });

  it("writes the expected cells of a verified and an experimental entry", () => {
    const endpoint = ENDPOINTS.getClaims as AnyEndpoint;
    const library = { api: "orders", method: "b" } as const;
    expect(stateCellsOf({ endpoint, library })).toEqual({
      library: "`orders.b`",
      state: "verified",
      reason: "",
      issue: "",
    });
    expect(stateCellsOf({ endpoint, library, experimental: { reason: "R.", issue: 7 } })).toEqual({
      library: "`orders.b`",
      state: "experimental",
      reason: "R.",
      issue: "#7",
    });
  });
});

describe("docs/endpoints.md verification-state table against the registry", () => {
  it("gives every registry operation exactly one row", () => {
    const named = states.map((row) => operationOf(row.operation));
    expect(named.filter((op, index) => named.indexOf(op) !== index)).toEqual([]);
    expect(keys.filter((key) => !named.includes(key))).toEqual([]);
  });

  it.each(states.map((row) => [operationOf(row.operation), row] as const))(
    "%s: the state row matches its registry entry",
    (op, row) => {
      const entry = OPERATIONS[op];
      if (entry === undefined) throw new Error(`line ${row.line}: ${op} is not a registry key`);
      const { line: _line, operation: _operation, ...written } = row;
      expect(written).toEqual(stateCellsOf(entry));
    },
  );
});

describe("README", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const paragraphs = readme.split(/\n\s*\n/);

  it("mentions @experimental only in the paragraph that points to the verification-state table", () => {
    const mentioning = paragraphs.filter((paragraph) => paragraph.includes("@experimental"));
    expect(mentioning).toHaveLength(1);
    expect(mentioning[0]).toContain("docs/endpoints.md#verification-state");
  });
});

/**
 * The domain names of the `src/*.ts` files that call `defineEndpoint(`: the basename, with an `-endpoints`
 * suffix dropped (`stage-endpoints.ts` declares the `stage` domain's endpoints).
 */
const declaringModules = readdirSync(new URL("../src/", import.meta.url))
  .filter((name) => name.endsWith(".ts"))
  .filter((name) =>
    /\bdefineEndpoint\(/.test(readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")),
  )
  .map((name) => name.slice(0, -".ts".length).replace(/-endpoints$/, ""));

describe("the endpoint registry", () => {
  it("takes the keyed declarations of every module that declares an endpoint", () => {
    expect(declaringModules).toContain("orders");
    expect(declaringModules).toContain("stage");
    expect(Object.keys(MODULE_ENDPOINTS).sort()).toEqual([...declaringModules].sort());
  });

  it("holds every module declaration under the same key", () => {
    for (const [module, declarations] of Object.entries(MODULE_ENDPOINTS)) {
      for (const [op, endpoint] of Object.entries(declarations)) {
        expect(ENDPOINTS[op], `${module}.${op}`).toBe(endpoint);
      }
    }
  });

  it("uses every pacing group", () => {
    const used = new Set(Object.values(ENDPOINTS).map((endpoint) => endpoint.pacing));
    for (const group of Object.keys(PACING_GROUPS)) expect(used, group).toContain(group);
  });

  it("refuses an operation declared twice", () => {
    const endpoint = ENDPOINTS.getClaims as AnyEndpoint;
    expect(() => mergeEndpoints({ getClaims: endpoint }, { getClaims: endpoint })).toThrow(
      /getClaims/,
    );
  });

  it("is frozen", () => {
    expect(Object.isFrozen(ENDPOINTS)).toBe(true);
  });

  it("lets two operations share one declaration", () => {
    expect(ENDPOINTS.processAlternativeDeliveryDigital).toBe(ENDPOINTS.processAlternativeDelivery);
  });

  it("holds the stage declarations", () => {
    expect(ENDPOINTS.createTestOrder?.path).toBe("test/order/orders/core");
  });
});

describe("the operation entries", () => {
  it("name a library method for every operation", () => {
    for (const [op, entry] of Object.entries(OPERATIONS)) {
      expect(Object.keys(API_CLASSES), op).toContain(entry.library.api);
      expect(entry.library.method, op).toMatch(/^[a-z][A-Za-z]*$/);
      expect(entry.endpoint, op).toBe(ENDPOINTS[op]);
    }
    expect(Object.keys(OPERATIONS).sort()).toEqual([...keys].sort());
    expect(OPERATIONS.createWebhook?.library).toEqual({ api: "webhooks", method: "create" });
    expect(OPERATIONS.updateTestClaimToWaitingInAction?.library).toEqual({
      api: "StageApi",
      method: "moveTestClaimToWaitingInAction",
    });
  });

  it("give every experimental operation a reason", () => {
    for (const [op, { experimental }] of Object.entries(OPERATIONS)) {
      if (experimental) expect(experimental.reason.trim(), op).not.toBe("");
    }
    expect(OPERATIONS.processAlternativeDeliveryDigital?.experimental?.issue).toBe(38);
    expect(OPERATIONS.processAlternativeDelivery?.experimental).toBeUndefined();
  });

  it("refuse a state with no declaration, and a declaration with no state", () => {
    const endpoint = ENDPOINTS.getClaims as AnyEndpoint;
    const library = { api: "claims", method: "getClaims" } as const;
    const state = { library };
    expect(() => operationsOf({ getClaims: endpoint }, {})).toThrow(/getClaims/);
    expect(() =>
      operationsOf({ getClaims: endpoint }, { getClaims: state, extraOp: state }),
    ).toThrow(/extraOp/);
    expect(operationsOf({ getClaims: endpoint }, { getClaims: state })).toEqual({
      getClaims: { endpoint, library },
    });
  });

  it("is frozen", () => {
    expect(Object.isFrozen(OPERATIONS)).toBe(true);
  });
});

/** The JSDoc of one `*Api` class: whether the class block and each public method's block carry `@experimental`. */
interface ClassDoc {
  experimental: boolean;
  methods: Map<string, boolean>;
}

const EXPERIMENTAL_TAG = /^\s*\*\s*@experimental\b/m;

/**
 * Reads the JSDoc of `export class <name>` from a source text with a regex (the `typescript` package is the
 * native port, with no JS compiler API). A method is a line indented by two spaces that starts with an
 * optional `async` and `*`, then a name and `(` or `<`; its block is the JSDoc right above it, if any.
 * `#private` members and the constructor are skipped.
 */
function classDocOf(source: string, name: string): ClassDoc {
  const start = new RegExp(
    `(?:/\\*\\*((?:(?!\\*/)[\\s\\S])*)\\*/\\s*)?^export class ${name}\\b`,
    "m",
  ).exec(source);
  if (start === undefined || start === null) throw new Error(`no class ${name}`);
  const bodyStart = start.index + start[0].length;
  const end = source.indexOf("\n}\n", bodyStart);
  const body = source.slice(bodyStart, end === -1 ? undefined : end);
  const methods = new Map<string, boolean>();
  const method =
    /(?:\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*)?^ {2}(?:async\s+)?(?:\*\s*)?([A-Za-z_$][\w$]*)\s*[(<]/gm;
  for (const [, doc, member] of body.matchAll(method)) {
    if (member === undefined || member === "constructor") continue;
    methods.set(member, doc !== undefined && EXPERIMENTAL_TAG.test(doc));
  }
  return { experimental: start[1] !== undefined && EXPERIMENTAL_TAG.test(start[1]), methods };
}

/** Where each library api lives: its methods are those of this class in this source file. */
const API_CLASSES: Readonly<Record<LibraryApi, readonly [file: string, className: string]>> = {
  products: ["products.ts", "ProductsApi"],
  orders: ["orders.ts", "OrdersApi"],
  invoices: ["invoices.ts", "InvoicesApi"],
  claims: ["claims.ts", "ClaimsApi"],
  questions: ["questions.ts", "QuestionsApi"],
  finance: ["finance.ts", "FinanceApi"],
  seller: ["seller.ts", "SellerApi"],
  location: ["location.ts", "LocationApi"],
  catalog: ["catalog.ts", "CatalogApi"],
  webhooks: ["webhooks.ts", "WebhooksApi"],
  StageApi: ["stage.ts", "StageApi"],
};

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
