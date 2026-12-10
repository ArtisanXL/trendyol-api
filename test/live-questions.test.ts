import { describe, expect, it } from "vitest";
import { TrendyolClient } from "../src/index.ts";
import { createClaimCapture } from "../src/testing/captures/claim-create.ts";
import { questionByIdCapture, questionPageCaptures } from "../src/testing/captures/questions.ts";

// Sanitized stage captures (see the header of the fixture), replayed through the real methods.

function clientServing(body: unknown) {
  return new TrendyolClient({
    sellerId: 1111,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    fetch: async () => new Response(JSON.stringify(body), { status: 200 }),
  });
}

describe("captured questions", () => {
  it("parses every captured page without personal fields", async () => {
    expect(questionPageCaptures.length).toBeGreaterThan(0);
    for (const { params, pages } of questionPageCaptures) {
      const page = await clientServing(pages[0]).questions.getQuestions(
        { status: params.status },
        { page: params.page, size: params.size },
      );
      expect(page.content.length).toBeGreaterThan(0);
      for (const q of page.content) expect(q.status).toBe(params.status);
      const serialized = JSON.stringify(page);
      expect(serialized).not.toContain("userName");
      expect(serialized).not.toContain("customerId");
    }
  });

  it("keeps the answer of an answered question and the undocumented UNANSWERED status", async () => {
    const answered = questionPageCaptures.find((c) => c.params.status === "ANSWERED");
    const page = await clientServing(answered?.pages[0]).questions.getQuestions(
      {},
      { page: 0, size: 3 },
    );
    expect(page.content.every((q) => q.answer !== undefined)).toBe(true);
    expect(questionPageCaptures.some((c) => c.params.status === "UNANSWERED")).toBe(true);
  });

  it("parses a single question", async () => {
    const q = await clientServing(questionByIdCapture.pages[0]).questions.getQuestionById(
      questionByIdCapture.params.id,
    );
    expect(q.id).toBe(String(questionByIdCapture.params.id));
  });

  it("parses the captured createClaim answer", async () => {
    const result = await clientServing(createClaimCapture).claims.createClaim({
      orderNumber: "1",
      claimItems: [{ barcode: "b", quantity: 1, reasonId: 401 }],
    });
    expect(result).toEqual(createClaimCapture);
  });
});
