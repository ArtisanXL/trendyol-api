// docs/endpoints.md and the README against the endpoint registry (ADR-0008, ADR-0010): the endpoint tables'
// Sent as, Kind and Group columns, and the verification-state table, both directions.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type AnyEndpoint,
  ENDPOINTS,
  OPERATIONS,
  type OperationEntry,
} from "../src/endpoint-registry.ts";
import { ENDPOINT_PACING } from "../src/index.ts";
import { PACING_GROUPS } from "../src/rate-limit.ts";
import { docRows, operationOf, pacingOf, sentAsOf, stateRows } from "./fixtures/endpoints-doc.ts";
import { nameOf } from "./fixtures/jsdoc.ts";

const DOCS = readFileSync(new URL("../docs/endpoints.md", import.meta.url), "utf8");

/** The cells a registry entry should have in the verification-state table. */
function stateCellsOf({ library, experimental }: OperationEntry) {
  return {
    library: `\`${nameOf(library)}\``,
    state: experimental ? "experimental" : "verified",
    reason: experimental?.reason ?? "",
    issue: experimental?.issue === undefined ? "" : `#${experimental.issue}`,
  };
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
