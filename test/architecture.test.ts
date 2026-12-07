import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SRC = new URL("../src/", import.meta.url);
const files = readdirSync(SRC).filter((name) => name.endsWith(".ts"));

/**
 * Files allowed to call `safeParse` (ADR-0003): the schema modules, the endpoint executor's home and
 * `order-split-schemas.ts`, whose never-throw `parseSplitResult` is the documented `raw(...)` escape hatch.
 * `client.ts` runs the executor's single parse. Every other module parses through an endpoint declaration.
 */
const SAFE_PARSE_ALLOWED = (name: string): boolean =>
  name.endsWith("-schemas.ts") || ["endpoint.ts", "schemas.ts", "client.ts"].includes(name);

describe("architecture", () => {
  it("calls safeParse only in the documented schema and executor files", () => {
    const offenders = files.filter(
      (name) =>
        !SAFE_PARSE_ALLOWED(name) && readFileSync(new URL(name, SRC), "utf8").includes("safeParse"),
    );
    expect(offenders).toEqual([]);
  });

  it("keeps pacingKey and minIntervalMs out of the public RequestOptions", () => {
    const client = readFileSync(new URL("client.ts", SRC), "utf8");
    const block = client.slice(client.indexOf("export interface RequestOptions"));
    const body = block.slice(0, block.indexOf("\n}\n"));
    expect(body).not.toMatch(/pacingKey|minIntervalMs/);
  });
});
