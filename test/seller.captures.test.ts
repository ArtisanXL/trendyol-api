import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TrendyolClient } from "../src/index.ts";
import { sellerAddressCaptures } from "../src/testing/captures/seller-addresses.ts";
import { webhookCaptures } from "../src/testing/captures/seller-webhooks.ts";
import { createFakeTrendyol, type FakeTrendyol } from "../src/testing.ts";

// Sanitized captures of real responses (scripts/capture-fixtures.mjs), served by the fake Trendyol: the
// schemas must accept what Trendyol really sends, and the reference lists must keep their real names.

let fake: FakeTrendyol;
let client: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol();
  client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
});

afterEach(() => {
  fake.assertDone();
});

/** The first page of a capture: these reference reads are captured once, unpaged. */
const only = <Page>(capture: { pages: Page[] } | undefined): NonNullable<Page> | never[] =>
  capture?.pages[0] ?? [];

describe("captured seller addresses", () => {
  const [capture] = sellerAddressCaptures;
  const raw = capture?.pages[0];

  it("parses every address and keeps only ids and flags", async () => {
    const result = await client.seller.getAddresses();

    expect(result.supplierAddresses).toHaveLength(
      (raw?.supplierAddresses as unknown[] | undefined)?.length ?? -1,
    );
    expect(result.supplierAddresses.length).toBeGreaterThan(0);
    expect(result.defaultShipmentAddress?.isShipmentAddress).toBe(true);
    expect(result.defaultInvoiceAddress?.isInvoiceAddress).toBe(true);
    expect(result.defaultReturningAddress?.present).toBe(true);
    for (const address of result.supplierAddresses) {
      expect(Object.keys(address).sort()).toEqual(
        [
          "addressType",
          "id",
          "isDefault",
          "isInvoiceAddress",
          "isReturningAddress",
          "isShipmentAddress",
        ].sort(),
      );
    }
  });
});

describe("captured webhooks", () => {
  it("parses the capture, which was empty for the capturing account", async () => {
    const body = only(webhookCaptures[0]);

    expect(await client.seller.getWebhooks()).toHaveLength(body.length);
  });
});
