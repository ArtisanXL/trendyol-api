// What the build of the package hides and shares (ADR-0010, ADR-0012). Runs against a build into a temporary
// directory (`test/setup/build-package.ts`), never against `dist/`.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, inject, it } from "vitest";
import { declarationBodies } from "./fixtures/package-build.ts";

const API_CLASSES = [
  "CatalogApi",
  "ClaimsApi",
  "FinanceApi",
  "InvoicesApi",
  "LocationApi",
  "OrdersApi",
  "ProductsApi",
  "QuestionsApi",
  "SellerApi",
  "WebhooksApi",
];

const build = inject("packageBuild");
const read = (file: string) => readFileSync(join(build.dist, file), "utf8");
const filesEndingIn = (suffix: string) =>
  readdirSync(build.dist).filter((file) => file.endsWith(suffix));

/** The body of `declare class <name> { ... }` in the built declarations. */
function classBody(bodies: string, name: string): string {
  const start = bodies.search(new RegExp(`^(?:export )?declare class ${name}\\b`, "m"));
  expect(start, name).toBeGreaterThanOrEqual(0);
  const end = bodies.indexOf("\n}", start);
  return bodies.slice(start, end);
}

/** Relative modules a built `.js` file imports, as file names. */
function chunkImports(file: string): string[] {
  return [...read(file).matchAll(/^import [^;]*? from "\.\/([^"]+)";/gm)].map(
    (match) => match[1] as string,
  );
}

describe("the built declarations", () => {
  const bodies = declarationBodies(build.dist);

  it("are there to check", () => {
    expect(filesEndingIn(".d.ts")).toEqual(
      expect.arrayContaining(["index.d.ts", "stage.d.ts", "testing.d.ts"]),
    );
  });

  it("give TrendyolClient no now() or wait()", () => {
    const client = classBody(bodies, "TrendyolClient");
    expect(client).toContain("maxLookbackDays");
    expect(client).not.toMatch(/\bnow\(/);
    expect(client).not.toMatch(/\bwait\(/);
  });

  it("hide the *Api constructors", () => {
    for (const name of API_CLASSES) {
      expect(classBody(bodies, name), name).not.toMatch(/\bconstructor\(/);
    }
    expect(classBody(bodies, "StageApi")).toMatch(/\bconstructor\(client: TrendyolClient\)/);
  });
});

describe("the built modules", () => {
  it("do not export the *Api classes as values", async () => {
    const main = (await import(join(build.dist, "index.js"))) as Record<string, unknown>;
    expect(API_CLASSES.filter((name) => name in main)).toEqual([]);
    expect(main.TrendyolClient).toBeTypeOf("function");
  });

  it("give TrendyolClient no symbol-keyed executor (ADR-0010, ADR-0012)", async () => {
    // The executor lives in the client context, so nothing on the prototype can be read or overridden.
    const { TrendyolClient } = (await import(join(build.dist, "index.js"))) as {
      TrendyolClient: { prototype: object };
    };
    expect(Object.getOwnPropertySymbols(TrendyolClient.prototype)).toEqual([]);
  });

  it("share one chunk holding the client context between index.js and stage.js", () => {
    // The context's miss message marks its module; one copy means one `WeakMap` for both entries.
    const holders = filesEndingIn(".js").filter((file) =>
      read(file).includes("was not created by this copy"),
    );
    expect(holders).toHaveLength(1);
    const [chunk] = holders as [string];
    expect(read(chunk)).toContain("new WeakMap");
    expect(chunk).not.toMatch(/^(index|stage|testing)\.js$/);
    expect(chunkImports("index.js")).toContain(chunk);
    expect(chunkImports("stage.js")).toContain(chunk);
  });
});
