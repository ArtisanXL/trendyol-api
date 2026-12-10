import { describe, expect, it } from "vitest";
import { DAY_MS, TrendyolClient, TrendyolRequestError } from "../src/index.ts";

const now = Date.UTC(2026, 5, 1);
const query = { lastModifiedStartDate: now - 7 * DAY_MS, lastModifiedEndDate: now };

function json(body: unknown): Response {
  return new Response(JSON.stringify(body));
}

function setup(steps: Response[], rateLimit: false | { limit: number; windowMs: number } = false) {
  const queue = [...steps];
  const urls: URL[] = [];
  const sleeps: number[] = [];
  let clock = now;
  const client = new TrendyolClient({
    sellerId: 123456,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    fetch: async (input) => {
      urls.push(new URL(String(input)));
      const step = queue.shift();
      if (!step) throw new Error("fake fetch ran out of scripted responses");
      return step;
    },
  });
  return { client, urls, sleeps };
}

const pkg = {
  shipmentPackageId: 3330111111,
  orderNumber: "10654411111",
  orderDate: 1762253333685,
  status: "UnDeliveredAndReturned",
  customerFirstName: "John",
  customerEmail: "john@example.com",
  customerId: 888,
  identityNumber: "11111111111",
  taxNumber: "123",
  shipmentAddress: { fullName: "John Doe", phone: "555" },
  invoiceAddress: { fullAddress: "Somewhere" },
  packageHistories: [{ createdDate: 1762242537624, status: "Created" }],
  cargoDeci: 10,
  lines: [
    {
      lineId: 4765111111,
      quantity: 2,
      lineUnitPrice: 100,
      discountDetails: [
        { lineItemId: "11", lineItemPrice: 100, lineItemSellerDiscount: 0, lineItemTyDiscount: 0 },
        { lineItemId: "12", lineItemPrice: 100, lineItemSellerDiscount: 0, lineItemTyDiscount: 0 },
      ],
    },
  ],
};

describe("orders stream", () => {
  it("sends the window, statuses, size and cursor to the stream endpoint", async () => {
    const { client, urls } = setup([json({ content: [], hasMore: false })]);

    await client.orders.getPackagesStream({
      ...query,
      packageItemStatuses: ["Created", "Shipped"],
      size: 50,
      nextCursor: "abc",
    });

    const url = urls[0] as URL;
    expect(url.pathname).toBe("/integration/order/sellers/123456/orders/stream");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      lastModifiedStartDate: String(query.lastModifiedStartDate),
      lastModifiedEndDate: String(query.lastModifiedEndDate),
      packageItemStatuses: "Created,Shipped",
      size: "50",
      nextCursor: "abc",
    });
  });

  it("keeps unknown statuses as strings and drops customer data", async () => {
    const { client } = setup([json({ content: [pkg], hasMore: false, size: 1 })]);

    const page = await client.orders.getPackagesStream(query);

    expect(page.content[0]).toMatchObject({
      shipmentPackageId: "3330111111",
      orderNumber: "10654411111",
      status: "UnDeliveredAndReturned",
      orderDate: 1762253333685,
      cargoDeci: 10,
      packageHistories: [{ createdDate: 1762242537624, status: "Created" }],
    });
    const serialized = JSON.stringify(page);
    for (const leaked of ["John", "example.com", "888", "11111111111", "Somewhere", "555"]) {
      expect(serialized).not.toContain(leaked);
    }
    expect(page.content[0]?.lines[0]?.discountDetails.map((d) => d.lineItemId)).toEqual([
      "11",
      "12",
    ]);
  });

  it("spaces stream calls at least five seconds apart", async () => {
    const { client, sleeps } = setup(
      [json({ content: [], hasMore: false }), json({ content: [], hasMore: false })],
      { limit: 50, windowMs: 10_000 },
    );

    await client.orders.getPackagesStream(query);
    await client.orders.getPackagesStream(query);

    expect(sleeps).toEqual([5000]);
  });

  it.each([
    ["longer than 14 days", { ...query, lastModifiedStartDate: now - 15 * DAY_MS }],
    [
      "older than 85 days",
      { lastModifiedStartDate: now - 86 * DAY_MS, lastModifiedEndDate: now - 80 * DAY_MS },
    ],
    ["with a size above 200", { ...query, size: 201 }],
    ["with an empty cursor", { ...query, nextCursor: "" }],
    ["with a comma in a status", { ...query, packageItemStatuses: ["A,B"] }],
  ])("rejects a request %s before calling Trendyol", async (_, bad) => {
    const { client, urls } = setup([]);

    await expect(client.orders.getPackagesStream(bad)).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(urls).toHaveLength(0);
  });

  it("iterates by cursor with the maximum size", async () => {
    const { client, urls } = setup([
      json({ content: [pkg], hasMore: true, nextCursor: "c1" }),
      json({ content: [pkg], hasMore: false, nextCursor: "" }),
    ]);

    const cursors: (string | undefined)[] = [];
    for await (const { cursor } of client.orders.iteratePackagesStream(query)) cursors.push(cursor);

    expect(cursors).toEqual([undefined, "c1"]);
    expect(urls.map((u) => u.searchParams.get("size"))).toEqual(["200", "200"]);
    expect(urls.map((u) => u.searchParams.get("nextCursor"))).toEqual([null, "c1"]);
  });
});

describe("package shipping fields", () => {
  async function parse(extra: Record<string, unknown>) {
    const { client } = setup([json({ content: [{ ...pkg, ...extra }], hasMore: false })]);
    const page = await client.orders.getPackagesStream(query);
    return page.content[0] as NonNullable<(typeof page.content)[number]>;
  }

  it("keeps whoPays, deci, fastDelivery and fastDeliveryType when present", async () => {
    const parsed = await parse({
      whoPays: 1,
      deci: 4.4,
      fastDelivery: true,
      fastDeliveryType: "SameDayShipping",
    });

    expect(parsed).toMatchObject({
      whoPays: 1,
      deci: 4.4,
      fastDelivery: true,
      fastDeliveryType: "SameDayShipping",
    });
  });

  it("keeps a falsy fastDelivery and an empty fastDeliveryType as sent", async () => {
    const parsed = await parse({ fastDelivery: false, fastDeliveryType: "", deci: 0 });

    expect(parsed.fastDelivery).toBe(false);
    expect(parsed.fastDeliveryType).toBe("");
    expect(parsed.deci).toBe(0);
  });

  it("leaves every field undefined when absent, so whoPays absent differs from 1", async () => {
    const absent = await parse({});
    const own = await parse({ whoPays: 1 });

    for (const key of ["whoPays", "deci", "fastDelivery", "fastDeliveryType"] as const) {
      expect(absent[key]).toBeUndefined();
    }
    expect(own.whoPays).toBe(1);
    expect(own.whoPays).not.toBe(absent.whoPays);
  });

  it("turns null into undefined", async () => {
    const parsed = await parse({
      whoPays: null,
      deci: null,
      fastDelivery: null,
      fastDeliveryType: null,
    });

    for (const key of ["whoPays", "deci", "fastDelivery", "fastDeliveryType"] as const) {
      expect(parsed[key]).toBeUndefined();
    }
  });

  it.each([
    ["1", 1],
    [" 1 ", 1],
    ["2", 2],
    [1, 1],
  ])("reads whoPays %j as %j", async (sent, expected) => {
    expect((await parse({ whoPays: sent })).whoPays).toBe(expected);
  });

  it.each(["", "  ", "abc", true, {}, [], [1], Number.NaN])(
    "turns malformed whoPays %j into undefined without failing the package",
    async (sent) => {
      const parsed = await parse({ whoPays: sent });

      expect(parsed.whoPays).toBeUndefined();
      expect(parsed.shipmentPackageId).toBe("3330111111");
      expect(parsed.cargoDeci).toBe(10);
    },
  );

  it("turns malformed deci, fastDelivery and fastDeliveryType into undefined", async () => {
    const parsed = await parse({
      deci: "4.4",
      fastDelivery: "true",
      fastDeliveryType: 7,
    });

    expect(parsed.deci).toBeUndefined();
    expect(parsed.fastDelivery).toBeUndefined();
    expect(parsed.fastDeliveryType).toBeUndefined();
    expect(parsed.orderNumber).toBe("10654411111");
    expect(parsed.lines).toHaveLength(1);
  });

  it("parses packages that carry none of the new fields", async () => {
    const parsed = await parse({});

    expect(parsed).toMatchObject({ shipmentPackageId: "3330111111", cargoDeci: 10 });
  });

  async function parseLine(extra: Record<string, unknown>) {
    const parsed = await parse({ lines: [{ ...pkg.lines[0], ...extra }] });
    return { parsed, line: parsed.lines[0] as NonNullable<(typeof parsed.lines)[number]> };
  }

  it("keeps fastDelivery, fastDeliveryType and fastDeliveryOptions on lines when present", async () => {
    const { line } = await parseLine({
      fastDelivery: true,
      fastDeliveryType: "TodayDelivery",
      fastDeliveryOptions: ["TodayDelivery", "SameDayShipping"],
    });

    expect(line).toMatchObject({
      fastDelivery: true,
      fastDeliveryType: "TodayDelivery",
      fastDeliveryOptions: ["TodayDelivery", "SameDayShipping"],
    });
  });

  it("keeps a false line fastDelivery, an empty fastDeliveryType and empty options as sent", async () => {
    const { line } = await parseLine({
      fastDelivery: false,
      fastDeliveryType: "",
      fastDeliveryOptions: [],
    });

    expect(line.fastDelivery).toBe(false);
    expect(line.fastDeliveryType).toBe("");
    expect(line.fastDeliveryOptions).toEqual([]);
  });

  it("leaves line fastDelivery and fastDeliveryType undefined and options empty when absent", async () => {
    const { line } = await parseLine({});

    expect(line.fastDelivery).toBeUndefined();
    expect(line.fastDeliveryType).toBeUndefined();
    expect(line.fastDeliveryOptions).toEqual([]);
  });

  it("turns null line fields into undefined, and null options into an empty list", async () => {
    const { line } = await parseLine({
      fastDelivery: null,
      fastDeliveryType: null,
      fastDeliveryOptions: null,
    });

    expect(line.fastDelivery).toBeUndefined();
    expect(line.fastDeliveryType).toBeUndefined();
    expect(line.fastDeliveryOptions).toEqual([]);
  });

  it("turns malformed line fastDelivery and fastDeliveryType into undefined without failing the package", async () => {
    const { parsed, line } = await parseLine({ fastDelivery: "true", fastDeliveryType: 7 });

    expect(line.fastDelivery).toBeUndefined();
    expect(line.fastDeliveryType).toBeUndefined();
    expect(line.lineId).toBe("4765111111");
    expect(parsed.shipmentPackageId).toBe("3330111111");
  });

  it.each(["TodayDelivery", 1, true, {}])(
    "turns non-array fastDeliveryOptions %j into an empty list without failing the package",
    async (sent) => {
      const { parsed, line } = await parseLine({ fastDeliveryOptions: sent });

      expect(line.fastDeliveryOptions).toEqual([]);
      expect(line.quantity).toBe(2);
      expect(parsed.shipmentPackageId).toBe("3330111111");
    },
  );

  it("drops non-string fastDeliveryOptions entries and keeps the strings in order", async () => {
    const { line } = await parseLine({
      fastDeliveryOptions: ["FastDelivery", null, 3, "TodayDelivery", { a: 1 }, ["x"], ""],
    });

    expect(line.fastDeliveryOptions).toEqual(["FastDelivery", "TodayDelivery", ""]);
  });

  it("keeps the label on both the package and its lines when both carry it", async () => {
    const parsed = await parse({
      fastDelivery: true,
      fastDeliveryType: "SameDayShipping",
      lines: [{ ...pkg.lines[0], fastDelivery: true, fastDeliveryType: "SameDayShipping" }],
    });

    expect(parsed.fastDeliveryType).toBe("SameDayShipping");
    expect(parsed.lines[0]?.fastDeliveryType).toBe("SameDayShipping");
  });
});
