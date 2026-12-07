import { describe, expect, it } from "vitest";
import { TrendyolClient, TrendyolRequestError } from "../src/index.ts";
import {
  blob,
  boolean,
  bytes,
  finite,
  id,
  integer,
  list,
  looseId,
  nullish,
  object,
  oneOf,
  optional,
  parseInput,
  pattern,
  refine,
  string,
  stringMap,
  text,
} from "../src/input.ts";
import { createRecordingFetch } from "../src/testing.ts";

function messageOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(TrendyolRequestError);
    return (error as Error).message;
  }
  throw new Error("expected the rule to throw");
}

describe("input rules: error format", () => {
  it("names the path in backticks and says what is expected", () => {
    expect(messageOf(() => parseInput(id, 0, "warehouseId"))).toBe(
      "`warehouseId` must be a positive whole number",
    );
    expect(messageOf(() => parseInput(text(), " ", "name"))).toBe(
      "`name` must be a non-empty string",
    );
    expect(messageOf(() => parseInput(object({}), [], "input"))).toBe("`input` must be an object");
  });

  it("prefixes object fields with a dot and list entries with an index", () => {
    const rule = object({
      lines: list(object({ lineId: id, quantity: id }), { min: 1 }),
    });
    const input = {
      lines: [
        { lineId: 1, quantity: 2 },
        { lineId: 3, quantity: 0 },
      ],
    };
    expect(messageOf(() => parseInput(rule, input, "input"))).toBe(
      "`input.lines[1].quantity` must be a positive whole number",
    );
    expect(messageOf(() => parseInput(rule, { lines: [null] }, "input"))).toBe(
      "`input.lines[0]` must be an object",
    );
  });

  it("nests list paths: groups[1][0]", () => {
    expect(messageOf(() => parseInput(list(list(id)), [[1], ["x"]], "groups"))).toBe(
      "`groups[1][0]` must be a positive whole number",
    );
  });

  it("enforces list min and max with the same wording everywhere", () => {
    expect(messageOf(() => parseInput(list(id, { min: 1 }), [], "ids"))).toBe(
      "`ids` must not be empty",
    );
    expect(messageOf(() => parseInput(list(id, { min: 2 }), [1], "ids"))).toBe(
      "`ids` must hold at least 2 entries",
    );
    expect(messageOf(() => parseInput(list(id, { max: 2 }), [1, 2, 3], "ids"))).toBe(
      "`ids` must hold at most 2 entries",
    );
    expect(messageOf(() => parseInput(list(id), "x", "ids"))).toBe("`ids` must be an array");
    expect(parseInput(list(id, { min: 1, max: 2 }), [1, 2], "ids")).toEqual([1, 2]);
  });

  it("reports the first failing field in declaration order", () => {
    const rule = object({ a: id, b: id });
    expect(messageOf(() => parseInput(rule, { a: 0, b: 0 }, "input"))).toContain("`input.a`");
  });

  it("states the limit for text, integers and numbers", () => {
    expect(messageOf(() => parseInput(text({ max: 3 }), "abcd", "t"))).toBe(
      "`t` must be at most 3 characters",
    );
    expect(messageOf(() => parseInput(string({ min: 2 }), "a", "s"))).toBe(
      "`s` must be at least 2 characters",
    );
    expect(messageOf(() => parseInput(integer({ max: 5 }), 6, "n"))).toBe("`n` must be at most 5");
    expect(messageOf(() => parseInput(finite({ positive: true }), 0, "n"))).toBe(
      "`n` must be a positive number",
    );
    expect(messageOf(() => parseInput(oneOf(["A", "B"]), "C", "kind"))).toBe(
      "`kind` must be one of A, B",
    );
  });
});

describe("input rules: behaviour", () => {
  it("accepts valid values and returns them", () => {
    expect(parseInput(id, 5, "x")).toBe(5);
    expect(parseInput(looseId, "42", "x")).toBe(42);
    expect(parseInput(text(), "a", "x")).toBe("a");
    expect(parseInput(text({ blank: true }), "  ", "x")).toBe("  ");
    expect(parseInput(string(), "", "x")).toBe("");
    expect(parseInput(boolean, false, "x")).toBe(false);
    expect(parseInput(pattern(/^A$/, "A"), "A", "x")).toBe("A");
    expect(parseInput(stringMap, { a: "b" }, "x")).toEqual({ a: "b" });
    expect(parseInput(bytes, new Uint8Array(1), "x")).toBeInstanceOf(Uint8Array);
    expect(parseInput(blob, new Blob(["a"]), "x")).toBeInstanceOf(Blob);
  });

  it("rejects what is not a plain value", () => {
    for (const value of [0, -1, 1.5, Number.NaN, "1", null, undefined, 2 ** 60]) {
      expect(() => parseInput(id, value, "x")).toThrow(TrendyolRequestError);
    }
    expect(() => parseInput(looseId, "12345678901234567", "x")).toThrow(TrendyolRequestError);
    expect(() => parseInput(looseId, "1e3", "x")).toThrow(TrendyolRequestError);
    expect(() => parseInput(finite(), Number.POSITIVE_INFINITY, "x")).toThrow(TrendyolRequestError);
    expect(() => parseInput(bytes, "abc", "x")).toThrow(TrendyolRequestError);
    expect(() => parseInput(stringMap, { a: 1 }, "x")).toThrow(TrendyolRequestError);
  });

  it("optional passes undefined only, nullish also null", () => {
    expect(parseInput(optional(id), undefined, "x")).toBeUndefined();
    expect(() => parseInput(optional(id), null, "x")).toThrow(TrendyolRequestError);
    expect(parseInput(nullish(id), null, "x")).toBeNull();
  });

  it("object drops unknown keys and undefined results, or keeps unknown keys on request", () => {
    const shape = { a: id, b: optional(id) };
    expect(parseInput(object(shape), { a: 1, extra: true }, "o")).toEqual({ a: 1 });
    expect(Object.keys(parseInput(object(shape), { a: 1, b: undefined }, "o"))).toEqual(["a"]);
    expect(parseInput(object(shape, { keep: true }), { a: 1, extra: true }, "o")).toEqual({
      a: 1,
      extra: true,
    });
  });

  it("refine runs after the rule and names the path", () => {
    const rule = refine(object({ a: id, b: id }), ({ a, b }) =>
      b < a ? "has `b` below `a`" : undefined,
    );
    expect(parseInput(rule, { a: 1, b: 2 }, "o")).toEqual({ a: 1, b: 2 });
    expect(messageOf(() => parseInput(rule, { a: 2, b: 1 }, "o"))).toBe("`o` has `b` below `a`");
  });
});

describe("input rules never put input values in messages (ADR-0005)", () => {
  const SECRET = "S3CR3T-Ünï-9876543210";
  const rules: [string, () => unknown][] = [
    ["text", () => parseInput(text({ max: 3 }), SECRET, "x")],
    ["text, wrong type", () => parseInput(text(), { SECRET }, "x")],
    ["string", () => parseInput(string({ max: 3 }), SECRET, "x")],
    ["id", () => parseInput(id, SECRET, "x")],
    ["id, number", () => parseInput(id, -987654321, "x")],
    ["looseId", () => parseInput(looseId, SECRET, "x")],
    ["integer", () => parseInput(integer({ max: 1 }), 987654321, "x")],
    ["finite", () => parseInput(finite({ max: 1 }), 987654.321, "x")],
    ["boolean", () => parseInput(boolean, SECRET, "x")],
    ["oneOf", () => parseInput(oneOf(["A", "B"]), SECRET, "x")],
    ["pattern", () => parseInput(pattern(/^A$/, "A"), SECRET, "x")],
    ["bytes", () => parseInput(bytes, SECRET, "x")],
    ["blob", () => parseInput(blob, SECRET, "x")],
    ["object", () => parseInput(object({}), SECRET, "x")],
    ["list", () => parseInput(list(id), SECRET, "x")],
    ["list entry", () => parseInput(list(text({ max: 2 })), ["ok", SECRET], "x")],
    ["object field", () => parseInput(object({ a: id }), { a: SECRET }, "x")],
    ["stringMap", () => parseInput(stringMap, { [SECRET]: 12345, other: SECRET }, "x")],
    [
      "refine",
      () =>
        parseInput(
          refine(text(), (v) => (v === SECRET ? "is refused" : undefined)),
          SECRET,
          "x",
        ),
    ],
  ];

  it.each(rules)("%s", (_name, run) => {
    const message = messageOf(run);
    expect(message).not.toContain(SECRET);
    expect(message).not.toContain("987654");
    expect(message).not.toContain("S3CR3T");
  });
});

describe("domain modules use the input module for lists and items", () => {
  function make(respond?: Parameters<typeof createRecordingFetch>[0]) {
    const recorder = createRecordingFetch(respond);
    const client = new TrendyolClient({
      sellerId: 12345,
      apiKey: "key",
      apiSecret: "secret",
      fetch: recorder.fetch,
      sleep: async () => {},
      random: () => 0,
    });
    return { client, ...recorder };
  }
  const messageFrom = async (promise: Promise<unknown>) => {
    const error = (await promise.catch((e: unknown) => e)) as Error;
    expect(error).toBeInstanceOf(TrendyolRequestError);
    return error.message;
  };

  it("getBuyboxInformation caps the barcodes at 10", async () => {
    const { client, requests } = make();
    const eleven = Array.from({ length: 11 }, (_, i) => `B${i}`);
    expect(await messageFrom(client.products.getBuyboxInformation(eleven))).toBe(
      "`barcodes` must hold at most 10 entries",
    );
    expect(requests).toHaveLength(0);
  });

  it("names the failing item of a price and stock body", async () => {
    const { client } = make();
    const items = [{ barcode: "A" }, { barcode: "B" }, { barcode: " " }];
    expect(await messageFrom(client.products.updatePriceAndInventory(items))).toBe(
      "`items[2].barcode` must be a non-empty string",
    );
    expect(
      await messageFrom(
        client.products.updatePriceAndInventory([{ barcode: "A", listPrice: 1, salePrice: 2 }]),
      ),
    ).toBe("`items[0]` must have `listPrice` >= `salePrice`");
  });

  it("names the failing line of order, claim and stage bodies", async () => {
    const { client } = make();
    expect(
      await messageFrom(
        client.orders.updatePackageStatus(1, {
          status: "Picking",
          lines: [
            { lineId: 1, quantity: 1 },
            { lineId: 2, quantity: 0 },
          ],
        }),
      ),
    ).toBe("`input.lines[1].quantity` must be a positive whole number");
    expect(
      await messageFrom(
        client.claims.createClaim({
          orderNumber: "1",
          claimItems: [{ barcode: "A", quantity: 1, reasonId: "x" as never }],
        }),
      ),
    ).toBe("`input.claimItems[0].reasonId` must be a whole number");
    expect(await messageFrom(client.orders.splitPackageByLines(1, [[1], [2, 0]]))).toBe(
      "`groups[1][1]` must be a positive whole number",
    );
    expect(
      await messageFrom(
        client.orders.updateLaborCosts(1, [{ orderLineId: 1, laborCostPerItem: -1 }]),
      ),
    ).toBe("`costs[0].laborCostPerItem` must be at least 0");
  });
});
