import { afterEach, describe, expect, it } from "vitest";
import {
  ANSWER_MAX_LENGTH,
  ANSWER_MIN_LENGTH,
  TrendyolApiError,
  TrendyolClient,
  TrendyolRequestError,
} from "../src/index.ts";
import {
  createFakeTrendyol,
  type FakeRequest,
  type FakeTrendyol,
  jsonResponse,
  type Reply,
  status,
} from "../src/testing.ts";
import {
  answerAcceptedObject,
  answerAcceptedText,
  answeredQuestion,
  question,
  questionPage,
  rejectedQuestion,
} from "./fixtures/questions.ts";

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

  it("refuses a window with only one end, naming the missing field", async () => {
    const { client, requests } = make();
    await expect(
      client.questions.getQuestions({ startDate: 5 }, { page: 0, size: 10 }),
    ).rejects.toThrow("`query.endDate` must be given together with `startDate`");
    await expect(
      client.questions.getQuestions({ endDate: 5 }, { page: 0, size: 10 }),
    ).rejects.toThrow("`query.startDate` must be given together with `endDate`");
    expect(requests).toHaveLength(0);
  });

  it("has no look-back limit and no window cap", async () => {
    const { client, requests } = answering(QUESTIONS, jsonResponse({ content: [] }));
    await client.questions.getQuestions(
      { startDate: 0, endDate: Date.UTC(2030, 0, 1) },
      {
        page: 0,
        size: 10,
      },
    );
    expect(requests).toHaveLength(1);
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

  it("rejects bad ids before sending", async () => {
    const { client, requests } = make();
    await expect(client.questions.answerQuestion("..", "Sample answer.")).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    await expect(client.questions.answerQuestion("x", "Sample answer.")).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
    expect(requests).toHaveLength(0);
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
