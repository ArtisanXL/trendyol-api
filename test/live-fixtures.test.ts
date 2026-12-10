import { describe, expect, it } from "vitest";
import { DAY_MS, TrendyolClient } from "../src/index.ts";
import { cargoInvoiceItemPages } from "../src/testing/captures/cargo-invoices.ts";
import { claimWindows } from "../src/testing/captures/claims.ts";
import { financeWindows } from "../src/testing/captures/finance.ts";
import { orderStreamWindows } from "../src/testing/captures/orders-stream.ts";
import { createFakeTrendyol } from "../src/testing.ts";

// Sanitized captures of real responses (scripts/capture-fixtures.mjs), served by the fake Trendyol. They
// prove the schemas accept what Trendyol really sends, including nulls, undocumented fields and unlisted
// statuses.

/** A fake whose clock starts at `start` (a day after the captured window, inside the lookback limits). */
function connect(start?: number) {
  const fake = createFakeTrendyol(start === undefined ? {} : { clock: { start } });
  const client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
  return { fake, client };
}

const rows = (pages: { content?: unknown[] | null | undefined }[]) =>
  pages.reduce((n, p) => n + (p.content?.length ?? 0), 0);

describe("captured order stream", () => {
  const windows = orderStreamWindows;

  it("parses every captured page and keeps every package", async () => {
    let packages = 0;
    for (const { params, pages } of windows) {
      const { fake, client } = connect(Number(params.lastModifiedEndDate) + DAY_MS);
      const query = {
        lastModifiedStartDate: Number(params.lastModifiedStartDate),
        lastModifiedEndDate: Number(params.lastModifiedEndDate),
      };
      let count = 0;
      for await (const { page } of client.orders.iteratePackagesStream(query)) {
        count += page.content.length;
        for (const pkg of page.content) {
          expect(pkg.lines.length).toBeGreaterThan(0);
          expect(pkg.status).toEqual(expect.any(String));
        }
      }
      expect(count).toBe(rows(pages));
      packages += count;
      fake.assertDone();
    }
    expect(packages).toBeGreaterThan(0);
  });
});

describe("captured claims", () => {
  it("parses every captured page, including empty ones with null content", async () => {
    const windows = claimWindows;
    let claims = 0;
    for (const { params } of windows) {
      const { fake, client } = connect(Number(params.endDate) + DAY_MS);
      for await (const { page } of client.claims.iterateClaims({
        startDate: Number(params.startDate),
        endDate: Number(params.endDate),
      })) {
        claims += page.content.length;
      }
      fake.assertDone();
    }
    expect(claims).toBe(windows.reduce((n, w) => n + rows(w.pages), 0));
  });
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
