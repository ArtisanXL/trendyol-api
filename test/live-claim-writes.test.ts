import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TrendyolApiError, TrendyolClient } from "../src/index.ts";
import { claimWriteResults } from "../src/testing/captures/claim-write-results.ts";
import { createFakeTrendyol, type FakeTrendyol, status } from "../src/testing.ts";

// Observed stage answers (src/testing/captures/claim-write-results.ts) replayed through the real methods.

const APPROVE = "PUT /order/sellers/{sellerId}/claims/{claimId}/items/approve";
const ISSUE = "POST /order/sellers/{sellerId}/claims/{claimId}/issue";

let fake: FakeTrendyol;
let client: TrendyolClient;

beforeEach(() => {
  fake = createFakeTrendyol();
  client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
});

afterEach(() => {
  fake.assertDone();
});

describe("observed claim write answers", () => {
  it("resolves on 200 and throws a typed error with the status otherwise", async () => {
    expect(claimWriteResults.length).toBeGreaterThan(0);
    for (const { call, status: code, body } of claimWriteResults) {
      const approve = call.startsWith("approve");
      fake.script(
        approve ? APPROVE : ISSUE,
        status(code, body === null ? undefined : { timestamp: 1, ...body }),
      );
      const outcome = approve
        ? client.claims.approveClaimLineItems("c", ["i"])
        : client.claims.createClaimIssue("c", {
            claimIssueReasonId: 451,
            claimItemIds: ["i"],
            description: "d",
          });
      if (code === 200) {
        await expect(outcome).resolves.toBeUndefined();
      } else {
        const error = await outcome.catch((e: unknown) => e);
        expect(error).toBeInstanceOf(TrendyolApiError);
        expect((error as TrendyolApiError).status).toBe(code);
        expect((error as Error).message).not.toContain("Request Failed");
      }
    }
    expect(fake.requests).toHaveLength(claimWriteResults.length);
  });
});
