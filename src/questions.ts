import type { WriteCallOptions } from "./claims.ts";
import type { TrendyolClient } from "./client.ts";
import { TrendyolMalformedResponseError, TrendyolRequestError } from "./errors.ts";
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

function assertNonEmpty(value: unknown, name: string): void {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TrendyolRequestError(`\`${name}\` must be a non-empty string`);
  }
}

function assertEpoch(value: unknown, name: string): void {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new TrendyolRequestError(`\`${name}\` must be epoch milliseconds`);
  }
}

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
    if (typeof text !== "string") throw new TrendyolRequestError("`text` must be a string");
    if (text.length < ANSWER_MIN_LENGTH || text.length > ANSWER_MAX_LENGTH) {
      throw new TrendyolRequestError(
        `\`text\` must be ${ANSWER_MIN_LENGTH} to ${ANSWER_MAX_LENGTH} characters`,
      );
    }
    await this.#client.post(path, {
      body: { text },
      ...(options.signal && { signal: options.signal }),
      ...(options.retry !== undefined && { retry: options.retry }),
      pacing: { group: "qna-answer" },
    });
  }

  #listing(query: QuestionsQuery): PagedListing<typeof TrendyolQuestionPage> {
    const { barcode, startDate, endDate, status, orderByField, orderByDirection } = query;
    if (barcode !== undefined) assertNonEmpty(barcode, "barcode");
    if (status !== undefined) assertNonEmpty(status, "status");
    if (orderByField !== undefined) assertNonEmpty(orderByField, "orderByField");
    if (orderByDirection !== undefined) assertNonEmpty(orderByDirection, "orderByDirection");
    if (startDate !== undefined) assertEpoch(startDate, "startDate");
    if (endDate !== undefined) assertEpoch(endDate, "endDate");
    if (startDate !== undefined && endDate !== undefined && endDate < startDate) {
      throw new TrendyolRequestError("`endDate` must not be before `startDate`");
    }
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
