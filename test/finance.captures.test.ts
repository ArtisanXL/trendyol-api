import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS } from "../src/dates.ts";
import { TrendyolClient } from "../src/index.ts";
import { cargoInvoiceItemPages } from "../src/testing/captures/cargo-invoices.ts";
import { financeWindows } from "../src/testing/captures/finance.ts";
import { financeByPaymentOrderPages } from "../src/testing/captures/finance-by-payment-order.ts";
import { paymentOrderPages } from "../src/testing/captures/payment-orders.ts";
import { createFakeTrendyol, type FakeTrendyol } from "../src/testing.ts";

// Sanitized captures of real responses (scripts/capture-fixtures.mjs), served by the fake Trendyol and read
// through the real methods.

let fake: FakeTrendyol;
let client: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol();
  client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
});

afterEach(() => {
  fake.assertDone();
});

/** A fake whose clock starts at `start` (a day after the captured window, inside the lookback limits). */
function connect(start?: number) {
  const fake = createFakeTrendyol(start === undefined ? {} : { clock: { start } });
  const client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
  return { fake, client };
}

const rows = (pages: { content?: unknown[] | null | undefined }[]) =>
  pages.reduce((n, p) => n + (p.content?.length ?? 0), 0);

describe("captured payment orders", () => {
  const [capture] = paymentOrderPages;

  it("parses every captured page and keeps every order", async () => {
    const pages = capture?.pages ?? [];
    const ids: string[] = [];
    for await (const { page } of client.finance.iteratePaymentOrders({ size: 10 })) {
      ids.push(...page.content.map((o) => o.id));
      for (const order of page.content) expect(order.status).toBe("PAID");
    }
    expect(ids).toHaveLength(rows(pages));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("captured finance by payment order", () => {
  const captures = financeByPaymentOrderPages;
  const orderIds = new Set(
    (paymentOrderPages[0]?.pages ?? []).flatMap((p) => (p.content ?? []).map((o) => String(o.id))),
  );

  it.each(["Sale", "DeductionInvoices", "PlatformServiceFee"])(
    "parses every windowless %s page and keeps the join to the payment order",
    async (variant) => {
      const selected = captures.filter((c) => c.variant === variant);
      expect(selected.length).toBeGreaterThan(0);
      const { finance } = client;
      for (const { parentId, pages } of selected) {
        const query =
          variant === "PlatformServiceFee"
            ? {
                transactionType: "DeductionInvoices" as const,
                transactionSubType: "PlatformServiceFee" as const,
                paymentOrderId: String(parentId),
              }
            : { transactionType: variant as never, paymentOrderId: parentId };
        const iterate =
          variant === "Sale"
            ? finance.iterateSettlements(query as never, { size: 500 })
            : finance.iterateOtherFinancials(query as never, { size: 500 });
        let count = 0;
        for await (const { page } of iterate) {
          count += page.content.length;
          for (const row of page.content) expect(row.paymentOrderId).toBe(String(parentId));
        }
        expect(count).toBe(rows(pages));
        expect(orderIds.has(String(parentId))).toBe(true);
      }
    },
  );
});

describe("captured finance", () => {
  const byType = financeWindows;

  it.each(Object.keys(byType))("parses every captured %s page", async (type) => {
    const settlement = type === "Sale" || type === "Return";
    let total = 0;
    for (const { params } of byType[type] ?? []) {
      const { fake, client } = connect(Number(params.endDate) + DAY_MS);
      const query = {
        transactionType: type,
        startDate: Number(params.startDate),
        endDate: Number(params.endDate),
        size: Number(params.size),
      };
      const iterate = settlement
        ? client.finance.iterateSettlements(query as never, { size: query.size })
        : client.finance.iterateOtherFinancials(query as never, { size: query.size });
      for await (const { page } of iterate) total += page.content.length;
      fake.assertDone();
    }
    expect(total).toBe((byType[type] ?? []).reduce((n, w) => n + rows(w.pages), 0));
  });
});

describe("captured cargo invoices", () => {
  it("parses every captured invoice", async () => {
    const { fake, client } = connect();
    for (const { parentId, pages } of cargoInvoiceItemPages) {
      let count = 0;
      for await (const { page } of client.finance.iterateCargoInvoiceItems(String(parentId))) {
        count += page.content.length;
      }
      expect(count).toBe(rows(pages));
    }
    fake.assertDone();
  });
});
