import * as z from "zod/mini";
import { anyId as id, lenient, listOf } from "./schemas.ts";

// Actor fields of audits (`userInfoDocument`) and `requestedBy` of tickets can hold names or e-mail
// addresses, so they are not listed and z.object drops them.

export const TrendyolClaimIssueReason = z.object({
  id,
  name: lenient(z.string()),
});
export type TrendyolClaimIssueReason = z.infer<typeof TrendyolClaimIssueReason>;

export const TrendyolClaimIssueReasons = listOf(TrendyolClaimIssueReason);

export const TrendyolClaimItemAudit = z.object({
  claimId: lenient(id),
  claimItemId: lenient(id),
  /** Empty string for the first entry. */
  previousStatus: lenient(z.string()),
  newStatus: lenient(z.string()),
  date: lenient(z.number()),
});
export type TrendyolClaimItemAudit = z.infer<typeof TrendyolClaimItemAudit>;

export const TrendyolClaimItemAudits = listOf(TrendyolClaimItemAudit);

const CompensationItem = z.object({
  itemAmount: lenient(z.number()),
  itemCode: lenient(z.string()),
  itemCount: lenient(z.number()),
  itemName: lenient(z.string()),
});

/** The documentation types the total as a string; a numeric string becomes a number. */
const amount = z.pipe(
  z.nullish(z.union([z.number(), z.string()])),
  z.transform((value) => {
    if (value === null || value === undefined || value === "") return undefined;
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }),
);

/** Trendyol sends statuses its documentation does not list, so `currentState` is a plain string. */
export const TrendyolCompensationTicket = z.object({
  orderNumber: lenient(id),
  deliveryNumber: lenient(id),
  cargoProvider: lenient(z.string()),
  compensateReason: lenient(z.string()),
  createDate: lenient(z.number()),
  currentState: lenient(z.string()),
  stateMessage: lenient(z.string()),
  totalItemsAmount: amount,
  itemDetails: listOf(CompensationItem),
});
export type TrendyolCompensationTicket = z.infer<typeof TrendyolCompensationTicket>;

/** Trendyol answers `{ data, totalCount }` with no page numbers; `data` is exposed as `content`. */
export const TrendyolCompensationTicketPage = z.pipe(
  z.object({
    data: listOf(TrendyolCompensationTicket),
    totalCount: lenient(z.int()),
  }),
  z.transform(({ data, totalCount }) => ({ content: data, totalElements: totalCount })),
);
export type TrendyolCompensationTicketPage = z.infer<typeof TrendyolCompensationTicketPage>;
