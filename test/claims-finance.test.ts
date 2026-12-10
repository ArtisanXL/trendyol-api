import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS, TrendyolClient, TrendyolRequestError } from "../src/index.ts";
import { createFakeTrendyol, type FakeTrendyol, jsonResponse } from "../src/testing.ts";

const now = Date.UTC(2026, 5, 1);
const CLAIMS = "GET /order/sellers/{sellerId}/claims";
const SETTLEMENTS = "GET /finance/che/sellers/{sellerId}/settlements";
const OTHER_FINANCIALS = "GET /finance/che/sellers/{sellerId}/otherfinancials";
const CARGO_INVOICE_ITEMS = "GET /finance/che/sellers/{sellerId}/cargo-invoice/{invoiceId}/items";

let fake: FakeTrendyol;
let client: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol({ sellerId: 123456, clock: { start: now } });
  client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
});

afterEach(() => fake.assertDone());

const params = (url: URL) => Object.fromEntries(url.searchParams);

describe("claims", () => {
  const window = { startDate: now - 10 * DAY_MS, endDate: now };

  it("sends the window, status, page and size", async () => {
    fake.script(CLAIMS, jsonResponse({ content: null, totalPages: 0 }));

    const page = await client.claims.getClaims(
      { ...window, claimItemStatus: "WaitingInAction" },
      { page: 2, size: 100 },
    );

    expect(page.content).toEqual([]);
    expect(fake.requests[0]?.url.pathname).toBe("/integration/order/sellers/123456/claims");
    expect(params(fake.requests[0]?.url as URL)).toEqual({
      startDate: String(window.startDate),
      endDate: String(window.endDate),
      claimItemStatus: "WaitingInAction",
      page: "2",
      size: "100",
    });
  });

  it("keeps the cargo tracking link and sender number, and drops what the docs do not list", async () => {
    fake.script(
      CLAIMS,
      jsonResponse({
        content: [
          {
            claimId: "c1",
            cargoTrackingNumber: 7260,
            cargoTrackingLink: "https://tracking.example/?id=1",
            cargoSenderNumber: "8106459254413",
            deci: 3,
          },
          { claimId: "c2" },
        ],
      }),
    );

    const page = await client.claims.getClaims(
      { claimItemStatus: "Created" },
      { page: 0, size: 50 },
    );

    expect(page.content[0]).toMatchObject({
      cargoTrackingNumber: "7260",
      cargoTrackingLink: "https://tracking.example/?id=1",
      cargoSenderNumber: "8106459254413",
    });
    expect(page.content[0]).not.toHaveProperty("deci");
    expect(page.content[1]?.cargoTrackingLink).toBeUndefined();
    expect(page.content[1]?.cargoSenderNumber).toBeUndefined();
  });

  it("allows a status scan without dates", async () => {
    fake.script(CLAIMS, jsonResponse({ content: [] }));

    await client.claims.getClaims({ claimItemStatus: "Created" }, { page: 0, size: 200 });

    expect(params(fake.requests[0]?.url as URL)).toEqual({
      claimItemStatus: "Created",
      page: "0",
      size: "200",
    });
  });

  it("drops customer names and keeps claim lines", async () => {
    fake.script(
      CLAIMS,
      jsonResponse({
        content: [
          {
            claimId: 77,
            orderNumber: "1",
            customerFirstName: "Jane",
            customerLastName: "Roe",
            items: [
              {
                orderLine: { id: 5, barcode: "b", price: 10 },
                claimItems: [
                  {
                    id: "c1",
                    orderLineItemId: 9,
                    customerNote: "call me on 555",
                    claimItemStatus: { name: "SomethingUndocumented" },
                  },
                ],
              },
            ],
          },
        ],
        size: 1,
        totalPages: 1,
      }),
    );

    const page = await client.claims.getClaims(
      { claimItemStatus: "Created" },
      { page: 0, size: 50 },
    );

    const claim = page.content[0];
    expect(claim?.claimId).toBe("77");
    expect(claim?.items[0]?.claimItems[0]).toMatchObject({
      id: "c1",
      orderLineItemId: "9",
      claimItemStatus: { name: "SomethingUndocumented" },
    });
    expect(JSON.stringify(page)).not.toMatch(/Jane|Roe|555/);
  });

  it("iterates until totalPages even though size reports the item count", async () => {
    fake.script(
      CLAIMS,
      jsonResponse({ content: [{ claimId: 1 }], size: 1, totalPages: 2 }),
      jsonResponse({ content: [{ claimId: 2 }], size: 1, totalPages: 2 }),
    );

    const seen: string[] = [];
    for await (const { page } of client.claims.iterateClaims({ claimItemStatus: "Created" })) {
      seen.push(...page.content.map((c) => c.claimId));
    }

    expect(seen).toEqual(["1", "2"]);
    expect(fake.requests.map((r) => r.url.searchParams.get("size"))).toEqual(["200", "200"]);
  });

  it.each([
    ["one date only", { startDate: window.startDate }],
    ["a window older than 85 days", { startDate: now - 90 * DAY_MS, endDate: now - 80 * DAY_MS }],
    ["an empty status", { claimItemStatus: "" }],
  ])("rejects %s", async (_, query) => {
    await expect(client.claims.getClaims(query, { page: 0, size: 50 })).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(fake.requests).toHaveLength(0);
  });

  it("rejects a page size above 200", async () => {
    await expect(
      client.claims.getClaims({ claimItemStatus: "Created" }, { page: 0, size: 201 }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
  });
});

describe("finance", () => {
  const window = { startDate: now - 15 * DAY_MS, endDate: now };
  const row = {
    id: "9001",
    transactionType: "Kargo Fatura",
    debt: 12.5,
    credit: 0,
    orderNumber: null,
    sellerId: 123456,
    storeName: "My Store",
    storeAddress: "Somewhere",
  };

  it("reads settlements and otherfinancials from the finance paths", async () => {
    fake.script(SETTLEMENTS, jsonResponse({ content: [row], totalPages: 1 }));
    fake.script(OTHER_FINANCIALS, jsonResponse({ content: [row], totalPages: 1 }));

    const settlements = await client.finance.getSettlements(
      { ...window, transactionType: "Sale" },
      { page: 0, size: 500 },
    );
    await client.finance.getOtherFinancials(
      { ...window, transactionType: "DeductionInvoices" },
      { page: 1, size: 1000 },
    );

    expect(fake.requests.map((r) => r.url.pathname)).toEqual([
      "/integration/finance/che/sellers/123456/settlements",
      "/integration/finance/che/sellers/123456/otherfinancials",
    ]);
    expect(params(fake.requests[0]?.url as URL)).toMatchObject({
      transactionType: "Sale",
      startDate: String(window.startDate),
      endDate: String(window.endDate),
      page: "0",
      size: "500",
    });
    expect(settlements.content[0]).toMatchObject({ id: "9001", debt: 12.5 });
    expect(JSON.stringify(settlements)).not.toMatch(/My Store|Somewhere|123456/);
  });

  it("treats null content as an empty page", async () => {
    fake.script(SETTLEMENTS, jsonResponse({ content: null, totalPages: 0 }));
    fake.script(CARGO_INVOICE_ITEMS, jsonResponse({ content: null }));

    const settlements = await client.finance.getSettlements(
      { ...window, transactionType: "Sale" },
      { page: 0, size: 500 },
    );
    const items = await client.finance.getCargoInvoiceItems("1", { page: 0, size: 500 });

    expect(settlements.content).toEqual([]);
    expect(items.content).toEqual([]);
  });

  it("iterates with 500 per page by default", async () => {
    fake.script(
      SETTLEMENTS,
      jsonResponse({ content: [row], totalPages: 2 }),
      jsonResponse({ content: [row], totalPages: 2 }),
    );

    let rows = 0;
    for await (const { page } of client.finance.iterateSettlements({
      ...window,
      transactionType: "Return",
    })) {
      rows += page.content.length;
    }

    expect(rows).toBe(2);
    expect(fake.requests.map((r) => r.url.searchParams.get("size"))).toEqual(["500", "500"]);
  });

  it.each([
    ["a window over 15 days", { ...window, startDate: now - 16 * DAY_MS }],
    ["a missing transaction type", { ...window, transactionType: "" }],
  ])("rejects %s", async (_, query) => {
    await expect(
      client.finance.getSettlements({ transactionType: "Sale", ...query } as never, {
        page: 0,
        size: 500,
      }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(fake.requests).toHaveLength(0);
  });

  it("rejects page sizes other than 500 and 1000", async () => {
    await expect(
      client.finance.getSettlements({ ...window, transactionType: "Sale" }, { page: 0, size: 100 }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
  });

  it("reads cargo invoice items by invoice id without a window", async () => {
    fake.script(
      CARGO_INVOICE_ITEMS,
      jsonResponse({
        content: [
          { shipmentPackageType: "Gönderi Kargo Bedeli", parcelUniqueId: 1, amount: 9.9, desi: 3 },
        ],
        totalPages: 1,
      }),
    );

    const page = await client.finance.getCargoInvoiceItems("DDF 2024/1", { page: 0, size: 500 });

    expect(fake.requests[0]?.url.pathname).toBe(
      "/integration/finance/che/sellers/123456/cargo-invoice/DDF%202024%2F1/items",
    );
    expect(page.content[0]).toMatchObject({ parcelUniqueId: "1", amount: 9.9, desi: 3 });
  });

  it("rejects an empty invoice id", async () => {
    await expect(
      client.finance.getCargoInvoiceItems(" ", { page: 0, size: 500 }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
  });

  it.each(["..", "."])("rejects the dot-segment invoice id %j without a request", async (id) => {
    await expect(
      client.finance.getCargoInvoiceItems(id, { page: 0, size: 500 }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(fake.requests).toHaveLength(0);
  });

  it.each(["NaN", Number.NaN, 1.5, 2 ** 60, null, undefined, {}])(
    "rejects the invoice id %j",
    async (invoiceId) => {
      await expect(
        client.finance.getCargoInvoiceItems(invoiceId as never, { page: 0, size: 500 }),
      ).rejects.toBeInstanceOf(TrendyolRequestError);
      expect(fake.requests).toHaveLength(0);
    },
  );
});
