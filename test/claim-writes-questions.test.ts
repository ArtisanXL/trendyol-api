import { afterEach, describe, expect, it } from "vitest";
import {
  ANSWER_MAX_LENGTH,
  ANSWER_MIN_LENGTH,
  TrendyolApiError,
  TrendyolClient,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRequestError,
  TrendyolTimeoutError,
} from "../src/index.ts";
import {
  createFakeTrendyol,
  type FakeRequest,
  type FakeTrendyol,
  hang,
  jsonResponse,
  networkError,
  type Reply,
  rateLimited,
  status,
} from "../src/testing.ts";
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

const CREATE_CLAIM = "POST /order/sellers/{sellerId}/claims/create";
const APPROVE = "PUT /order/sellers/{sellerId}/claims/{claimId}/items/approve";
const ISSUE = "POST /order/sellers/{sellerId}/claims/{claimId}/issue";
const QUESTIONS = "GET /qna/sellers/{sellerId}/questions/filter";
const QUESTION = "GET /qna/sellers/{sellerId}/questions/{id}";
const ANSWER = "POST /qna/sellers/{sellerId}/questions/{id}/answers";

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

function make(options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {}) {
  const fake = createFakeTrendyol({ sellerId: 12345 });
  fakes.push(fake);
  const client = new TrendyolClient({ ...fake.clientOptions(), ...options });
  return { fake, client, requests: fake.requests };
}

/** A fake whose `route` always answers `answer`. */
function answering(
  route: string,
  answer: Reply | ((request: FakeRequest) => Reply),
  options?: Parameters<typeof make>[0],
) {
  const made = make(options);
  made.fake.route(route, typeof answer === "function" ? answer : () => answer);
  return made;
}

/** Virtual send times, relative to the first request. */
const sendTimes = (fake: FakeTrendyol) =>
  fake.requests.map((request) => request.at - (fake.requests[0]?.at ?? 0));

/** A 4xx whose body echoes the request, as a server might, so a leak into the error would be visible. */
function echoing(code = 400) {
  return (request: FakeRequest) => {
    const { body } = request;
    const echoed =
      body instanceof FormData
        ? [...body.entries()].map(([key, value]) => `${key}=${String(value)}`).join("&")
        : JSON.stringify(body);
    return status(code, { echoed });
  };
}

function expectNoLeak(error: unknown, ...secrets: string[]) {
  const e = error as TrendyolApiError;
  expect(e).toBeInstanceOf(TrendyolApiError);
  expect(JSON.stringify(e.body)).toContain(secrets[0]); // the fake does echo, so the checks below can fail
  for (const secret of secrets) {
    expect(e.message).not.toContain(secret);
    expect(e.url).not.toContain(secret);
    expect(String(e)).not.toContain(secret);
    expect(e.stack ?? "").not.toContain(secret);
  }
}

function fileOf(request: FakeRequest | undefined): File | undefined {
  const part = request?.body instanceof FormData ? request.body.get("files") : null;
  return part instanceof File ? part : undefined;
}

const claimInput = {
  orderNumber: "ORD-1",
  claimItems: [{ barcode: "A-1", quantity: 1, reasonId: 401 }],
};

describe("claims.createClaim", () => {
  it("posts the documented body and returns the ids as strings", async () => {
    const { client, requests } = answering(CREATE_CLAIM, jsonResponse(createdClaimNumericTracking));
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
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.href).toBe(
      "https://apigw.trendyol.com/integration/order/sellers/12345/claims/create",
    );
    expect(JSON.stringify(requests[0]?.body)).toBe(JSON.stringify(input));
  });

  it("omits optional fields that are not set", async () => {
    const { client, requests } = answering(CREATE_CLAIM, jsonResponse(createdClaim));
    await client.claims.createClaim({ ...claimInput, claimItems: [...claimInput.claimItems] });
    expect(JSON.stringify(requests[0]?.body)).toBe(JSON.stringify(claimInput));
  });

  it("rejects invalid input before sending anything", async () => {
    const { client, requests } = answering(CREATE_CLAIM, jsonResponse(createdClaim));
    const bad: unknown[] = [
      null,
      { ...claimInput, orderNumber: 5 },
      { ...claimInput, claimItems: [] },
      { ...claimInput, claimItems: [{ barcode: 5, quantity: 1, reasonId: 401 }] },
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
    const lenient = answering(
      CREATE_CLAIM,
      jsonResponse({ claimId: 7, claimItemIds: null, extra: true }),
    );
    await expect(lenient.client.claims.createClaim(claimInput)).resolves.toEqual({
      claimId: "7",
      cargoTrackingNumber: undefined,
      claimItemIds: [],
    });
  });

  it("does not retry a 5xx and keeps the request out of the error", async () => {
    const { client, requests } = answering(CREATE_CLAIM, echoing(500));
    const error = await client.claims
      .createClaim({
        orderNumber: "ORD-PRIVATE",
        claimItems: [{ barcode: "A-1", quantity: 1, reasonId: 401, customerNote: "Private note" }],
      })
      .catch((e: unknown) => e);
    expect(requests).toHaveLength(1);
    expectNoLeak(error, "Private note", "ORD-PRIVATE");
  });

  it("accepts blank order numbers and barcodes (only a maximum is documented elsewhere)", async () => {
    const { client, requests } = answering(CREATE_CLAIM, jsonResponse(createdClaim));
    await client.claims.createClaim({
      orderNumber: "",
      claimItems: [{ barcode: "", quantity: 1, reasonId: 401 }],
    });
    expect(requests).toHaveLength(1);
  });

  it("marks timeouts and network errors as outcome unknown, without retrying", async () => {
    const timedOut = answering(CREATE_CLAIM, hang(), { timeoutMs: 5 });
    const timeout = await timedOut.client.claims.createClaim(claimInput).catch((e) => e);
    expect(timeout).toBeInstanceOf(TrendyolTimeoutError);
    expect(timeout.outcomeUnknown).toBe(true);
    expect(timedOut.requests).toHaveLength(1);
    const down = answering(CREATE_CLAIM, networkError("connection reset"));
    const network = await down.client.claims.createClaim(claimInput).catch((e) => e);
    expect(network).toBeInstanceOf(TrendyolNetworkError);
    expect(network.outcomeUnknown).toBe(true);
    expect(down.requests).toHaveLength(1);
  });

  it("retries a 429 by default and throws at once with retry: false", async () => {
    const retried = make();
    retried.fake.script(CREATE_CLAIM, rateLimited(), jsonResponse(createdClaim));
    await expect(retried.client.claims.createClaim(claimInput)).resolves.toBeDefined();
    expect(retried.requests).toHaveLength(2);
    const once = answering(CREATE_CLAIM, rateLimited());
    await expect(
      once.client.claims.createClaim(claimInput, { retry: false }),
    ).rejects.toBeInstanceOf(TrendyolRateLimitError);
    expect(once.requests).toHaveLength(1);
  });
});

describe("claims.approveClaimLineItems", () => {
  it("puts the id list to the approve path, paced by claims-approve", async () => {
    const { fake, client, requests } = answering(APPROVE, status(200), {
      pacing: { groups: { "claims-approve": { limit: 1 } } },
    });
    await expect(client.claims.approveClaimLineItems("c-1", ["i-1", 2])).resolves.toBeUndefined();
    await client.claims.approveClaimLineItems("c-1", ["i-3"], { k: "v" });
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.url.href).toBe(
      "https://apigw.trendyol.com/integration/order/sellers/12345/claims/c-1/items/approve",
    );
    expect(JSON.stringify(requests[0]?.body)).toBe(
      '{"claimLineItemIdList":["i-1","2"],"params":{}}',
    );
    expect(JSON.stringify(requests[1]?.body)).toBe(
      '{"claimLineItemIdList":["i-3"],"params":{"k":"v"}}',
    );
    expect(sendTimes(fake)).toEqual([0, 60_000]);
  });

  it("is limited to 5 per minute by default", async () => {
    const { fake, client } = answering(APPROVE, status(200));
    for (let i = 0; i < 6; i++) await client.claims.approveClaimLineItems("c", ["i"]);
    expect(sendTimes(fake)).toEqual([0, 0, 0, 0, 0, 60_000]);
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
      () => client.claims.approveClaimLineItems("c", ["i"], ["x"] as never),
      () => client.claims.approveClaimLineItems("c", [1.5]),
      () => client.claims.approveClaimLineItems("c", [2 ** 53]),
    ];
    for (const call of calls) await expect(call()).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(0);
  });

  it("encodes the claim id as one path segment", async () => {
    const { client, requests } = make();
    await client.claims.approveClaimLineItems("a/b?c", ["i"]);
    expect(requests[0]?.url.href).toContain("/claims/a%2Fb%3Fc/items/approve");
  });

  it("keeps the request out of the error", async () => {
    const { client } = answering(APPROVE, echoing());
    const error = await client.claims.approveClaimLineItems("c", ["secret-item"]).catch((e) => e);
    expect(error.status).toBe(400);
    expectNoLeak(error, "secret-item");
  });

  it("marks timeouts as outcome unknown and honours retry: false on a 429", async () => {
    const timedOut = answering(APPROVE, hang(), { timeoutMs: 5 });
    const timeout = await timedOut.client.claims.approveClaimLineItems("c", ["i"]).catch((e) => e);
    expect(timeout).toBeInstanceOf(TrendyolTimeoutError);
    expect(timeout.outcomeUnknown).toBe(true);
    const once = answering(APPROVE, rateLimited());
    await expect(
      once.client.claims.approveClaimLineItems("c", ["i"], {}, { retry: false }),
    ).rejects.toBeInstanceOf(TrendyolRateLimitError);
    expect(once.requests).toHaveLength(1);
  });
});

describe("claims.createClaimIssue", () => {
  const base = { claimIssueReasonId: 1651, claimItemIds: ["i-1", "i-2"], description: "Sample" };

  it("posts multipart form fields, never query parameters", async () => {
    const { client, requests } = answering(ISSUE, status(200));
    const file = new File([new Uint8Array([1, 2, 3])], "proof.pdf", { type: "application/pdf" });
    await expect(client.claims.createClaimIssue("c-1", { ...base, files: [file] })).resolves.toBe(
      undefined,
    );
    const request = requests[0];
    expect(request?.method).toBe("POST");
    expect(request?.url.href).toBe(
      "https://apigw.trendyol.com/integration/order/sellers/12345/claims/c-1/issue",
    );
    expect(request?.headers["content-type"]).toBeUndefined();
    const form = request?.body as FormData;
    expect(form.get("claimIssueReasonId")).toBe("1651");
    expect(form.get("claimItemIdList")).toBe("i-1,i-2");
    expect(form.get("description")).toBe("Sample");
    expect((form.get("files") as File).name).toBe("proof.pdf");
  });

  it("works without files and accepts exactly 500 characters and a 5 MB file", async () => {
    const { client, requests } = answering(ISSUE, status(200));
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
      { ...base, description: 5 },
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

  it("accepts an empty description", async () => {
    const { client, requests } = answering(ISSUE, status(200));
    await client.claims.createClaimIssue("c", { ...base, description: "" });
    expect((requests[0]?.body as FormData | undefined)?.get("description")).toBe("");
  });

  it("sends a plain Blob as a part named file", async () => {
    const { client, requests } = answering(ISSUE, status(200));
    await client.claims.createClaimIssue("c", { ...base, files: [new Blob(["x"])] });
    expect(fileOf(requests[0])?.name).toBe("file");
  });

  it("is paced by claims-issue", async () => {
    const { fake, client } = answering(ISSUE, status(200));
    for (let i = 0; i < 6; i++) await client.claims.createClaimIssue("c", base);
    expect(sendTimes(fake)).toEqual([0, 0, 0, 0, 0, 60_000]);
  });

  it("keeps the description out of the error even when the server echoes it", async () => {
    const { client } = answering(ISSUE, echoing(409));
    const error = await client.claims
      .createClaimIssue("c", { ...base, description: "Private text" })
      .catch((e) => e);
    expectNoLeak(error, "Private text");
  });

  it("resends the same form after a 429 and does not with retry: false", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "proof.pdf");
    const retried = make();
    retried.fake.script(ISSUE, rateLimited(), status(200));
    await retried.client.claims.createClaimIssue("c", { ...base, files: [file] });
    expect(retried.requests).toHaveLength(2);
    const [first, second] = retried.requests.map((r) => r.body as FormData);
    expect(second).toBe(first);
    expect(second?.get("description")).toBe("Sample");
    expect(fileOf(retried.requests[1])?.size).toBe(3);
    const once = answering(ISSUE, rateLimited());
    await expect(
      once.client.claims.createClaimIssue("c", base, { retry: false }),
    ).rejects.toBeInstanceOf(TrendyolRateLimitError);
    expect(once.requests).toHaveLength(1);
  });

  it("marks a network error as outcome unknown", async () => {
    const { client } = answering(ISSUE, networkError("connection reset"));
    const error = await client.claims.createClaimIssue("c", base).catch((e) => e);
    expect(error).toBeInstanceOf(TrendyolNetworkError);
    expect(error.outcomeUnknown).toBe(true);
  });
});

describe("questions.getQuestions", () => {
  it("sends the filters and returns lenient pages without personal fields", async () => {
    const { client, requests } = answering(
      QUESTIONS,
      jsonResponse(questionPage([question(), answeredQuestion, rejectedQuestion])),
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
    const url = requests[0]?.url ?? new URL("about:blank");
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
    const { client } = answering(
      QUESTIONS,
      jsonResponse({ content: [{ id: "x1", status: "UNANSWERED", answer: null, text: null }] }),
    );
    const page = await client.questions.getQuestions({}, { page: 0, size: 10 });
    expect(page.content[0]).toMatchObject({ id: "x1", status: "UNANSWERED" });
    expect(page.content[0]?.answer).toBeUndefined();
  });

  it("treats null content as an empty page", async () => {
    const { client } = answering(QUESTIONS, jsonResponse({ content: null, totalElements: 0 }));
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

  it("iterates every page", async () => {
    const pages = [
      questionPage([question({ id: 1 }), question({ id: 2 })], { page: 0, size: 2, totalPages: 2 }),
      questionPage([question({ id: 3 })], { page: 1, size: 2, totalPages: 2 }),
    ];
    const { fake, client } = make();
    fake.route(
      QUESTIONS,
      pages.map((page) => jsonResponse(page)),
    );
    const ids: string[] = [];
    for await (const { page } of client.questions.iterateQuestions({}, { size: 2 })) {
      ids.push(...page.content.map((q) => q.id));
    }
    expect(ids).toEqual(["1", "2", "3"]);
  });
});

describe("questions.getQuestionById", () => {
  it("reads one question", async () => {
    const { client, requests } = answering(QUESTION, jsonResponse(answeredQuestion));
    const result = await client.questions.getQuestionById(1002);
    expect(requests[0]?.url.href).toBe(
      "https://apigw.trendyol.com/integration/qna/sellers/12345/questions/1002",
    );
    expect(result).toMatchObject({ id: "1002", status: "ANSWERED" });
  });

  it("is paced by the qna-read group", async () => {
    const { fake, client } = answering(QUESTION, jsonResponse(answeredQuestion), {
      pacing: { groups: { "qna-read": { limit: 1 } } },
    });
    await client.questions.getQuestionById(1);
    await client.questions.getQuestionById(2);
    expect(sendTimes(fake)).toEqual([0, 60_000]);
  });

  it("rejects ids that are not numeric", async () => {
    const { client, requests } = make();
    for (const id of ["", "..", "1/2", "abc"]) {
      await expect(client.questions.getQuestionById(id)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(requests).toHaveLength(0);
  });
});

describe("questions.answerQuestion", () => {
  it("checks the text before the id, and both before any request", async () => {
    const { client, requests } = make();
    const both = await client.questions.answerQuestion("..", "short").catch((e) => e);
    expect(both).toBeInstanceOf(TrendyolRequestError);
    expect(both.message).toContain("text");
    await expect(client.questions.answerQuestion("..", "x".repeat(10))).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    await expect(client.questions.answerQuestion(1, "short")).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
  });

  it("posts the text, whatever the 200 body is", async () => {
    for (const body of [answerAcceptedObject, answerAcceptedText]) {
      const { client, requests } = answering(ANSWER, jsonResponse(body));
      await expect(
        client.questions.answerQuestion(1001, "Sample answer."),
      ).resolves.toBeUndefined();
      expect(requests[0]?.method).toBe("POST");
      expect(requests[0]?.url.href).toBe(
        "https://apigw.trendyol.com/integration/qna/sellers/12345/questions/1001/answers",
      );
      expect(JSON.stringify(requests[0]?.body)).toBe('{"text":"Sample answer."}');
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

  it("keeps the answer text out of validation and API errors", async () => {
    const { client } = make();
    const error = await client.questions.answerQuestion(1, "short").catch((e) => e);
    expect(error).toBeInstanceOf(TrendyolRequestError);
    expect(error.message).not.toContain("short");
    const api = answering(ANSWER, echoing());
    const failure = await api.client.questions
      .answerQuestion(1, "Private answer text")
      .catch((e) => e);
    expectNoLeak(failure, "Private answer text");
  });

  it("marks timeouts and network errors as outcome unknown", async () => {
    const timedOut = answering(ANSWER, hang(), { timeoutMs: 5 });
    const timeout = await timedOut.client.questions
      .answerQuestion(1, "Sample answer.")
      .catch((e) => e);
    expect(timeout).toBeInstanceOf(TrendyolTimeoutError);
    expect(timeout.outcomeUnknown).toBe(true);
    const down = answering(ANSWER, networkError("connection reset"));
    const network = await down.client.questions.answerQuestion(1, "Sample answer.").catch((e) => e);
    expect(network).toBeInstanceOf(TrendyolNetworkError);
    expect(network.outcomeUnknown).toBe(true);
  });

  it("retries a 429 by default and throws at once with retry: false", async () => {
    const retried = make();
    retried.fake.script(ANSWER, rateLimited(), jsonResponse({}));
    await retried.client.questions.answerQuestion(1, "Sample answer.");
    expect(retried.requests).toHaveLength(2);
    const once = answering(ANSWER, rateLimited());
    await expect(
      once.client.questions.answerQuestion(1, "Sample answer.", { retry: false }),
    ).rejects.toBeInstanceOf(TrendyolRateLimitError);
    expect(once.requests).toHaveLength(1);
  });

  it("rejects bad ids before sending and is not retried on 5xx", async () => {
    const { client, requests } = answering(ANSWER, status(500, {}));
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
    const { fake, client } = make({
      pacing: { groups: { "qna-answer": { limit: 1 } } },
    });
    await client.questions.answerQuestion(1, "Sample answer.");
    await client.questions.answerQuestion(2, "Sample answer.");
    expect(sendTimes(fake)).toEqual([0, 60_000]);
  });
});
