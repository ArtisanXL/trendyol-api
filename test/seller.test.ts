import { describe, expect, it } from "vitest";
import {
  TrendyolClient,
  TrendyolMalformedResponseError,
  TrendyolRequestError,
} from "../src/index.ts";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function setup(steps: Response[]) {
  const queue = [...steps];
  const requests: { url: URL; headers: Headers; method: string }[] = [];
  const client = new TrendyolClient({
    sellerId: 123456,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    fetch: async (input, init) => {
      requests.push({
        url: new URL(String(input)),
        headers: new Headers(init?.headers),
        method: init?.method ?? "GET",
      });
      const step = queue.shift();
      if (!step) throw new Error("fake fetch ran out of scripted responses");
      return step;
    },
  });
  return { client, requests };
}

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
    const { client, requests } = setup([json({ supplierAddresses: [address(1)] })]);

    await client.seller.getAddresses();

    const [request] = requests;
    expect(request?.method).toBe("GET");
    expect(request?.url.pathname).toBe("/integration/sellers/123456/addresses");
    expect(request?.url.search).toBe("");
    expect(request?.headers.has("storeFrontCode")).toBe(false);
  });

  it("sends the storefront code as the storeFrontCode header", async () => {
    const { client, requests } = setup([json({ supplierAddresses: [] })]);

    await client.seller.getAddresses({ storefrontCode: "AZ" });

    expect(requests[0]?.headers.get("storeFrontCode")).toBe("AZ");
  });

  it("rejects a malformed storefront code before any request", async () => {
    const { client, requests } = setup([]);

    for (const storefrontCode of ["", "tr", "TURKEY", "T R", "T/R"]) {
      await expect(client.seller.getAddresses({ storefrontCode })).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(0);
  });

  it("keeps only ids and type flags and drops every address, contact and tax field", async () => {
    const { client } = setup([
      json({
        supplierAddresses: [address(1), address(2, { addressType: "Invoice", isDefault: false })],
        defaultShipmentAddress: address(1),
        defaultInvoiceAddress: address(2, { addressType: "Invoice" }),
        defaultReturningAddress: { present: true },
      }),
    ]);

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
    const { client } = setup([
      json({ supplierAddresses: null, defaultShipmentAddress: null }),
      json({}),
    ]);

    const first = await client.seller.getAddresses();
    const second = await client.seller.getAddresses();

    expect(first).toEqual({ supplierAddresses: [] });
    expect(second).toEqual({ supplierAddresses: [] });
  });

  it("reads an empty body, a null body and an empty object as an empty result", async () => {
    for (const response of [new Response(""), json(null), json({})]) {
      const { client } = setup([response]);
      await expect(client.seller.getAddresses()).resolves.toEqual({ supplierAddresses: [] });
    }
  });

  it("fails on an address without an id", async () => {
    const { client } = setup([json({ supplierAddresses: [{ addressType: "Shipment" }] })]);

    await expect(client.seller.getAddresses()).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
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
    const { client, requests } = setup([json([])]);

    await client.seller.getWebhooks();

    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url.pathname).toBe("/integration/webhook/sellers/123456/webhooks");
    expect(requests[0]?.url.search).toBe("");
  });

  it("returns only id, dates, status, authentication type and subscribed statuses", async () => {
    const { client } = setup([
      json([
        webhook("a"),
        webhook("b", { lastModifiedDate: null, subscribedStatuses: null, status: "PASSIVE" }),
      ]),
    ]);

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
    const { client } = setup([json([]), json(null), new Response("")]);

    expect(await client.seller.getWebhooks()).toEqual([]);
    expect(await client.seller.getWebhooks()).toEqual([]);
    expect(await client.seller.getWebhooks()).toEqual([]);
  });

  it("fails on a body that is not a list", async () => {
    const { client } = setup([json({ content: [] })]);

    await expect(client.seller.getWebhooks()).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });
});
