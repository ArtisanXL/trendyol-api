import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type AnyEndpoint,
  ENDPOINTS,
  MODULE_ENDPOINTS,
  mergeEndpoints,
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
 * Every row of every endpoint table. A table is an endpoint table when its first header cell is `Operation`;
 * it must then have `Sent as`, `Kind` and `Group` columns, or this throws.
 */
function docRows(text: string): DocRow[] {
  const rows: DocRow[] = [];
  let columns: Map<string, number> | undefined;
  text.split("\n").forEach((line, index) => {
    if (!line.startsWith("|")) {
      columns = undefined;
      return;
    }
    const cells = cellsOf(line);
    if (cells[0] === "Operation") {
      columns = new Map(cells.map((name, column) => [name, column]));
      for (const name of ["Sent as", "Kind", "Group"]) {
        if (!columns.has(name)) throw new Error(`line ${index + 1}: no "${name}" column`);
      }
      return;
    }
    if (columns === undefined || /^-+$/.test(cells[0] ?? "")) return;
    const cell = (name: string) => cells[columns?.get(name) as number] ?? "";
    rows.push({
      operation: cell("Operation"),
      sentAs: cell("Sent as"),
      kind: cell("Kind"),
      group: cell("Group"),
      line: index + 1,
    });
  });
  return rows;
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

/** Basenames of the `src/*.ts` files that call `defineEndpoint(`. */
const declaringModules = readdirSync(new URL("../src/", import.meta.url))
  .filter((name) => name.endsWith(".ts"))
  .filter((name) =>
    /\bdefineEndpoint\(/.test(readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")),
  )
  .map((name) => name.slice(0, -".ts".length));

describe("the endpoint registry", () => {
  it("takes the keyed declarations of every module that declares an endpoint", () => {
    expect(declaringModules).toContain("orders");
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
