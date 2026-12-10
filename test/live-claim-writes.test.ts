import { describe, expect, it } from "vitest";
import { TrendyolApiError, TrendyolClient } from "../src/index.ts";
import { claimWriteResults } from "../src/testing/captures/claim-write-results.ts";

// Observed stage answers (src/testing/captures/claim-write-results.ts) replayed through the real methods.

function clientAnswering(status: number, body: unknown) {
  return new TrendyolClient({
    sellerId: 1111,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    fetch: async () =>
      new Response(body === null ? "" : JSON.stringify({ timestamp: 1, ...(body as object) }), {
        status,
      }),
  });
}

describe("observed claim write answers", () => {
  it("resolves on 200 and throws a typed error with the status otherwise", async () => {
    expect(claimWriteResults.length).toBeGreaterThan(0);
    for (const { call, status, body } of claimWriteResults) {
      const client = clientAnswering(status, body);
      const outcome = call.startsWith("approve")
        ? client.claims.approveClaimLineItems("c", ["i"])
        : client.claims.createClaimIssue("c", {
            claimIssueReasonId: 451,
            claimItemIds: ["i"],
            description: "d",
          });
      if (status === 200) {
        await expect(outcome).resolves.toBeUndefined();
      } else {
        const error = await outcome.catch((e: unknown) => e);
        expect(error).toBeInstanceOf(TrendyolApiError);
        expect((error as TrendyolApiError).status).toBe(status);
        expect((error as Error).message).not.toContain("Request Failed");
      }
    }
  });
});
