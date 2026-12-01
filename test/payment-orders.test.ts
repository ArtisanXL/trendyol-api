import { describe, expect, it } from "vitest";
import { DAY_MS, TrendyolClient, TrendyolRequestError } from "../src/index.ts";

const now = Date.UTC(2026, 5, 1);

function json(body: unknown): Response {
  return new Response(JSON.stringify(body));
}

function setup(steps: Response[]) {
  const queue = [...steps];
  const urls: URL[] = [];
  const client = new TrendyolClient({
    sellerId: 123456,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    now: () => now,
    fetch: async (input) => {
      urls.push(new URL(String(input)));
      const step = queue.shift();
      if (!step) throw new Error("fake fetch ran out of scripted responses");
      return step;
    },
  });
  return { client, urls };
}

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
    const { client, urls } = setup([
      json({ content: [order], page: 1, size: 10, totalPages: 2, totalElements: 11 }),
    ]);

    const page = await client.finance.getPaymentOrders({ page: 1, size: 10 });

    expect((urls[0] as URL).pathname).toBe("/integration/finance/che/sellers/123456/payment-order");
    expect(params(urls[0] as URL)).toEqual({ page: "1", size: "10" });
    expect(page.content[0]).toMatchObject({
      id: "5001",
      status: "PAID",
      amount: 3927.25,
      payoutDate: 1_700_000_000_000,
      paymentType: "PAYMENT",
    });
  });

  it("drops bank, account and seller fields", async () => {
    const { client } = setup([json({ content: [order] })]);

    const page = await client.finance.getPaymentOrders({ page: 0, size: 10 });

    expect(JSON.stringify(page)).not.toMatch(/TR0000|Some Bank|12345|123456/);
  });

  it("treats null content and null optional fields as empty", async () => {
    const { client } = setup([
      json({ content: null, totalPages: 0 }),
      json({
        content: [{ id: 1, status: "PAID", amount: 1, payoutDate: null, paymentType: null }],
      }),
    ]);

    expect((await client.finance.getPaymentOrders({ page: 0, size: 10 })).content).toEqual([]);
    const page = await client.finance.getPaymentOrders({ page: 0, size: 10 });
    expect(page.content[0]?.payoutDate).toBeUndefined();
  });

  it("iterates 10 per page until totalPages", async () => {
    const { client, urls } = setup([
      json({ content: [order], size: 10, totalPages: 2 }),
      json({ content: [{ ...order, id: 5002 }], size: 10, totalPages: 2 }),
    ]);

    const ids: string[] = [];
    for await (const { page } of client.finance.iteratePaymentOrders()) {
      ids.push(...page.content.map((o) => o.id));
    }

    expect(ids).toEqual(["5001", "5002"]);
    expect(urls.map((u) => u.searchParams.get("size"))).toEqual(["10", "10"]);
  });

  it("rejects a page size above 10 before any request", async () => {
    const { client, urls } = setup([]);

    await expect(client.finance.getPaymentOrders({ page: 0, size: 11 })).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(urls).toHaveLength(0);
  });
});

describe("finance reads filtered by payment", () => {
  const window = { startDate: now - 10 * DAY_MS, endDate: now };
  const empty = () => json({ content: null, totalPages: 0 });

  it("reads settlements by paymentOrderId without dates", async () => {
    const { client, urls } = setup([empty()]);

    await client.finance.getSettlements(
      { transactionType: "Sale", paymentOrderId: 5001 },
      { page: 0, size: 500 },
    );

    expect(params(urls[0] as URL)).toEqual({
      transactionType: "Sale",
      paymentOrderId: "5001",
      page: "0",
      size: "500",
    });
  });

  it("normalizes a string paymentOrderId", async () => {
    const { client, urls } = setup([empty()]);

    await client.finance.getOtherFinancials(
      { transactionType: "DeductionInvoices", paymentOrderId: " 5001 " },
      { page: 0, size: 500 },
    );

    expect((urls[0] as URL).searchParams.get("paymentOrderId")).toBe("5001");
  });

  it("reads by paymentDate without dates", async () => {
    const { client, urls } = setup([empty()]);

    await client.finance.getSettlements(
      { transactionType: "Sale", paymentDate: "2026-02-28" },
      { page: 0, size: 500 },
    );

    expect(params(urls[0] as URL)).toMatchObject({ paymentDate: "2026-02-28" });
    expect(urls[0]?.searchParams.has("startDate")).toBe(false);
  });

  it("sends a payment filter together with a valid date window", async () => {
    const { client, urls } = setup([empty()]);

    await client.finance.getSettlements(
      { transactionType: "Sale", paymentOrderId: "7", ...window },
      { page: 0, size: 500 },
    );

    expect(params(urls[0] as URL)).toMatchObject({
      paymentOrderId: "7",
      startDate: String(window.startDate),
      endDate: String(window.endDate),
    });
  });

  it("sends transactionSubType for platform fees", async () => {
    const { client, urls } = setup([empty()]);

    await client.finance.getOtherFinancials(
      {
        transactionType: "DeductionInvoices",
        transactionSubType: "PlatformServiceFee",
        paymentOrderId: 9,
      },
      { page: 0, size: 500 },
    );

    expect((urls[0] as URL).searchParams.get("transactionSubType")).toBe("PlatformServiceFee");
  });

  it("iterates a windowless read", async () => {
    const { client, urls } = setup([
      json({ content: [{ id: 1, transactionType: "Satış" }], totalPages: 2 }),
      json({ content: [{ id: 2, transactionType: "Satış" }], totalPages: 2 }),
    ]);

    let rows = 0;
    for await (const { page } of client.finance.iterateSettlements({
      transactionType: "Sale",
      paymentOrderId: 1,
    })) {
      rows += page.content.length;
    }

    expect(rows).toBe(2);
    expect(urls.map((u) => u.searchParams.get("page"))).toEqual(["0", "1"]);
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
    const { client, urls } = setup([]);

    await expect(
      client.finance.getSettlements({ transactionType: "Sale", ...query } as never, {
        page: 0,
        size: 500,
      }),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(urls).toHaveLength(0);
  });

  it.each([
    ["with another transaction type", { transactionType: "Stoppage" }],
    ["with an unknown value", { transactionSubType: "Other" }],
  ])("rejects transactionSubType %s", async (_, override) => {
    const { client, urls } = setup([]);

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
    expect(urls).toHaveLength(0);
  });
});
