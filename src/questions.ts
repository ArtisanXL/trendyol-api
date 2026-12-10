import type { TrendyolClient } from "./client.ts";
import {
  type CallOptions,
  callEndpoint,
  defineEndpoint,
  json,
  noBody,
  pagedReads,
  type WriteOptions,
} from "./endpoint.ts";
import { dateWindow, object, optional, parseInput, string, text as textRule } from "./input.ts";
import type { IterateOptions, PagedPages, PageRequest, PageResult } from "./pagination.ts";
import { TrendyolQuestion, TrendyolQuestionPage } from "./question-schemas.ts";

export const QUESTIONS_MAX_SIZE = 200;
/** Documented bounds of an answer, in characters. */
export const ANSWER_MIN_LENGTH = 10;
export const ANSWER_MAX_LENGTH = 2000;

export interface QuestionsQuery {
  /** Only questions about this product. */
  barcode?: string;
  /** Epoch milliseconds; give both or neither (see {@link QuestionsApi.getQuestions}). */
  startDate?: number;
  endDate?: number;
  /** `WAITING_FOR_ANSWER`, `ANSWERED`, `REJECTED` or `REPORTED` per the docs; other values are passed on. */
  status?: string;
  /** `CreatedDate` (default) or `LastModifiedDate`. */
  orderByField?: string;
  /** `DESC` (default) or `ASC`. */
  orderByDirection?: string;
}

/**
 * Every endpoint this module declares, keyed by operation name (docs/endpoints.md). Internal: read by the
 * endpoint registry, and no entry point exports it.
 * @internal
 */
export const QUESTION_ENDPOINTS = {
  getQuestionFilter: defineEndpoint({
    method: "GET",
    path: "qna/sellers/{sellerId}/questions/filter",
    kind: "read",
    pacing: "qna-read",
    response: json(TrendyolQuestionPage),
    paging: {
      maxSize: QUESTIONS_MAX_SIZE,
      pageTokens: false,
      echoesSize: true, // stage echoes the requested size even when the page holds fewer items
    },
  }),
  getQuestion: defineEndpoint({
    method: "GET",
    path: "qna/sellers/{sellerId}/questions/{id}",
    kind: "read",
    pacing: "qna-read",
    numeric: ["id"],
    response: json(TrendyolQuestion),
  }),
  answerQuestion: defineEndpoint({
    method: "POST",
    path: "qna/sellers/{sellerId}/questions/{id}/answers",
    kind: "write",
    pacing: "qna-answer",
    numeric: ["id"],
    response: noBody,
  }),
} as const;

const answerRule = string({ min: ANSWER_MIN_LENGTH, max: ANSWER_MAX_LENGTH });
const questionsWindow = dateWindow();
const questionsQueryRule = object({
  barcode: optional(textRule()),
  status: optional(textRule()),
  orderByField: optional(textRule()),
  orderByDirection: optional(textRule()),
});

/** Customer questions. Question and answer text is personal content and never appears in errors. */
export class QuestionsApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  /**
   * One page of questions. `startDate` and `endDate` must be given together: our own rule, not a documented
   * one, because a lone end has no documented meaning; it used to be sent as is. Each end must be a safe
   * integer (it used to have to be non-negative too). The docs state no span or look-back limit, so none is
   * checked.
   */
  async getQuestions(
    query: QuestionsQuery,
    request: PageRequest,
    options?: CallOptions,
  ): Promise<TrendyolQuestionPage> {
    return this.#listing(query).get(request, options);
  }

  async *iterateQuestions(
    query: QuestionsQuery,
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolQuestionPage>> {
    yield* this.#listing(query).iterate(options);
  }

  async getQuestionById(questionId: string | number): Promise<TrendyolQuestion> {
    return callEndpoint(this.#client, QUESTION_ENDPOINTS.getQuestion, {
      params: { id: questionId },
    });
  }

  /**
   * Answers a question. `text` must be 10 to 2000 characters (UTF-16 units); Trendyol reviews it before publishing. The text is checked before the id, and both before any request. Not
   * retried on 5xx or network errors: if the error has `outcomeUnknown`, read the question back before
   * answering again.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async answerQuestion(
    questionId: string | number,
    text: string,
    options: WriteOptions = {},
  ): Promise<void> {
    parseInput(answerRule, text, "text");
    await callEndpoint(
      this.#client,
      QUESTION_ENDPOINTS.answerQuestion,
      { params: { id: questionId }, body: { text } },
      options,
    );
  }

  #listing(query: QuestionsQuery): PagedPages<TrendyolQuestionPage> {
    const { startDate, endDate } = parseInput(questionsWindow, query, "query");
    const { barcode, status, orderByField, orderByDirection } = parseInput(
      questionsQueryRule,
      query,
      "query",
    );
    return pagedReads(this.#client, QUESTION_ENDPOINTS.getQuestionFilter, {
      query: { barcode, startDate, endDate, status, orderByField, orderByDirection },
    });
  }
}
