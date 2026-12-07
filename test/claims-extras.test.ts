import { describe, expect, it } from "vitest";
import {
  COMPENSATION_TICKETS_MAX_SIZE,
  TrendyolClient,
  TrendyolRequestError,
} from "../src/index.ts";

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

describe("claim item audits pacing", () => {
  it("shares one pacer window across claim item ids", async () => {
    const sleeps: number[] = [];
    let clock = now;
    const client = new TrendyolClient({
      sellerId: 123456,
      apiKey: "key",
      apiSecret: "secret",
      rateLimit: { limit: 2, windowMs: 10_000 },
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      fetch: async () => json([]),
    });
    // One window per claim item id would never wait; the shared template window waits from the third call on.
    for (const id of ["a", "b", "c", "d"]) await client.claims.getClaimItemAudits(id);
    expect(sleeps.length).toBeGreaterThan(0);
  });
});

describe("claim item audits", () => {
  it("reads the audit trail of a claim item and drops the actor fields", async () => {
    const { client, urls } = setup([
      json([
        {
          claimId: "c-1",
          claimItemId: "ci-1",
          previousStatus: "",
          newStatus: "Created",
          userInfoDocument: {
            executorId: "e1",
            executorApp: "someone@example.com",
            executorUser: "Jane Roe",
          },
          date: 1624943376430,
        },
        { claimId: "c-1", claimItemId: "ci-1", previousStatus: "Created", newStatus: "Odd" },
      ]),
    ]);

    const audits = await client.claims.getClaimItemAudits("ci-1");

    expect((urls[0] as URL).pathname).toBe(
      "/integration/order/sellers/123456/claims/items/ci-1/audit",
    );
    expect(audits).toEqual([
      {
        claimId: "c-1",
        claimItemId: "ci-1",
        previousStatus: "",
        newStatus: "Created",
        date: 1624943376430,
      },
      { claimId: "c-1", claimItemId: "ci-1", previousStatus: "Created", newStatus: "Odd" },
    ]);
    expect(JSON.stringify(audits)).not.toMatch(/executor|example\.com|Jane/);
  });

  it("accepts a numeric id and url-encodes it", async () => {
    const { client, urls } = setup([json([]), json(null)]);

    expect(await client.claims.getClaimItemAudits(42)).toEqual([]);
    expect(await client.claims.getClaimItemAudits("a/b c")).toEqual([]);

    expect((urls[0] as URL).pathname).toBe(
      "/integration/order/sellers/123456/claims/items/42/audit",
    );
    expect((urls[1] as URL).pathname).toBe(
      "/integration/order/sellers/123456/claims/items/a%2Fb%20c/audit",
    );
  });

  it.each(["", "  ", "NaN", " NaN ", Number.NaN])(
    "rejects the id %j before any request",
    async (id) => {
      const { client, urls } = setup([]);
      await expect(client.claims.getClaimItemAudits(id)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
      expect(urls).toHaveLength(0);
    },
  );
});

describe("claim issue reasons", () => {
  it("reads the reference list", async () => {
    const { client, urls } = setup([
      json([
        { id: 401, name: "Eksik urun" },
        { id: "451", name: null, extra: 1 },
      ]),
    ]);

    const reasons = await client.claims.getClaimIssueReasons();

    expect((urls[0] as URL).pathname).toBe("/integration/order/claim-issue-reasons");
    expect(urls[0]?.search).toBe("");
    expect(reasons).toEqual([{ id: "401", name: "Eksik urun" }, { id: "451" }]);
  });

  it("treats null as an empty list", async () => {
    const { client } = setup([json(null)]);
    expect(await client.claims.getClaimIssueReasons()).toEqual([]);
  });
});

describe("compensation tickets", () => {
  const window = { startDate: now - 10 * 86_400_000, endDate: now };
  const ticket = {
    cargoProvider: "TEX",
    compensateReason: "Lost",
    createDate: 1700000000000,
    currentState: "SomethingUndocumented",
    deliveryNumber: 555,
    orderNumber: "1001",
    requestedBy: "Jane Roe",
    stateMessage: "inceleniyor",
    totalItemsAmount: "149.9",
    customerName: "Jane Roe",
    customerPhone: "555",
    itemDetails: [{ itemAmount: 149.9, itemCode: "SKU1", itemCount: 1, itemName: "Shirt" }],
  };

  it("sends the window, page and size", async () => {
    const { client, urls } = setup([json({ data: [], totalCount: 0 })]);

    const page = await client.claims.getCompensationTickets({ ...window }, { page: 1, size: 100 });

    expect(page.content).toEqual([]);
    expect((urls[0] as URL).pathname).toBe("/integration/tex/compensation/sellers/123456/tickets");
    expect(params(urls[0] as URL)).toEqual({
      startDate: String(window.startDate),
      endDate: String(window.endDate),
      page: "1",
      size: "100",
    });
  });

  it("works without dates", async () => {
    const { client, urls } = setup([json({ data: null })]);
    const page = await client.claims.getCompensationTickets({}, { page: 0, size: 200 });
    expect(page.content).toEqual([]);
    expect(params(urls[0] as URL)).toEqual({ page: "0", size: "200" });
  });

  it("keeps ids, state, amounts and references and drops people", async () => {
    const { client } = setup([json({ data: [ticket], totalCount: 1 })]);

    const page = await client.claims.getCompensationTickets({}, { page: 0, size: 200 });

    expect(page.totalElements).toBe(1);
    expect(page.content).toEqual([
      {
        cargoProvider: "TEX",
        compensateReason: "Lost",
        createDate: 1700000000000,
        currentState: "SomethingUndocumented",
        deliveryNumber: "555",
        orderNumber: "1001",
        stateMessage: "inceleniyor",
        totalItemsAmount: 149.9,
        itemDetails: [{ itemAmount: 149.9, itemCode: "SKU1", itemCount: 1, itemName: "Shirt" }],
      },
    ]);
    expect(JSON.stringify(page)).not.toMatch(/Jane|requestedBy|customer|phone/i);
  });

  it("tolerates sparse tickets", async () => {
    const { client } = setup([json({ data: [{ orderNumber: "1", itemDetails: null }] })]);
    const page = await client.claims.getCompensationTickets({}, { page: 0, size: 200 });
    expect(page.content).toEqual([{ orderNumber: "1", itemDetails: [] }]);
  });

  it("walks pages until a short page", async () => {
    const full = Array.from({ length: 2 }, (_, i) => ({ orderNumber: String(i) }));
    const { client, urls } = setup([
      json({ data: full, totalCount: 3 }),
      json({ data: [{ orderNumber: "2" }], totalCount: 3 }),
    ]);

    const seen: string[] = [];
    for await (const { page } of client.claims.iterateCompensationTickets({}, { size: 2 })) {
      for (const t of page.content) seen.push(t.orderNumber ?? "");
    }

    expect(seen).toEqual(["0", "1", "2"]);
    expect(urls.map((u) => u.searchParams.get("page"))).toEqual(["0", "1"]);
  });

  it("stops after an empty first page", async () => {
    const { client, urls } = setup([json({ data: [], totalCount: 0 })]);
    const pages = [];
    for await (const p of client.claims.iterateCompensationTickets(window)) pages.push(p);
    expect(pages).toHaveLength(1);
    expect(urls).toHaveLength(1);
    expect(params(urls[0] as URL).size).toBe(String(COMPENSATION_TICKETS_MAX_SIZE));
  });

  it.each([
    ["one date only", { startDate: window.startDate }, { page: 0, size: 10 }],
    [
      "end before start",
      { startDate: window.endDate, endDate: window.startDate },
      { page: 0, size: 10 },
    ],
    ["fractional date", { startDate: 1.5, endDate: 2 }, { page: 0, size: 10 }],
    ["size too large", {}, { page: 0, size: COMPENSATION_TICKETS_MAX_SIZE + 1 }],
    ["negative page", {}, { page: -1, size: 10 }],
  ])("rejects %s before any request", async (_name, query, request) => {
    const { client, urls } = setup([]);
    await expect(client.claims.getCompensationTickets(query, request)).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(urls).toHaveLength(0);
  });
});
