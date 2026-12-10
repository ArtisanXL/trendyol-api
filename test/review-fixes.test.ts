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
