// Question: customer questions with their answers, and the input rules of the question reads and answers.
import * as z from "zod/mini";
import { dateWindow, object, optional, string, text } from "./input.ts";
import { anyId as id, lenient, listOf, pageEnvelope } from "./schemas.ts";

// Question and answer text is customer content: it is returned to the caller but never put in errors or logs
// (ADR-0005). `userName` and `customerId` are personal data and not listed, so z.object drops them.
// Statuses are plain strings because Trendyol may send values its documentation does not list.

const Answer = z.object({
  text: lenient(z.string()),
  creationDate: lenient(z.number()),
  status: lenient(z.string()),
});

export const TrendyolQuestion = z.object({
  id,
  text: lenient(z.string()),
  /** `WAITING_FOR_ANSWER`, `ANSWERED`, `REJECTED` or `REPORTED` per the docs; the set is open. */
  status: lenient(z.string()),
  public: lenient(z.boolean()),
  productMainId: lenient(z.string()),
  productName: lenient(z.string()),
  imageUrl: lenient(z.string()),
  webUrl: lenient(z.string()),
  creationDate: lenient(z.number()),
  answeredDateMessage: lenient(z.string()),
  answer: lenient(Answer),
  rejectedAnswer: lenient(Answer),
  rejectedDate: lenient(z.number()),
  reason: lenient(z.string()),
  reportReason: lenient(z.string()),
  reportedDate: lenient(z.number()),
});
export type TrendyolQuestion = z.infer<typeof TrendyolQuestion>;

export const TrendyolQuestionPage = z.object({
  ...pageEnvelope,
  content: listOf(TrendyolQuestion),
});
export type TrendyolQuestionPage = z.infer<typeof TrendyolQuestionPage>;

// --- inputs ------------------------------------------------------------------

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

export const answerRule = string({ min: ANSWER_MIN_LENGTH, max: ANSWER_MAX_LENGTH });
export const questionsWindow = dateWindow();
export const questionsQueryRule = object({
  barcode: optional(text()),
  status: optional(text()),
  orderByField: optional(text()),
  orderByDirection: optional(text()),
});
