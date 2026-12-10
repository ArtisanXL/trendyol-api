import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  COMPENSATION_TICKETS_MAX_SIZE,
  TrendyolClient,
  TrendyolRequestError,
} from "../src/index.ts";
import { createFakeTrendyol, type FakeTrendyol, jsonResponse } from "../src/testing.ts";

const now = Date.UTC(2026, 5, 1);
const AUDITS = "GET /order/sellers/{sellerId}/claims/items/{claimItemId}/audit";
const ISSUE_REASONS = "GET /order/claim-issue-reasons";
const TICKETS = "GET /tex/compensation/sellers/{sellerId}/tickets";

let fake: FakeTrendyol;
let client: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol({ sellerId: 123456, clock: { start: now } });
  client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
});

afterEach(() => fake.assertDone());

const params = (url: URL) => Object.fromEntries(url.searchParams);

describe("claim item audits pacing", () => {
  it("shares one pacer window across claim item ids", async () => {
    fake.route(AUDITS, () => jsonResponse([]));
    const paced = new TrendyolClient({
      ...fake.clientOptions(),
      rateLimit: { limit: 2, windowMs: 10_000 },
    });
    // One window per claim item id would never wait; the shared template window waits from the third call on.
    for (const id of ["a", "b", "c", "d"]) await paced.claims.getClaimItemAudits(id);
    expect(fake.requests.map((r) => r.params.claimItemId)).toEqual(["a", "b", "c", "d"]);
    expect(fake.requests.at(-1)?.at).toBeGreaterThan(now);
  });
});

describe("claim item audits", () => {
  it("reads the audit trail of a claim item and drops the actor fields", async () => {
    fake.script(
      AUDITS,
      jsonResponse([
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
    );

    const audits = await client.claims.getClaimItemAudits("ci-1");

    expect(fake.requests[0]?.url.pathname).toBe(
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
    fake.script(AUDITS, jsonResponse([]), jsonResponse(null));

    expect(await client.claims.getClaimItemAudits(42)).toEqual([]);
    expect(await client.claims.getClaimItemAudits("a/b c")).toEqual([]);

    expect(fake.requests[0]?.url.pathname).toBe(
      "/integration/order/sellers/123456/claims/items/42/audit",
    );
    expect(fake.requests[1]?.url.pathname).toBe(
      "/integration/order/sellers/123456/claims/items/a%2Fb%20c/audit",
    );
  });

  it.each(["", "  ", "NaN", " NaN ", Number.NaN])(
    "rejects the id %j before any request",
    async (id) => {
      await expect(client.claims.getClaimItemAudits(id)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
      expect(fake.requests).toHaveLength(0);
    },
  );
});

describe("claim issue reasons", () => {
  it("reads the reference list", async () => {
    fake.script(
      ISSUE_REASONS,
      jsonResponse([
        { id: 401, name: "Eksik urun" },
        { id: "451", name: null, extra: 1 },
      ]),
    );

    const reasons = await client.claims.getClaimIssueReasons();

    expect(fake.requests[0]?.url.pathname).toBe("/integration/order/claim-issue-reasons");
    expect(fake.requests[0]?.url.search).toBe("");
    expect(reasons).toEqual([{ id: "401", name: "Eksik urun" }, { id: "451" }]);
  });

  it("treats null as an empty list", async () => {
    fake.script(ISSUE_REASONS, jsonResponse(null));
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
    fake.script(TICKETS, jsonResponse({ data: [], totalCount: 0 }));

    const page = await client.claims.getCompensationTickets({ ...window }, { page: 1, size: 100 });

    expect(page.content).toEqual([]);
    expect(fake.requests[0]?.url.pathname).toBe(
      "/integration/tex/compensation/sellers/123456/tickets",
    );
    expect(params(fake.requests[0]?.url as URL)).toEqual({
      startDate: String(window.startDate),
      endDate: String(window.endDate),
      page: "1",
      size: "100",
    });
  });

  it("works without dates", async () => {
    fake.script(TICKETS, jsonResponse({ data: null }));
    const page = await client.claims.getCompensationTickets({}, { page: 0, size: 200 });
    expect(page.content).toEqual([]);
    expect(params(fake.requests[0]?.url as URL)).toEqual({ page: "0", size: "200" });
  });

  it("keeps ids, state, amounts and references and drops people", async () => {
    fake.script(TICKETS, jsonResponse({ data: [ticket], totalCount: 1 }));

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
    fake.script(TICKETS, jsonResponse({ data: [{ orderNumber: "1", itemDetails: null }] }));
    const page = await client.claims.getCompensationTickets({}, { page: 0, size: 200 });
    expect(page.content).toEqual([{ orderNumber: "1", itemDetails: [] }]);
  });

  it("walks pages until a short page", async () => {
    const full = Array.from({ length: 2 }, (_, i) => ({ orderNumber: String(i) }));
    fake.script(
      TICKETS,
      jsonResponse({ data: full, totalCount: 3 }),
      jsonResponse({ data: [{ orderNumber: "2" }], totalCount: 3 }),
    );

    const seen: string[] = [];
    for await (const { page } of client.claims.iterateCompensationTickets({}, { size: 2 })) {
      for (const t of page.content) seen.push(t.orderNumber ?? "");
    }

    expect(seen).toEqual(["0", "1", "2"]);
    expect(fake.requests.map((r) => r.url.searchParams.get("page"))).toEqual(["0", "1"]);
  });

  it("stops after an empty first page", async () => {
    fake.script(TICKETS, jsonResponse({ data: [], totalCount: 0 }));
    const pages = [];
    for await (const p of client.claims.iterateCompensationTickets(window)) pages.push(p);
    expect(pages).toHaveLength(1);
    expect(fake.requests).toHaveLength(1);
    expect(params(fake.requests[0]?.url as URL).size).toBe(String(COMPENSATION_TICKETS_MAX_SIZE));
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
    await expect(client.claims.getCompensationTickets(query, request)).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(fake.requests).toHaveLength(0);
  });
});
