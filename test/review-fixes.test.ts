import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TrendyolClient, TrendyolRequestError } from "../src/index.ts";
import { createFakeTrendyol, type FakeTrendyol, jsonResponse } from "../src/testing.ts";

let fake: FakeTrendyol;
let instance: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol();
  instance = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
});
afterEach(() => fake.assertDone());

describe("integration review fixes", () => {
  it("rejects an impossible paymentDate with a request error", async () => {
    await expect(
      instance.finance.getSettlements(
        { transactionType: "Sale", paymentDate: "2026-13-01" },
        { page: 0, size: 500 },
      ),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(fake.requests).toEqual([]);
  });

  it("refuses dot-segment ids before any request", async () => {
    await expect(instance.claims.getClaimItemAudits("..")).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    await expect(instance.products.getBase(".")).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(fake.requests).toEqual([]);
  });

  it("refuses blank storefront and language options", async () => {
    await expect(
      instance.catalog.getCargoProviders({ storefrontCode: "  " }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(fake.requests).toEqual([]);
  });

  it("defers iterateCategoryAttributeValues validation to the first read", async () => {
    const iterator = instance.catalog.iterateCategoryAttributeValues(0, 1);
    await expect(iterator.next()).rejects.toBeInstanceOf(TrendyolRequestError);
  });

  it("keeps the address list when a default address is malformed", async () => {
    fake.route("GET /sellers/{sellerId}/addresses", () =>
      jsonResponse({
        supplierAddresses: [{ id: 7, addressType: "Shipment" }],
        defaultShipmentAddress: {},
        defaultInvoiceAddress: null,
      }),
    );
    const result = await instance.seller.getAddresses();
    expect(result.supplierAddresses).toHaveLength(1);
    expect(result.defaultShipmentAddress).toBeUndefined();
  });
});
