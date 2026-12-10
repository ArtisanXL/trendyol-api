import { afterEach, describe, expect, it } from "vitest";
import { DAY_MS } from "../src/dates.ts";
import { TrendyolClient, TrendyolRequestError } from "../src/index.ts";
import {
  acceptLanguage,
  blob,
  boolean,
  bytes,
  dateWindow,
  finite,
  integer,
  list,
  looseId,
  nonEmptyBytes,
  nonEmptyString,
  nullish,
  object,
  oneOf,
  optional,
  parseInput,
  pattern,
  pipe,
  positiveId,
  refine,
  storefrontCode,
  string,
  stringMap,
  text,
  trimmedId,
} from "../src/input.ts";
import { createFakeTrendyol, type FakeTrendyol, jsonResponse } from "../src/testing.ts";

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
    expect(messageOf(() => parseInput(positiveId, 0, "warehouseId"))).toBe(
      "`warehouseId` must be a positive whole number",
    );
    expect(messageOf(() => parseInput(text(), " ", "name"))).toBe(
      "`name` must be a non-empty string",
    );
    expect(messageOf(() => parseInput(object({}), [], "input"))).toBe("`input` must be an object");
  });

  it("prefixes object fields with a dot and list entries with an index", () => {
    const rule = object({
      lines: list(object({ lineId: positiveId, quantity: positiveId }), { min: 1 }),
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
    expect(messageOf(() => parseInput(list(list(positiveId)), [[1], ["x"]], "groups"))).toBe(
      "`groups[1][0]` must be a positive whole number",
    );
  });

  it("enforces list min and max with the same wording everywhere", () => {
    expect(messageOf(() => parseInput(list(positiveId, { min: 1 }), [], "ids"))).toBe(
      "`ids` must not be empty",
    );
    expect(messageOf(() => parseInput(list(positiveId, { min: 2 }), [1], "ids"))).toBe(
      "`ids` must hold at least 2 entries",
    );
    expect(messageOf(() => parseInput(list(positiveId, { max: 2 }), [1, 2, 3], "ids"))).toBe(
      "`ids` must hold at most 2 entries",
    );
    expect(messageOf(() => parseInput(list(positiveId), "x", "ids"))).toBe(
      "`ids` must be an array",
    );
    expect(parseInput(list(positiveId, { min: 1, max: 2 }), [1, 2], "ids")).toEqual([1, 2]);
  });

  it("reports the first failing field in declaration order", () => {
    const rule = object({ a: positiveId, b: positiveId });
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

describe("input rules: strings and ids", () => {
  it("text refuses whitespace-only, nonEmptyString only the empty string", () => {
    expect(() => parseInput(text(), "  ", "x")).toThrow(TrendyolRequestError);
    expect(() => parseInput(nonEmptyString(), "", "x")).toThrow(TrendyolRequestError);
    expect(parseInput(nonEmptyString(), "  ", "x")).toBe("  ");
  });

  it("checks the minimum length before the maximum", () => {
    expect(messageOf(() => parseInput(string({ min: 5, max: 3 }), "abcd", "s"))).toBe(
      "`s` must be at least 5 characters",
    );
  });

  it("trimmedId trims strings, stringifies whole numbers and refuses the rest", () => {
    expect(parseInput(trimmedId, " 42 ", "x")).toBe("42");
    expect(parseInput(trimmedId, 42, "x")).toBe("42");
    for (const value of [
      "",
      "  ",
      "NaN",
      " NaN ",
      Number.NaN,
      1.5,
      2 ** 60,
      null,
      undefined,
      {},
      true,
    ]) {
      expect(messageOf(() => parseInput(trimmedId, value, "x"))).toBe(
        "`x` must be a non-empty string or a whole number",
      );
    }
  });

  it("pipe feeds the first result to the next rule under one path", () => {
    const rule = pipe(trimmedId, pattern(/^[1-9]\d*$/, "a positive integer id"));
    expect(parseInput(rule, " 7 ", "x")).toBe("7");
    expect(messageOf(() => parseInput(rule, "0", "x"))).toBe("`x` must be a positive integer id");
  });
});

describe("input rules: behaviour", () => {
  it("accepts valid values and returns them", () => {
    expect(parseInput(positiveId, 5, "x")).toBe(5);
    expect(parseInput(looseId, "42", "x")).toBe(42);
    expect(parseInput(text(), "a", "x")).toBe("a");
    expect(parseInput(nonEmptyString(), "  ", "x")).toBe("  ");
    expect(parseInput(string(), "", "x")).toBe("");
    expect(parseInput(boolean, false, "x")).toBe(false);
    expect(parseInput(pattern(/^A$/, "A"), "A", "x")).toBe("A");
    expect(parseInput(stringMap, { a: "b" }, "x")).toEqual({ a: "b" });
    expect(parseInput(bytes, new Uint8Array(1), "x")).toBeInstanceOf(Uint8Array);
    expect(parseInput(blob, new Blob(["a"]), "x")).toBeInstanceOf(Blob);
  });

  it("rejects what is not a plain value", () => {
    for (const value of [0, -1, 1.5, Number.NaN, "1", null, undefined, 2 ** 60]) {
      expect(() => parseInput(positiveId, value, "x")).toThrow(TrendyolRequestError);
    }
    expect(() => parseInput(looseId, "12345678901234567", "x")).toThrow(TrendyolRequestError);
    expect(() => parseInput(looseId, "1e3", "x")).toThrow(TrendyolRequestError);
    expect(() => parseInput(finite(), Number.POSITIVE_INFINITY, "x")).toThrow(TrendyolRequestError);
    expect(() => parseInput(bytes, "abc", "x")).toThrow(TrendyolRequestError);
    expect(() => parseInput(stringMap, { a: 1 }, "x")).toThrow(TrendyolRequestError);
  });

  it("nonEmptyBytes refuses an empty Blob or Uint8Array and passes any other bytes", () => {
    const file = new Uint8Array([1]);
    expect(parseInput(nonEmptyBytes, file, "x")).toBe(file);
    expect(parseInput(nonEmptyBytes, new Blob(["a"]), "x")).toBeInstanceOf(Blob);
    for (const empty of [new Uint8Array(), new Blob([])]) {
      expect(() => parseInput(nonEmptyBytes, empty, "x")).toThrow("`x` must not be empty");
    }
    expect(() => parseInput(nonEmptyBytes, "a", "x")).toThrow("`x` must be a Blob or a Uint8Array");
  });

  it("optional passes undefined only, nullish also null", () => {
    expect(parseInput(optional(positiveId), undefined, "x")).toBeUndefined();
    expect(() => parseInput(optional(positiveId), null, "x")).toThrow(TrendyolRequestError);
    expect(parseInput(nullish(positiveId), null, "x")).toBeNull();
  });

  it("object drops unknown keys and undefined results, or keeps unknown keys on request", () => {
    const shape = { a: positiveId, b: optional(positiveId) };
    expect(parseInput(object(shape), { a: 1, extra: true }, "o")).toEqual({ a: 1 });
    expect(Object.keys(parseInput(object(shape), { a: 1, b: undefined }, "o"))).toEqual(["a"]);
    expect(parseInput(object(shape, { keep: true }), { a: 1, extra: true }, "o")).toEqual({
      a: 1,
      extra: true,
    });
  });

  it("refine runs after the rule and names the path", () => {
    const rule = refine(object({ a: positiveId, b: positiveId }), ({ a, b }) =>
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
    ["id", () => parseInput(positiveId, SECRET, "x")],
    ["id, number", () => parseInput(positiveId, -987654321, "x")],
    ["looseId", () => parseInput(looseId, SECRET, "x")],
    ["integer", () => parseInput(integer({ max: 1 }), 987654321, "x")],
    ["finite", () => parseInput(finite({ max: 1 }), 987654.321, "x")],
    ["boolean", () => parseInput(boolean, SECRET, "x")],
    ["oneOf", () => parseInput(oneOf(["A", "B"]), SECRET, "x")],
    ["pattern", () => parseInput(pattern(/^A$/, "A"), SECRET, "x")],
    ["bytes", () => parseInput(bytes, SECRET, "x")],
    ["blob", () => parseInput(blob, SECRET, "x")],
    ["object", () => parseInput(object({}), SECRET, "x")],
    ["list", () => parseInput(list(positiveId), SECRET, "x")],
    ["list entry", () => parseInput(list(text({ max: 2 })), ["ok", SECRET], "x")],
    ["object field", () => parseInput(object({ a: positiveId }), { a: SECRET }, "x")],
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
  let fake: FakeTrendyol;
  afterEach(() => fake.assertDone());

  function make() {
    fake = createFakeTrendyol({ sellerId: 12345 });
    const client = new TrendyolClient(fake.clientOptions());
    return { fake, client, requests: fake.requests };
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
      "`groups[1][1]` must be a positive whole number or a digit string within the safe integer range",
    );
    expect(
      await messageFrom(
        client.orders.updateLaborCosts(1, [{ orderLineId: 1, laborCostPerItem: -1 }]),
      ),
    ).toBe("`costs[0].laborCostPerItem` must be at least 0");
  });

  it("keeps null valid where it passed before, and the old hints", async () => {
    const { fake, client, requests } = make();
    fake.script("GET /order/sellers/{sellerId}/orders/stream", jsonResponse({ content: [] }));
    fake.script("GET /order/sellers/{sellerId}/claims", jsonResponse({ content: [] }));
    const to = fake.clock.now();
    await expect(
      client.orders.getPackagesStream({
        lastModifiedStartDate: to - 1000,
        lastModifiedEndDate: to,
        nextCursor: null as never,
        packageItemStatuses: null as never,
      }),
    ).resolves.toBeDefined();
    expect(requests).toHaveLength(1);
    await expect(
      client.claims.getClaims({ claimItemStatus: null as never }, { page: 0, size: 10 }),
    ).resolves.toBeDefined();

    const description = "x".repeat(501);
    expect(
      await messageFrom(
        client.claims.createClaimIssue("1", {
          claimIssueReasonId: 1,
          claimItemIds: ["a"],
          description,
        }),
      ),
    ).toBe("`input.description` must be at most 500 characters (UTF-16 units)");
    expect(
      await messageFrom(
        client.claims.createClaimIssue("1", {
          claimIssueReasonId: 1,
          claimItemIds: ["a"],
          description: "d",
          files: [new Blob([new Uint8Array(5 * 1024 * 1024 + 1)])],
        }),
      ),
    ).toBe("`input.files[0]` must be at most 5 MB");
  });

  it("refuses the string NaN and padded blanks as claim item and payment order ids", async () => {
    const { client, requests } = make();
    for (const ids of [["NaN"], [" NaN "], ["  "]]) {
      await messageFrom(client.claims.approveClaimLineItems("1", ids));
      await messageFrom(
        client.claims.createClaimIssue("1", {
          claimIssueReasonId: 1,
          claimItemIds: ids,
          description: "d",
        }),
      );
    }
    expect(
      await messageFrom(
        Promise.resolve().then(() =>
          client.finance.getSettlements(
            { transactionType: "Sale", paymentOrderId: "NaN" },
            { page: 0, size: 500 },
          ),
        ),
      ),
    ).toBe("`paymentOrderId` must be a non-empty string or a whole number");
    expect(requests).toHaveLength(0);
  });
});

describe("input rules: date window", () => {
  const now = Date.UTC(2026, 0, 1);
  const lookback = { days: 85, now };

  it("passes both ends through and leaves an optional window out when neither is given", () => {
    const window = { startDate: now - 2 * DAY_MS, endDate: now };
    expect(parseInput(dateWindow(), { ...window, other: 1 }, "query")).toEqual(window);
    expect(parseInput(dateWindow(), {}, "query")).toEqual({});
  });

  it("names the field that breaks a rule", () => {
    const cases: [object, string][] = [
      [{ startDate: now }, "`query.endDate` must be given together with `startDate`"],
      [{ endDate: now }, "`query.startDate` must be given together with `endDate`"],
      [{ startDate: now, endDate: now - 1 }, "`query.endDate` must not be before `startDate`"],
      [{ startDate: 1.5, endDate: now }, "`query.startDate` must be a whole number"],
      [
        { startDate: now - 15 * DAY_MS, endDate: now },
        "`query.endDate` must be at most 14 days after `startDate`",
      ],
      [
        { startDate: now - 85 * DAY_MS - 1, endDate: now - 80 * DAY_MS },
        "`query.startDate` must not be more than 85 days in the past",
      ],
    ];
    for (const [value, message] of cases) {
      expect(
        messageOf(() => parseInput(dateWindow({ maxDays: 14, lookback }), value, "query")),
      ).toBe(message);
    }
  });

  it("accepts a window exactly at the span and look-back limits", () => {
    const window = { startDate: now - 85 * DAY_MS, endDate: now - 71 * DAY_MS };
    expect(parseInput(dateWindow({ maxDays: 14, lookback }), window, "query")).toEqual(window);
  });

  it("has no span or look-back limit unless one is given", () => {
    const window = { startDate: now - 400 * DAY_MS, endDate: now };
    expect(parseInput(dateWindow(), window, "query")).toEqual(window);
  });

  it("requires both ends when required, under custom field names", () => {
    const rule = dateWindow({ required: true, keys: ["from", "to"] });
    expect(messageOf(() => parseInput(rule, {}, "query"))).toBe(
      "`query.from` must be a whole number",
    );
    expect(parseInput(rule, { from: 1, to: 2 }, "query")).toEqual({ from: 1, to: 2 });
  });
});

describe("input rules: storefront and language headers", () => {
  it("accept a plain header value by default and refuse blank or unsafe ones", () => {
    expect(parseInput(storefrontCode(), "AE", "storefrontCode")).toBe("AE");
    expect(parseInput(acceptLanguage, "en", "acceptLanguage")).toBe("en");
    for (const value of ["", "  ", "A\r\nX: 1", "T/R", 5]) {
      expect(() => parseInput(storefrontCode(), value, "storefrontCode")).toThrow(
        TrendyolRequestError,
      );
      expect(() => parseInput(acceptLanguage, value, "acceptLanguage")).toThrow(
        TrendyolRequestError,
      );
    }
  });

  it("applies a per-endpoint limit on top of the header check", () => {
    const twoUpper = storefrontCode({
      pattern: /^[A-Z]{2}$/,
      expectation: "two uppercase letters",
    });
    expect(parseInput(twoUpper, "TR", "storefrontCode")).toBe("TR");
    expect(messageOf(() => parseInput(twoUpper, "tr", "storefrontCode"))).toBe(
      "`storefrontCode` must be two uppercase letters",
    );
  });
});
