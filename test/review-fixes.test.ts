import { describe, expect, it } from "vitest";
import { TrendyolClient, TrendyolRequestError } from "../src/index.ts";

function client(body: unknown = {}) {
  const calls: string[] = [];
  const instance = new TrendyolClient({
    sellerId: 1111,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    fetch: async (input) => {
      calls.push(String(input));
      return new Response(JSON.stringify(body));
    },
  });
  return { instance, calls };
}

describe("integration review fixes", () => {
  it("rejects an impossible paymentDate with a request error", async () => {
    const { instance, calls } = client();
    await expect(
      instance.finance.getSettlements(
        { transactionType: "Sale", paymentDate: "2026-13-01" },
        { page: 0, size: 500 },
      ),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(calls).toEqual([]);
  });

  it("refuses dot-segment ids before any request", async () => {
    const { instance, calls } = client();
    await expect(instance.claims.getClaimItemAudits("..")).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    await expect(instance.products.getBase(".")).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(calls).toEqual([]);
  });

  it("refuses blank storefront and language options", async () => {
    const { instance, calls } = client();
    await expect(
      instance.catalog.getCargoProviders({ storefrontCode: "  " }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(calls).toEqual([]);
  });

  it("defers iterateCategoryAttributeValues validation to the first read", async () => {
    const { instance } = client();
    const iterator = instance.catalog.iterateCategoryAttributeValues(0, 1);
    await expect(iterator.next()).rejects.toBeInstanceOf(TrendyolRequestError);
  });

  it("keeps the address list when a default address is malformed", async () => {
    const { instance } = client({
      supplierAddresses: [{ id: 7, addressType: "Shipment" }],
      defaultShipmentAddress: {},
      defaultInvoiceAddress: null,
    });
    const result = await instance.seller.getAddresses();
    expect(result.supplierAddresses).toHaveLength(1);
    expect(result.defaultShipmentAddress).toBeUndefined();
  });
});
