import * as z from "zod/mini";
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
