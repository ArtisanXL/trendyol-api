import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TrendyolClient } from "../src/index.ts";
import { createClaimCapture } from "../src/testing/captures/claim-create.ts";
import { questionByIdCapture, questionPageCaptures } from "../src/testing/captures/questions.ts";
import { createFakeTrendyol, type FakeTrendyol, jsonResponse } from "../src/testing.ts";

// Sanitized stage captures (see the header of each capture file), served by the fake Trendyol and read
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

describe("captured questions", () => {
  it("parses every captured page without personal fields", async () => {
    expect(questionPageCaptures.length).toBeGreaterThan(0);
    for (const { params } of questionPageCaptures) {
      const page = await client.questions.getQuestions(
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
    expect(answered).toBeDefined();
    const page = await client.questions.getQuestions({ status: "ANSWERED" }, { page: 0, size: 3 });
    expect(page.content.every((q) => q.answer !== undefined)).toBe(true);
    expect(questionPageCaptures.some((c) => c.params.status === "UNANSWERED")).toBe(true);
  });

  it("parses a single question", async () => {
    const q = await client.questions.getQuestionById(questionByIdCapture.params.id);
    expect(q.id).toBe(String(questionByIdCapture.params.id));
  });

  it("parses the captured createClaim answer", async () => {
    fake.script("POST /order/sellers/{sellerId}/claims/create", jsonResponse(createClaimCapture));
    const result = await client.claims.createClaim({
      orderNumber: "1",
      claimItems: [{ barcode: "b", quantity: 1, reasonId: 401 }],
    });
    expect(result).toEqual(createClaimCapture);
  });
});
