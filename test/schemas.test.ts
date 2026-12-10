import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import {
  forgivingBoolean,
  forgivingDate,
  forgivingId,
  forgivingIdList,
  forgivingInt,
  forgivingList,
  forgivingNumber,
  forgivingRecord,
  forgivingString,
  forgivingStringList,
  identity,
  markerOf,
  nested,
  pagedOf,
} from "../src/schemas.ts";

// The leniency rule's building blocks (ADR-0003, #63). The per-schema rule is checked for every declared
// response in endpoint-registry.leniency.test.ts; these pin what each reader accepts.

const read = (schema: z.ZodMiniType, value: unknown) =>
  z.object({ v: schema }).parse({ v: value }).v;

describe("forgiving numbers", () => {
  it("reads a JSON number or a plain decimal string as a number", () => {
    expect(read(forgivingNumber, 12.5)).toBe(12.5);
    expect(read(forgivingNumber, "12.5")).toBe(12.5);
    expect(read(forgivingNumber, "-3")).toBe(-3);
    expect(read(forgivingNumber, "0")).toBe(0);
  });

  it.each(["0x10", "1e3", " 12 ", "", "12.", ".5", "+1", "abc", true, {}, [], null])(
    "reads %j as undefined",
    (value) => {
      expect(read(forgivingNumber, value)).toBeUndefined();
      expect(read(forgivingInt, value)).toBeUndefined();
    },
  );

  it("refuses a non-integer in the integer reader", () => {
    expect(read(forgivingInt, 7)).toBe(7);
    expect(read(forgivingInt, "1700000000000")).toBe(1_700_000_000_000);
    expect(read(forgivingInt, 1.5)).toBeUndefined();
    expect(read(forgivingInt, "1.5")).toBeUndefined();
  });
});

describe("forgiving ids", () => {
  it("reads a string or a number as a string", () => {
    expect(read(forgivingId, "A-1")).toBe("A-1");
    expect(read(forgivingId, 10_957_421_456)).toBe("10957421456");
  });

  it.each(["", {}, [], true, null])("reads %j as undefined, never a placeholder", (value) => {
    expect(read(forgivingId, value)).toBeUndefined();
  });

  it("drops bad entries of an id list and keeps the rest in order", () => {
    expect(read(forgivingIdList, [1, "", "b", {}, 3])).toEqual(["1", "b", "3"]);
    expect(read(forgivingIdList, "x")).toEqual([]);
  });
});

describe("other forgiving readers", () => {
  it("keeps a value of the right type and reads anything else as undefined", () => {
    expect(read(forgivingString, "")).toBe("");
    expect(read(forgivingString, 1)).toBeUndefined();
    expect(read(forgivingBoolean, false)).toBe(false);
    expect(read(forgivingBoolean, "true")).toBeUndefined();
    expect(read(forgivingDate, "2026-12-10T10:00:00Z")).toBe("2026-12-10T10:00:00Z");
    expect(read(forgivingDate, 1_700_000_000_000)).toBe(1_700_000_000_000);
    expect(read(forgivingDate, {})).toBeUndefined();
    expect(read(forgivingRecord, { a: 1 })).toEqual({ a: 1 });
    expect(read(forgivingRecord, [1])).toBeUndefined();
  });

  it("drops entries of a string list that are not strings", () => {
    expect(read(forgivingStringList, ["a", 1, null, "b"])).toEqual(["a", "b"]);
    expect(read(forgivingStringList, { a: 1 })).toEqual([]);
  });
});

describe("containers", () => {
  const Item = z.object({ id: identity(z.int()), name: forgivingString });

  it("reads a non-array list as empty and fails on an item with a broken identity", () => {
    expect(read(forgivingList(Item), "x")).toEqual([]);
    expect(read(forgivingList(Item), null)).toEqual([]);
    expect(() => read(forgivingList(Item), [{ id: "1", name: "a" }])).toThrow();
    expect(() => read(forgivingList(Item), ["not an object"])).toThrow();
  });

  it("reads a nested object as undefined when it is not an object or its identity is broken", () => {
    const shape = { id: identity(z.int()), name: forgivingString };
    expect(read(nested(shape), { id: 1, name: 2 })).toEqual({ id: 1, name: undefined });
    expect(read(nested(shape), { id: "x" })).toBeUndefined();
    expect(read(nested(shape), "x")).toBeUndefined();
  });

  it("checks the structural page fields and forgives the counters", () => {
    const Page = pagedOf(Item);
    expect(Page.parse({ content: null, page: "x", totalElements: {} })).toEqual({
      content: [],
      page: undefined,
      totalElements: undefined,
    });
    for (const broken of [
      { content: "x" },
      { totalPages: "2" },
      { size: "x" },
      { nextPageToken: 1 },
    ]) {
      expect(Page.safeParse(broken).success).toBe(false);
    }
  });
});

describe("markers", () => {
  it("marks a copy, so a shared schema keeps no marker", () => {
    const shared = z.string();
    const marked = identity(shared);
    expect(markerOf(marked)).toBe("identity");
    expect(markerOf(shared)).toBeUndefined();
    expect(markerOf(forgivingString)).toBe("forgiving");
  });
});
