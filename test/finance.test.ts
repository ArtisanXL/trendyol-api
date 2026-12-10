import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS } from "../src/dates.ts";
import { TrendyolClient, TrendyolRequestError } from "../src/index.ts";
import { createFakeTrendyol, type FakeTrendyol, jsonResponse } from "../src/testing.ts";

const now = Date.UTC(2026, 5, 1);
const PAYMENT_ORDERS = "GET /finance/che/sellers/{sellerId}/payment-order";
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

describe("payment orders", () => {
  const order = {
    id: 5001,
    status: "PAID",
    amount: 3927.25,
    payoutDate: 1_700_000_000_000,
    paymentType: "PAYMENT",
    sellerId: 123456,
    regionId: 1,
    regionName: "Region",
    regionCode: "TR",
    iban: "TR000000000000000000000000",
    bankName: "Some Bank",
    accountNumber: "12345",
  };

  it("reads the singular payment-order path with page and size", async () => {
    fake.script(
      PAYMENT_ORDERS,
      jsonResponse({ content: [order], page: 1, size: 10, totalPages: 2, totalElements: 11 }),
    );

    const page = await client.finance.getPaymentOrders({ page: 1, size: 10 });

    expect(fake.requests[0]?.url.pathname).toBe(
      "/integration/finance/che/sellers/123456/payment-order",
    );
    expect(params(fake.requests[0]?.url as URL)).toEqual({ page: "1", size: "10" });
    expect(page.content[0]).toMatchObject({
      id: "5001",
      status: "PAID",
      amount: 3927.25,
      payoutDate: 1_700_000_000_000,
      paymentType: "PAYMENT",
    });
  });

  it("drops bank, account and seller fields", async () => {
    fake.script(PAYMENT_ORDERS, jsonResponse({ content: [order] }));

    const page = await client.finance.getPaymentOrders({ page: 0, size: 10 });

    expect(JSON.stringify(page)).not.toMatch(/TR0000|Some Bank|12345|123456/);
  });

  it("treats null content and null optional fields as empty", async () => {
    fake.script(
      PAYMENT_ORDERS,
      jsonResponse({ content: null, totalPages: 0 }),
      jsonResponse({
        content: [{ id: 1, status: "PAID", amount: 1, payoutDate: null, paymentType: null }],
      }),
    );

    expect((await client.finance.getPaymentOrders({ page: 0, size: 10 })).content).toEqual([]);
    const page = await client.finance.getPaymentOrders({ page: 0, size: 10 });
    expect(page.content[0]?.payoutDate).toBeUndefined();
  });

  it("iterates 10 per page until totalPages", async () => {
    fake.script(
      PAYMENT_ORDERS,
      jsonResponse({ content: [order], size: 10, totalPages: 2 }),
      jsonResponse({ content: [{ ...order, id: 5002 }], size: 10, totalPages: 2 }),
    );

    const ids: string[] = [];
    for await (const { page } of client.finance.iteratePaymentOrders()) {
      ids.push(...page.content.map((o) => o.id));
    }

    expect(ids).toEqual(["5001", "5002"]);
    expect(fake.requests.map((r) => r.url.searchParams.get("size"))).toEqual(["10", "10"]);
  });

  it("rejects a page size above 10 before any request", async () => {
    await expect(client.finance.getPaymentOrders({ page: 0, size: 11 })).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(fake.requests).toHaveLength(0);
  });
});

describe("finance reads filtered by payment", () => {
  const window = { startDate: now - 10 * DAY_MS, endDate: now };
  const empty = () => jsonResponse({ content: null, totalPages: 0 });

  it("reads settlements by paymentOrderId without dates", async () => {
    fake.script(SETTLEMENTS, empty());

    await client.finance.getSettlements(
      { transactionType: "Sale", paymentOrderId: 5001 },
      { page: 0, size: 500 },
    );

    expect(params(fake.requests[0]?.url as URL)).toEqual({
      transactionType: "Sale",
      paymentOrderId: "5001",
      page: "0",
      size: "500",
    });
  });

  it("normalizes a string paymentOrderId", async () => {
    fake.script(OTHER_FINANCIALS, empty());

    await client.finance.getOtherFinancials(
      { transactionType: "DeductionInvoices", paymentOrderId: " 5001 " },
      { page: 0, size: 500 },
    );

    expect(fake.requests[0]?.url.searchParams.get("paymentOrderId")).toBe("5001");
  });

  it("reads by paymentDate without dates", async () => {
    fake.script(SETTLEMENTS, empty());

    await client.finance.getSettlements(
      { transactionType: "Sale", paymentDate: "2026-02-28" },
      { page: 0, size: 500 },
    );

    expect(params(fake.requests[0]?.url as URL)).toMatchObject({ paymentDate: "2026-02-28" });
    expect(fake.requests[0]?.url.searchParams.has("startDate")).toBe(false);
  });

  it("sends a payment filter together with a valid date window", async () => {
    fake.script(SETTLEMENTS, empty());

    await client.finance.getSettlements(
      { transactionType: "Sale", paymentOrderId: "7", ...window },
      { page: 0, size: 500 },
    );

    expect(params(fake.requests[0]?.url as URL)).toMatchObject({
      paymentOrderId: "7",
      startDate: String(window.startDate),
      endDate: String(window.endDate),
    });
  });

  it("sends transactionSubType for platform fees", async () => {
    fake.script(OTHER_FINANCIALS, empty());

    await client.finance.getOtherFinancials(
      {
        transactionType: "DeductionInvoices",
        transactionSubType: "PlatformServiceFee",
        paymentOrderId: 9,
      },
      { page: 0, size: 500 },
    );

    expect(fake.requests[0]?.url.searchParams.get("transactionSubType")).toBe("PlatformServiceFee");
  });

  it("iterates a windowless read", async () => {
    fake.script(
      SETTLEMENTS,
      jsonResponse({ content: [{ id: 1, transactionType: "Satış" }], totalPages: 2 }),
      jsonResponse({ content: [{ id: 2, transactionType: "Satış" }], totalPages: 2 }),
    );

    let rows = 0;
    for await (const { page } of client.finance.iterateSettlements({
      transactionType: "Sale",
      paymentOrderId: 1,
    })) {
      rows += page.content.length;
    }

    expect(rows).toBe(2);
    expect(fake.requests.map((r) => r.url.searchParams.get("page"))).toEqual(["0", "1"]);
  });

  it.each([
    ["no date, paymentDate or paymentOrderId", {}],
    ["only one date", { startDate: window.startDate }],
    ["a window over 15 days", { startDate: now - 16 * DAY_MS, endDate: now }],
    ["a window older than 85 days", { startDate: now - 100 * DAY_MS, endDate: now - 90 * DAY_MS }],
    ["a paymentDate with the wrong format", { paymentDate: "28.02.2026" }],
    ["an impossible paymentDate", { paymentDate: "2026-02-30" }],
    ["a non-numeric paymentOrderId", { paymentOrderId: "abc" }],
    ["a zero paymentOrderId", { paymentOrderId: 0 }],
    ["a negative paymentOrderId", { paymentOrderId: -4 }],
    ["an empty paymentOrderId", { paymentOrderId: " " }],
    ["a fractional paymentOrderId", { paymentOrderId: 1.5 }],
  ])("rejects %s before any request", async (_, query) => {
    await expect(
      client.finance.getSettlements({ transactionType: "Sale", ...query } as never, {
        page: 0,
        size: 500,
      }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(fake.requests).toHaveLength(0);
  });

  it.each([
    ["with another transaction type", { transactionType: "Stoppage" }],
    ["with an unknown value", { transactionSubType: "Other" }],
  ])("rejects transactionSubType %s", async (_, override) => {
    await expect(
      client.finance.getOtherFinancials(
        {
          transactionType: "DeductionInvoices",
          transactionSubType: "PlatformServiceFee",
          paymentOrderId: 1,
          ...override,
        } as never,
        { page: 0, size: 500 },
      ),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(fake.requests).toHaveLength(0);
  });

  it("rejects an impossible paymentDate with a request error", async () => {
    await expect(
      client.finance.getSettlements(
        { transactionType: "Sale", paymentDate: "2026-13-01" },
        { page: 0, size: 500 },
      ),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(fake.requests).toEqual([]);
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
