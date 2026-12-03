import { describe, expect, it } from "vitest";
import {
  ANSWER_MAX_LENGTH,
  ANSWER_MIN_LENGTH,
  TrendyolApiError,
  TrendyolClient,
  TrendyolMalformedResponseError,
  TrendyolRequestError,
} from "../src/index.ts";
import { createRecordingFetch } from "../src/testing.ts";
import {
  answerAcceptedObject,
  answerAcceptedText,
  answeredQuestion,
  createdClaim,
  createdClaimNumericTracking,
  question,
  questionPage,
  rejectedQuestion,
} from "./fixtures/claim-questions.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function make(
  respond?: Parameters<typeof createRecordingFetch>[0],
  options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {},
) {
  const recorder = createRecordingFetch(respond);
  const sleeps: number[] = [];
  let clock = 0;
  const client = new TrendyolClient({
    sellerId: 12345,
    apiKey: "key",
    apiSecret: "secret",
    fetch: recorder.fetch,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    now: () => clock,
    random: () => 0,
    ...options,
  });
  return { client, sleeps, ...recorder };
}

const claimInput = {
  orderNumber: "ORD-1",
  claimItems: [{ barcode: "A-1", quantity: 1, reasonId: 401 }],
};

describe("claims.createClaim", () => {
  it("posts the documented body and returns the ids as strings", async () => {
    const { client, requests } = make(() => json(createdClaimNumericTracking));
    const input = {
      ...claimInput,
      claimItems: [{ barcode: "A-1", quantity: 2, reasonId: 401, customerNote: "note" }],
      customerId: 5,
      excludeListing: true,
      forcePackageCreation: false,
      shipmentCompanyId: 4,
    };
    await expect(client.claims.createClaim(input)).resolves.toEqual({
      ...createdClaim,
      cargoTrackingNumber: "7330000000",
    });
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: "https://apigw.trendyol.com/integration/order/sellers/12345/claims/create",
      body: JSON.stringify(input),
    });
  });

  it("omits optional fields that are not set", async () => {
    const { client, requests } = make(() => json(createdClaim));
    await client.claims.createClaim({ ...claimInput, claimItems: [...claimInput.claimItems] });
    expect(requests[0]?.body).toBe(JSON.stringify(claimInput));
  });

  it("rejects invalid input before sending anything", async () => {
    const { client, requests } = make(() => json(createdClaim));
    const bad: unknown[] = [
      null,
      { ...claimInput, orderNumber: " " },
      { ...claimInput, claimItems: [] },
      { ...claimInput, claimItems: [{ barcode: "", quantity: 1, reasonId: 401 }] },
      { ...claimInput, claimItems: [{ barcode: "A", quantity: 0, reasonId: 401 }] },
      { ...claimInput, claimItems: [{ barcode: "A", quantity: 1.5, reasonId: 401 }] },
      { ...claimInput, claimItems: [{ barcode: "A", quantity: 1, reasonId: "401" }] },
      {
        ...claimInput,
        claimItems: [{ barcode: "A", quantity: 1, reasonId: 401, customerNote: 1 }],
      },
      { ...claimInput, customerId: "5" },
      { ...claimInput, excludeListing: "yes" },
      { ...claimInput, shipmentCompanyId: 1.5 },
    ];
    for (const input of bad) {
      await expect(client.claims.createClaim(input as never)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(0);
  });

  it("parses leniently and throws on an unusable body", async () => {
    const lenient = make(() => json({ claimId: 7, claimItemIds: null, extra: true }));
    await expect(lenient.client.claims.createClaim(claimInput)).resolves.toEqual({
      claimId: "7",
      cargoTrackingNumber: undefined,
      claimItemIds: [],
    });
    const bad = make(() => json("oops"));
    await expect(bad.client.claims.createClaim(claimInput)).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });

  it("does not retry a 5xx and keeps the body out of the error", async () => {
    const { client, requests } = make(() => json({ exception: "Request Failed" }, 500));
    const error = await client.claims
      .createClaim({
        ...claimInput,
        claimItems: [{ barcode: "A-1", quantity: 1, reasonId: 401, customerNote: "Private note" }],
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect(requests).toHaveLength(1);
    expect(JSON.stringify(error)).not.toContain("Private note");
    expect(JSON.stringify(error)).not.toContain("ORD-1");
  });
});

describe("claims.approveClaimLineItems", () => {
  it("puts the id list to the approve path, paced by claims-approve", async () => {
    const { client, requests, sleeps } = make(() => new Response("", { status: 200 }), {
      pacing: { groups: { "claims-approve": { limit: 1 } } },
    });
    await expect(client.claims.approveClaimLineItems("c-1", ["i-1", 2])).resolves.toBeUndefined();
    await client.claims.approveClaimLineItems("c-1", ["i-3"], { k: "v" });
    expect(requests[0]).toMatchObject({
      method: "PUT",
      url: "https://apigw.trendyol.com/integration/order/sellers/12345/claims/c-1/items/approve",
      body: '{"claimLineItemIdList":["i-1","2"],"params":{}}',
    });
    expect(requests[1]?.body).toBe('{"claimLineItemIdList":["i-3"],"params":{"k":"v"}}');
    expect(sleeps).toEqual([60_000]);
  });

  it("is limited to 5 per minute by default", async () => {
    const { client, sleeps } = make(() => new Response("", { status: 200 }));
    for (let i = 0; i < 6; i++) await client.claims.approveClaimLineItems("c", ["i"]);
    expect(sleeps).toEqual([60_000]);
  });

  it("rejects invalid input and path escapes before sending", async () => {
    const { client, requests } = make();
    const calls = [
      () => client.claims.approveClaimLineItems("", ["i"]),
      () => client.claims.approveClaimLineItems("..", ["i"]),
      () => client.claims.approveClaimLineItems("c", []),
      () => client.claims.approveClaimLineItems("c", [""]),
      () => client.claims.approveClaimLineItems("c", "i" as never),
      () => client.claims.approveClaimLineItems("c", ["i"], { k: 1 } as never),
    ];
    for (const call of calls) await expect(call()).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(0);
  });

  it("encodes the claim id as one path segment", async () => {
    const { client, requests } = make();
    await client.claims.approveClaimLineItems("a/b?c", ["i"]);
    expect(requests[0]?.url).toContain("/claims/a%2Fb%3Fc/items/approve");
  });

  it("surfaces an API error without the request ids in the message", async () => {
    const { client } = make(() => json({}, 400));
    const error = await client.claims.approveClaimLineItems("c", ["secret-item"]).catch((e) => e);
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect(error.status).toBe(400);
    expect(error.message).not.toContain("secret-item");
  });
});

describe("claims.createClaimIssue", () => {
  const base = { claimIssueReasonId: 1651, claimItemIds: ["i-1", "i-2"], description: "Sample" };

  it("posts multipart form fields, never query parameters", async () => {
    const { client, requests } = make(() => new Response("", { status: 200 }));
    const file = new File([new Uint8Array([1, 2, 3])], "proof.pdf", { type: "application/pdf" });
    await expect(client.claims.createClaimIssue("c-1", { ...base, files: [file] })).resolves.toBe(
      undefined,
    );
    const request = requests[0];
    expect(request).toMatchObject({
      method: "POST",
      url: "https://apigw.trendyol.com/integration/order/sellers/12345/claims/c-1/issue",
    });
    expect(request?.headers["content-type"]).toBeUndefined();
    const form = request?.body as FormData;
    expect(form.get("claimIssueReasonId")).toBe("1651");
    expect(form.get("claimItemIdList")).toBe("i-1,i-2");
    expect(form.get("description")).toBe("Sample");
    expect((form.get("files") as File).name).toBe("proof.pdf");
  });

  it("works without files and accepts exactly 500 characters and a 5 MB file", async () => {
    const { client, requests } = make(() => new Response("", { status: 200 }));
    await client.claims.createClaimIssue("c", { ...base, description: "x".repeat(500) });
    const big = new File([new Uint8Array(5 * 1024 * 1024)], "big.bin");
    await client.claims.createClaimIssue("c", { ...base, files: [big] });
    expect((requests[0]?.body as FormData | undefined)?.has("files")).toBe(false);
    expect(requests).toHaveLength(2);
  });

  it("rejects invalid input before sending anything", async () => {
    const { client, requests } = make();
    const tooBig = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.bin");
    const bad: unknown[] = [
      { ...base, description: "" },
      { ...base, description: "x".repeat(501) },
      { ...base, claimItemIds: [] },
      { ...base, claimItemIds: ["a,b"] },
      { ...base, claimIssueReasonId: "1651" },
      { ...base, files: [tooBig] },
      { ...base, files: ["not a file"] },
    ];
    for (const input of bad) {
      await expect(client.claims.createClaimIssue("c", input as never)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    await expect(client.claims.createClaimIssue("..", base)).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
  });

  it("is paced by claims-issue and does not leak the description into errors", async () => {
    const { client, sleeps } = make(() => json({ exception: "Request Failed" }, 409));
    const error = await client.claims
      .createClaimIssue("c", { ...base, description: "Private text" })
      .catch((e) => e);
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect(JSON.stringify(error)).not.toContain("Private text");
    expect(String(error.url)).not.toContain("Private");
    for (let i = 0; i < 5; i++) await client.claims.createClaimIssue("c", base).catch(() => {});
    expect(sleeps).toEqual([60_000]);
  });
});

describe("questions.getQuestions", () => {
  it("sends the filters and returns lenient pages without personal fields", async () => {
    const { client, requests } = make(() =>
      json(questionPage([question(), answeredQuestion, rejectedQuestion])),
    );
    const page = await client.questions.getQuestions(
      {
        barcode: "A-1",
        startDate: 1,
        endDate: 2,
        status: "WAITING_FOR_ANSWER",
        orderByField: "CreatedDate",
        orderByDirection: "ASC",
      },
      { page: 1, size: 200 },
    );
    const url = new URL(requests[0]?.url ?? "");
    expect(url.pathname).toBe("/integration/qna/sellers/12345/questions/filter");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      barcode: "A-1",
      startDate: "1",
      endDate: "2",
      status: "WAITING_FOR_ANSWER",
      orderByField: "CreatedDate",
      orderByDirection: "ASC",
      page: "1",
      size: "200",
    });
    expect(page.content.map((q) => q.status)).toEqual([
      "WAITING_FOR_ANSWER",
      "ANSWERED",
      "REJECTED",
    ]);
    expect(page.content[1]?.answer?.text).toBe("Sample answer text");
    expect(page.content[2]?.rejectedAnswer?.text).toBe("Sample rejected text");
    const serialized = JSON.stringify(page);
    expect(serialized).not.toContain("userName");
    expect(serialized).not.toContain("customerId");
    expect(serialized).not.toContain("A*** B***");
  });

  it("keeps unknown statuses and tolerates null and missing fields", async () => {
    const { client } = make(() =>
      json({ content: [{ id: "x1", status: "UNANSWERED", answer: null, text: null }] }),
    );
    const page = await client.questions.getQuestions({}, { page: 0, size: 10 });
    expect(page.content[0]).toMatchObject({ id: "x1", status: "UNANSWERED" });
    expect(page.content[0]?.answer).toBeUndefined();
  });

  it("treats null content as an empty page", async () => {
    const { client } = make(() => json({ content: null, totalElements: 0 }));
    await expect(client.questions.getQuestions({}, { page: 0, size: 10 })).resolves.toMatchObject({
      content: [],
    });
  });

  it("validates before sending", async () => {
    const { client, requests } = make();
    const bad: [Parameters<typeof client.questions.getQuestions>[0], number][] = [
      [{ barcode: "" }, 10],
      [{ status: " " }, 10],
      [{ startDate: 1.5 }, 10],
      [{ startDate: 5, endDate: 4 }, 10],
      [{}, 201],
      [{}, 0],
    ];
    for (const [query, size] of bad) {
      await expect(client.questions.getQuestions(query, { page: 0, size })).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(0);
  });

  it("throws on a body that is not a page", async () => {
    const { client } = make(() => json({ content: "nope" }));
    await expect(client.questions.getQuestions({}, { page: 0, size: 10 })).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });

  it("iterates every page", async () => {
    const pages = [
      questionPage([question({ id: 1 }), question({ id: 2 })], { page: 0, size: 2, totalPages: 2 }),
      questionPage([question({ id: 3 })], { page: 1, size: 2, totalPages: 2 }),
    ];
    const { client } = make((_, i) => json(pages[i]));
    const ids: string[] = [];
    for await (const { page } of client.questions.iterateQuestions({}, { size: 2 })) {
      ids.push(...page.content.map((q) => q.id));
    }
    expect(ids).toEqual(["1", "2", "3"]);
  });
});

describe("questions.getQuestionById", () => {
  it("reads one question", async () => {
    const { client, requests } = make(() => json(answeredQuestion));
    const result = await client.questions.getQuestionById(1002);
    expect(requests[0]?.url).toBe(
      "https://apigw.trendyol.com/integration/qna/sellers/12345/questions/1002",
    );
    expect(result).toMatchObject({ id: "1002", status: "ANSWERED" });
  });

  it("rejects ids that are not numeric, and malformed bodies", async () => {
    const { client, requests } = make(() => json([]));
    for (const id of ["", "..", "1/2", "abc"]) {
      await expect(client.questions.getQuestionById(id)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(0);
    await expect(client.questions.getQuestionById(1)).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });
});

describe("questions.answerQuestion", () => {
  it("posts the text, whatever the 200 body is", async () => {
    for (const body of [answerAcceptedObject, answerAcceptedText]) {
      const { client, requests } = make(() => json(body));
      await expect(
        client.questions.answerQuestion(1001, "Sample answer."),
      ).resolves.toBeUndefined();
      expect(requests[0]).toMatchObject({
        method: "POST",
        url: "https://apigw.trendyol.com/integration/qna/sellers/12345/questions/1001/answers",
        body: '{"text":"Sample answer."}',
      });
    }
  });

  it("accepts exactly 10 and 2000 characters and rejects 9 and 2001", async () => {
    const { client, requests } = make();
    await client.questions.answerQuestion(1, "x".repeat(ANSWER_MIN_LENGTH));
    await client.questions.answerQuestion(1, "x".repeat(ANSWER_MAX_LENGTH));
    expect(requests).toHaveLength(2);
    for (const length of [ANSWER_MIN_LENGTH - 1, ANSWER_MAX_LENGTH + 1]) {
      await expect(client.questions.answerQuestion(1, "x".repeat(length))).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    await expect(client.questions.answerQuestion(1, 5 as never)).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(2);
  });

  it("never puts the answer text or the question id of a bad call into the error", async () => {
    const { client } = make();
    const error = await client.questions.answerQuestion(1, "short").catch((e) => e);
    expect(error).toBeInstanceOf(TrendyolRequestError);
    expect(error.message).not.toContain("short");
    const api = make(() => json({ exception: "Request Failed" }, 400));
    const failure = await api.client.questions
      .answerQuestion(1, "Private answer text")
      .catch((e) => e);
    expect(failure).toBeInstanceOf(TrendyolApiError);
    expect(JSON.stringify(failure)).not.toContain("Private answer text");
  });

  it("rejects bad ids before sending and is not retried on 5xx", async () => {
    const { client, requests } = make(() => json({}, 500));
    await expect(client.questions.answerQuestion("..", "Sample answer.")).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    await expect(client.questions.answerQuestion("x", "Sample answer.")).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
    await expect(client.questions.answerQuestion(1, "Sample answer.")).rejects.toBeInstanceOf(
      TrendyolApiError,
    );
    expect(requests).toHaveLength(1);
  });

  it("is paced by the qna-answer group", async () => {
    const { client, sleeps } = make(undefined, {
      pacing: { groups: { "qna-answer": { limit: 1 } } },
    });
    await client.questions.answerQuestion(1, "Sample answer.");
    await client.questions.answerQuestion(2, "Sample answer.");
    expect(sleeps).toEqual([60_000]);
  });
});
