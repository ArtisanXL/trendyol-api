import { afterEach, describe, expect, it } from "vitest";
import { TrendyolClient, TrendyolRequestError } from "../src/index.ts";
import { buildPath, numericPathId, pathSegment } from "../src/path.ts";
import { createFakeTrendyol, type FakeTrendyol, jsonResponse } from "../src/testing.ts";

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

/** A client on a fresh fake whose `routes` answer 200 `{}`; the clock starts at 0. */
function make(
  options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {},
  ...routes: string[]
) {
  const fake = createFakeTrendyol({ sellerId: 12345, clock: { start: 0 } });
  fakes.push(fake);
  for (const route of routes) fake.route(route, () => jsonResponse({}));
  const client = new TrendyolClient({ ...fake.clientOptions(), ...options });
  return { fake, client, requests: fake.requests };
}

describe("path safety", () => {
  it("encodes ids structurally", () => {
    expect(pathSegment("a b/c?d#e")).toBe("a%20b%2Fc%3Fd%23e");
    expect(
      buildPath("/p/{sellerId}/x/{code}", { sellerId: 12345, code: "a/b" }, ["sellerId"]),
    ).toBe("/p/12345/x/a%2Fb");
  });

  it("rejects non-numeric ids and dot-segments", () => {
    for (const bad of ["12a", "", "-1", "1 2", "../1"]) {
      expect(() => numericPathId(bad)).toThrow(TrendyolRequestError);
    }
    for (const bad of ["..", ".", ""]) {
      expect(() => pathSegment(bad)).toThrow(TrendyolRequestError);
    }
    expect(() => buildPath("/x/{id}", {}, [])).toThrow(TrendyolRequestError);
  });

  it("refuses a numeric parameter given as an unsafe-integer number, and accepts its string form", () => {
    const template = "/x/{trackingNumber}";
    for (const unsafe of [
      2 ** 53,
      Number("9007199254740993"),
      Number("7330000000000000123"),
      1.5,
      Number.NaN,
    ]) {
      expect(() => buildPath(template, { trackingNumber: unsafe }, ["trackingNumber"])).toThrow(
        new TrendyolRequestError(
          "`trackingNumber` must be a whole number within the safe range; pass larger values as a string",
        ),
      );
    }
    expect(buildPath(template, { trackingNumber: "7330000000000000123" }, ["trackingNumber"])).toBe(
      "/x/7330000000000000123",
    );
    expect(
      buildPath(template, { trackingNumber: Number.MAX_SAFE_INTEGER }, ["trackingNumber"]),
    ).toBe("/x/9007199254740991");
  });

  it("refuses traversal, query and fragment in the final path before sending", async () => {
    const { client, requests } = make();
    for (const path of [
      "/a/../b",
      "/a/%2e%2e/b",
      "/a/./b",
      "/a?x=1",
      "/a#f",
      "/a/..\\b",
      "/a/%zz",
    ]) {
      await expect(client.get(path)).rejects.toBeInstanceOf(TrendyolRequestError);
    }
    expect(requests).toHaveLength(0);
  });

  it("refuses dot-segment ids before any request", async () => {
    const { fake, client } = make();
    await expect(client.claims.getClaimItemAudits("..")).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    await expect(client.products.getBase(".")).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(fake.requests).toEqual([]);
  });
});
