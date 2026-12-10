import { describe, expect, it } from "vitest";
import { TrendyolClient } from "../src/index.ts";
import { createFakeTrendyol } from "../src/testing.ts";

const ANSWER = "POST /qna/sellers/{sellerId}/questions/{id}/answers";
const APPROVE = "PUT /order/sellers/{sellerId}/claims/{claimId}/items/approve";

describe("concurrent callers sharing a pacing window", () => {
  it("lets 2 of 5 concurrent calls through per 1000 ms window and resolves them all", async () => {
    const fake = createFakeTrendyol();
    const client = new TrendyolClient({
      ...fake.clientOptions(),
      pacing: { groups: { "qna-answer": { limit: 2, windowMs: 1_000 } } },
    });
    const start = fake.clock.now();

    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((id) => client.questions.answerQuestion(id, "x".repeat(10))),
    );

    expect(results).toHaveLength(5);
    const stamps = fake.requests.map((request) => request.at - start);
    expect(stamps).toEqual([0, 0, 1_000, 1_000, 2_000]);
    for (const from of stamps) {
      const inWindow = stamps.filter((at) => at >= from && at < from + 1_000);
      expect(inWindow.length).toBeLessThanOrEqual(2);
    }
    expect(fake.requests.every((request) => request.route === ANSWER)).toBe(true);
    fake.assertDone();
  });

  it("does not delay concurrent calls of one group behind another group's window", async () => {
    const fake = createFakeTrendyol();
    const client = new TrendyolClient({
      ...fake.clientOptions(),
      pacing: {
        groups: {
          "qna-answer": { limit: 1, windowMs: 1_000 },
          "claims-approve": { limit: 1, windowMs: 1_000 },
        },
      },
    });
    const start = fake.clock.now();

    await Promise.all([
      client.questions.answerQuestion(1, "x".repeat(10)),
      client.questions.answerQuestion(2, "x".repeat(10)),
      client.claims.approveClaimLineItems("c-1", ["i-1"]),
      client.claims.approveClaimLineItems("c-2", ["i-2"]),
    ]);

    const stampsOf = (route: string) =>
      fake.requests.filter((request) => request.route === route).map((r) => r.at - start);
    // Each group paces only its own calls: one shared window would have spread them over 3000 ms.
    expect(stampsOf(ANSWER)).toEqual([0, 1_000]);
    expect(stampsOf(APPROVE)).toEqual([0, 1_000]);
    fake.assertDone();
  });
});
