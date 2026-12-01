import { describe, expect, it } from "vitest";
import { TrendyolClient } from "../src/index.ts";
import { claimIssueReasonCaptures } from "./fixtures/live/claim-issue-reasons.ts";
import { claimItemAuditCaptures } from "./fixtures/live/claim-item-audits.ts";
import { compensationTicketWindows } from "./fixtures/live/compensation-tickets.ts";

// Sanitized captures of real responses (scripts/capture-fixtures.mjs), replayed through the real methods.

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

describe("captured claim issue reasons", () => {
  it("parses the reference list", async () => {
    const [{ pages }] = claimIssueReasonCaptures as unknown as [{ pages: unknown[][] }];
    const reasons = await clientServing(pages).claims.getClaimIssueReasons();
    expect(reasons).toHaveLength((pages[0] as unknown[]).length);
    expect(reasons.length).toBeGreaterThan(0);
    for (const reason of reasons) {
      expect(reason.id).toMatch(/^\d+$/);
      expect(reason.name).toEqual(expect.any(String));
    }
  });
});

describe("captured claim item audits", () => {
  const captures = claimItemAuditCaptures as unknown as { parentId: string; pages: unknown[][] }[];

  it("parses every captured trail without actor data", async () => {
    expect(captures.length).toBeGreaterThan(0);
    for (const { parentId, pages } of captures) {
      const audits = await clientServing(pages).claims.getClaimItemAudits(parentId);
      expect(audits).toHaveLength((pages[0] as unknown[]).length);
      for (const audit of audits) {
        expect(audit.claimItemId).toBe(parentId);
        expect(audit.newStatus).toEqual(expect.any(String));
      }
      expect(JSON.stringify(audits)).not.toContain("executor");
    }
  });
});

describe("captured compensation tickets", () => {
  it("parses every captured page, including empty ones", async () => {
    const windows = compensationTicketWindows as unknown as {
      params: { startDate: number; endDate: number };
      pages: { data: unknown[] | null }[];
    }[];
    expect(windows.length).toBeGreaterThan(0);
    for (const { params, pages } of windows) {
      let count = 0;
      const client = clientServing(pages);
      for await (const { page } of client.claims.iterateCompensationTickets({
        startDate: params.startDate,
        endDate: params.endDate,
      })) {
        count += page.content.length;
      }
      expect(count).toBe(pages.reduce((n, p) => n + (p.data?.length ?? 0), 0));
    }
  });
});
