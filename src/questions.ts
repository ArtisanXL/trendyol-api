import type { WriteCallOptions } from "./claims.ts";
import type { TrendyolClient } from "./client.ts";
import { TrendyolMalformedResponseError } from "./errors.ts";
import {
  integer,
  object,
  optional,
  parseInput,
  refine,
  string,
  text as textRule,
} from "./input.ts";
import {
  type IterateOptions,
  type PagedListing,
  type PageRequest,
  type PageResult,
  type PagingRules,
  pagedListing,
} from "./pagination.ts";
import { buildPath } from "./path.ts";
import { TrendyolQuestion, TrendyolQuestionPage } from "./question-schemas.ts";

export const QUESTIONS_MAX_SIZE = 200;
/** Documented bounds of an answer, in characters. */
export const ANSWER_MIN_LENGTH = 10;
export const ANSWER_MAX_LENGTH = 2000;

const QUESTIONS_PAGING: PagingRules = {
  maxSize: QUESTIONS_MAX_SIZE,
  pageTokens: false,
  echoesSize: true, // stage echoes the requested size even when the page holds fewer items
};

export interface QuestionsQuery {
  /** Only questions about this product. */
  barcode?: string;
  /** Epoch milliseconds. */
  startDate?: number;
  endDate?: number;
  /** `WAITING_FOR_ANSWER`, `ANSWERED`, `REJECTED` or `REPORTED` per the docs; other values are passed on. */
  status?: string;
  /** `CreatedDate` (default) or `LastModifiedDate`. */
  orderByField?: string;
  /** `DESC` (default) or `ASC`. */
  orderByDirection?: string;
}

const epochMs = optional(integer({ min: 0 }));
const answerRule = string({ min: ANSWER_MIN_LENGTH, max: ANSWER_MAX_LENGTH });
const questionsQueryRule = refine(
  object({
    barcode: optional(textRule()),
    startDate: epochMs,
    endDate: epochMs,
    status: optional(textRule()),
    orderByField: optional(textRule()),
    orderByDirection: optional(textRule()),
  }),
  ({ startDate, endDate }) =>
    startDate !== undefined && endDate !== undefined && endDate < startDate
      ? "has an `endDate` before its `startDate`"
      : undefined,
);

/** Customer questions. Question and answer text is personal content and never appears in errors. */
export class QuestionsApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  async getQuestions(query: QuestionsQuery, request: PageRequest): Promise<TrendyolQuestionPage> {
    return this.#listing(query).get(request);
  }

  async *iterateQuestions(
    query: QuestionsQuery,
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolQuestionPage>> {
    yield* this.#listing(query).iterate(options);
  }

  async getQuestionById(questionId: string | number): Promise<TrendyolQuestion> {
    const payload = await this.#client.get(
      buildPath(
        "qna/sellers/{sellerId}/questions/{id}",
        { sellerId: this.#client.sellerId, id: questionId },
        ["id"],
      ),
      { pacing: { group: "qna-read" } },
    );
    const parsed = TrendyolQuestion.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /**
   * Answers a question. `text` must be 10 to 2000 characters (UTF-16 units); Trendyol reviews it before publishing. Not
   * retried on 5xx or network errors: if the error has `outcomeUnknown`, read the question back before
   * answering again.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async answerQuestion(
    questionId: string | number,
    text: string,
    options: WriteCallOptions = {},
  ): Promise<void> {
    const path = buildPath(
      "qna/sellers/{sellerId}/questions/{id}/answers",
      { sellerId: this.#client.sellerId, id: questionId },
      ["id"],
    );
    parseInput(answerRule, text, "text");
    await this.#client.post(path, {
      body: { text },
      ...(options.signal && { signal: options.signal }),
      ...(options.retry !== undefined && { retry: options.retry }),
      pacing: { group: "qna-answer" },
    });
  }

  #listing(query: QuestionsQuery): PagedListing<typeof TrendyolQuestionPage> {
    const { barcode, startDate, endDate, status, orderByField, orderByDirection } = parseInput(
      questionsQueryRule,
      query,
      "query",
    );
    return pagedListing(
      ({ page, size }) =>
        this.#client.get(
          buildPath("qna/sellers/{sellerId}/questions/filter", {
            sellerId: this.#client.sellerId,
          }),
          {
            query: {
              barcode,
              startDate,
              endDate,
              status,
              orderByField,
              orderByDirection,
              page,
              size,
            },
            pacing: { group: "qna-read" },
          },
        ),
      TrendyolQuestionPage,
      QUESTIONS_PAGING,
    );
  }
}
