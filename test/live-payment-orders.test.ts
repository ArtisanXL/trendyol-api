import { describe, expect, it } from "vitest";
import { TrendyolClient } from "../src/index.ts";
import { financeByPaymentOrderPages } from "./fixtures/live/finance-by-payment-order.ts";
import { paymentOrderPages } from "./fixtures/live/payment-orders.ts";

// Sanitized captures of real responses (scripts/capture-fixtures.mjs), replayed through the real methods.

interface Pages {
  pages: { content?: { paymentOrderId?: unknown }[] | null }[];
}

function clientServing(pages: unknown[]) {
  const queue = [...pages];
  return new TrendyolClient({
    sellerId: 1111,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    fetch: async () => {
      const next = queue.shift();
      if (next === undefined) throw new Error("fake fetch ran out of captured pages");
      return new Response(JSON.stringify(next));
    },
  });
}

const rows = (pages: Pages["pages"]) => pages.reduce((n, p) => n + (p.content?.length ?? 0), 0);

describe("captured payment orders", () => {
  const [capture] = paymentOrderPages as unknown as Pages[];

  it("parses every captured page and keeps every order", async () => {
    const pages = (capture as Pages).pages;
    const ids: string[] = [];
    for await (const { page } of clientServing(pages).finance.iteratePaymentOrders({ size: 10 })) {
      ids.push(...page.content.map((o) => o.id));
      for (const order of page.content) expect(order.status).toBe("PAID");
    }
    expect(ids).toHaveLength(rows(pages));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("captured finance by payment order", () => {
  const captures = financeByPaymentOrderPages as unknown as (Pages & {
    parentId: string;
    variant: string;
  })[];
  const orderIds = new Set(
    ((paymentOrderPages as unknown as Pages[])[0] as Pages).pages.flatMap((p) =>
      (p.content ?? []).map((o) => String((o as { id?: unknown }).id)),
    ),
  );

  it.each(["Sale", "DeductionInvoices", "PlatformServiceFee"])(
    "parses every windowless %s page and keeps the join to the payment order",
    async (variant) => {
      const selected = captures.filter((c) => c.variant === variant);
      expect(selected.length).toBeGreaterThan(0);
      for (const { parentId, pages } of selected) {
        const { finance } = clientServing(pages);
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
