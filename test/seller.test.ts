import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TrendyolClient, TrendyolRequestError } from "../src/index.ts";
import { createFakeTrendyol, type FakeTrendyol, jsonResponse, status } from "../src/testing.ts";

const ADDRESSES = "GET /sellers/{sellerId}/addresses";
const WEBHOOKS = "GET /webhook/sellers/{sellerId}/webhooks";

let fake: FakeTrendyol;
let client: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol({ sellerId: 123456 });
  client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
});

afterEach(() => fake.assertDone());

const address = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  addressType: "Shipment",
  country: "Country-0",
  city: "Kocaeli",
  cityCode: 41,
  district: "Gebze",
  districtId: 7,
  postCode: "41400",
  address: "Some Street 1",
  fullAddress: "Some Street 1, Gebze",
  shortAddress: "Some Street",
  stateCountyProvince: "Kocaeli",
  buildingNumber: "12",
  contactName: "Jane Roe",
  phone: "5550000000",
  email: "jane@example.com",
  taxNumber: "1234567890",
  taxOffice: "Gebze",
  isReturningAddress: false,
  isShipmentAddress: true,
  isInvoiceAddress: false,
  isDefault: true,
  ...extra,
});

describe("seller addresses", () => {
  it("reads the addresses with a GET and no storefront header by default", async () => {
    fake.script(ADDRESSES, jsonResponse({ supplierAddresses: [address(1)] }));

    await client.seller.getAddresses();

    const [request] = fake.requests;
    expect(request?.method).toBe("GET");
    expect(request?.url.pathname).toBe("/integration/sellers/123456/addresses");
    expect(request?.url.search).toBe("");
    expect(request?.headers).not.toHaveProperty("storefrontcode");
  });

  it("sends the storefront code as the storeFrontCode header", async () => {
    fake.script(ADDRESSES, jsonResponse({ supplierAddresses: [] }));

    await client.seller.getAddresses({ storefrontCode: "AZ" });

    expect(fake.requests[0]?.headers.storefrontcode).toBe("AZ");
  });

  it("rejects a malformed storefront code before any request", async () => {
    for (const storefrontCode of ["", "tr", "TURKEY", "T R", "T/R"]) {
      await expect(client.seller.getAddresses({ storefrontCode })).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(fake.requests).toHaveLength(0);
  });

  it("keeps only ids and type flags and drops every address, contact and tax field", async () => {
    fake.script(
      ADDRESSES,
      jsonResponse({
        supplierAddresses: [address(1), address(2, { addressType: "Invoice", isDefault: false })],
        defaultShipmentAddress: address(1),
        defaultInvoiceAddress: address(2, { addressType: "Invoice" }),
        defaultReturningAddress: { present: true },
      }),
    );

    const result = await client.seller.getAddresses();

    const expected = {
      id: 1,
      addressType: "Shipment",
      isReturningAddress: false,
      isShipmentAddress: true,
      isInvoiceAddress: false,
      isDefault: true,
    };
    expect(result.supplierAddresses).toHaveLength(2);
    expect(result.supplierAddresses[0]).toEqual(expected);
    expect(result.defaultShipmentAddress).toEqual(expected);
    expect(result.defaultInvoiceAddress?.addressType).toBe("Invoice");
    expect(result.defaultReturningAddress).toEqual({ present: true });
    expect(JSON.stringify(result)).not.toMatch(
      /Kocaeli|Gebze|Jane|5550000000|example\.com|1234567890/,
    );
  });

  it("treats null and missing parts as empty", async () => {
    fake.script(
      ADDRESSES,
      jsonResponse({ supplierAddresses: null, defaultShipmentAddress: null }),
      jsonResponse({}),
    );

    const first = await client.seller.getAddresses();
    const second = await client.seller.getAddresses();

    expect(first).toEqual({ supplierAddresses: [] });
    expect(second).toEqual({ supplierAddresses: [] });
  });

  it("reads an empty body, a null body and an empty object as an empty result", async () => {
    for (const response of [status(200), jsonResponse(null), jsonResponse({})]) {
      fake.script(ADDRESSES, response);
      await expect(client.seller.getAddresses()).resolves.toEqual({ supplierAddresses: [] });
    }
  });

  it("keeps the address list when a default address is malformed", async () => {
    fake.route("GET /sellers/{sellerId}/addresses", () =>
      jsonResponse({
        supplierAddresses: [{ id: 7, addressType: "Shipment" }],
        defaultShipmentAddress: {},
        defaultInvoiceAddress: null,
      }),
    );
    const result = await client.seller.getAddresses();
    expect(result.supplierAddresses).toHaveLength(1);
    expect(result.defaultShipmentAddress).toBeUndefined();
  });
});

const webhook = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  createdDate: 1733317686667,
  lastModifiedDate: 1734010262454,
  url: "https://hooks.example.com/callback?token=SECRET-IN-URL",
  username: "hook-user",
  password: "hook-password",
  apiKey: "hook-api-key",
  token: "hook-token",
  secret: "hook-secret",
  authorization: "Basic aG9vazpwYXNz",
  authenticationType: "BASIC_AUTHENTICATION",
  status: "ACTIVE",
  subscribedStatuses: ["CREATED", "SHIPPED"],
  ...extra,
});

describe("seller webhooks", () => {
  it("reads the webhooks from the webhook base path", async () => {
    fake.script(WEBHOOKS, jsonResponse([]));

    await client.seller.getWebhooks();

    expect(fake.requests[0]?.method).toBe("GET");
    expect(fake.requests[0]?.url.pathname).toBe("/integration/webhook/sellers/123456/webhooks");
    expect(fake.requests[0]?.url.search).toBe("");
  });

  it("returns only id, dates, status, authentication type and subscribed statuses", async () => {
    fake.script(
      WEBHOOKS,
      jsonResponse([
        webhook("a"),
        webhook("b", { lastModifiedDate: null, subscribedStatuses: null, status: "PASSIVE" }),
      ]),
    );

    const webhooks = await client.seller.getWebhooks();

    expect(webhooks).toEqual([
      {
        id: "a",
        createdDate: 1733317686667,
        lastModifiedDate: 1734010262454,
        authenticationType: "BASIC_AUTHENTICATION",
        status: "ACTIVE",
        subscribedStatuses: ["CREATED", "SHIPPED"],
      },
      {
        id: "b",
        createdDate: 1733317686667,
        lastModifiedDate: undefined,
        authenticationType: "BASIC_AUTHENTICATION",
        status: "PASSIVE",
        subscribedStatuses: [],
      },
    ]);
    expect(JSON.stringify(webhooks)).not.toMatch(/hook-|SECRET|example\.com|aG9vazpwYXNz|callback/);
  });

  it("returns an empty list for an empty or null body", async () => {
    fake.script(WEBHOOKS, jsonResponse([]), jsonResponse(null), status(200));

    expect(await client.seller.getWebhooks()).toEqual([]);
    expect(await client.seller.getWebhooks()).toEqual([]);
    expect(await client.seller.getWebhooks()).toEqual([]);
  });
});
