import { afterEach, describe, expect, it } from "vitest";
import { type TrendyolApiError, TrendyolClient } from "../src/index.ts";
import { createFakeTrendyol, type FakeTrendyol, jsonResponse, status } from "../src/testing.ts";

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

describe("error redaction", () => {
  it("masks query values in the url and message, and never attaches the request body", async () => {
    const { fake, client } = make();
    fake.route("POST /orders", [status(400, { error: "bad" })]);
    const error = (await client
      .post("/orders", { query: { barcode: "SECRET-1", page: 2 }, body: { tckn: "11111111111" } })
      .catch((e: unknown) => e)) as TrendyolApiError;
    expect(error.url).toBe("https://apigw.trendyol.com/integration/orders?barcode=***&page=***");
    expect(error.message).not.toContain("SECRET-1");
    const dump = JSON.stringify({ ...error, message: error.message, stack: error.stack });
    expect(dump).not.toContain("11111111111");
    expect(dump).not.toContain(Buffer.from("key:secret").toString("base64"));
  });
});
