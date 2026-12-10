// Readers for the Markdown tables of docs/endpoints.md: the endpoint tables (Sent as, Kind, Group) and the
// verification-state table. Plain text in, plain cells out: nothing here knows the endpoint registry, which
// only `.test.ts` files may import (ADR-0010).

import { ENDPOINT_PACING } from "../../src/index.ts";

/** One row of an endpoint table in docs/endpoints.md: a table whose header starts with `Operation`. */
export interface DocRow {
  operation: string;
  sentAs: string;
  kind: string;
  group: string;
  line: number;
}

/** One row of the verification-state table, as written. */
export interface StateRow {
  operation: string;
  library: string;
  state: string;
  reason: string;
  issue: string;
  line: number;
}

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
export function docRows(text: string): DocRow[] {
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

/** Every row of the verification-state table(s). */
export function stateRows(text: string): StateRow[] {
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

/** The operation name of an Operation cell: exactly one backticked name. */
export function operationOf(cell: string): string {
  const name = /^`([^`\s]+)`$/u.exec(cell)?.[1];
  if (name === undefined) throw new Error(`not an operation cell: ${cell}`);
  return name;
}

/** `METHOD /path` of a Sent as cell: exactly one backticked request line, nothing else. */
export function sentAsOf(cell: string): string {
  const sent = /^`([A-Z]+ \/\S+)`$/.exec(cell)?.[1];
  if (sent === undefined) throw new Error(`not a Sent as cell: ${cell}`);
  return sent;
}

/** The pacing a Group cell names: its first backticked token, `unlisted` meaning the per-endpoint window. */
export function pacingOf(cell: string): string {
  const group = /`([^`]+)`/.exec(cell)?.[1];
  if (group === undefined) throw new Error(`no backticked group in: ${cell}`);
  return group === "unlisted" ? ENDPOINT_PACING : group;
}
