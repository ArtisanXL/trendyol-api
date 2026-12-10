// Claim: claims and their items, claim issue reasons, claim item audits, compensation tickets, the answer of
// `createClaim`, and the input rules and bodies of the claim reads and writes.
import * as z from "zod/mini";
import {
  blob,
  boolean,
  dateWindow,
  integer,
  type Lookback,
  list,
  nonEmptyString,
  nullish,
  object,
  optional,
  parseInput,
  positiveId,
  refine,
  string,
  stringMap,
  text,
  trimmedId,
} from "./input.ts";
import {
  anyId,
  forgivingBoolean,
  forgivingId,
  forgivingIdList,
  forgivingInt,
  forgivingList,
  forgivingNumber,
  forgivingString,
  identity,
  listOf,
  nested,
  pagedOf,
  structural,
} from "./schemas.ts";

// Customer names, the free-text notes and collection-point details are not listed, so they are dropped.
// Actor fields of audits (`userInfoDocument`) and `requestedBy` of tickets can hold names or e-mail
// addresses, so they are not listed either.
// Leniency follows the one rule in schemas.ts: only `claimId` (of a claim and of the `createClaim` answer), a
// claim item's `id` and a claim issue reason's `id` are checked. Keys of other records (order number, package and
// line ids) are forgiving.

const ClaimReason = {
  name: forgivingString,
  externalReasonId: forgivingInt,
  code: forgivingString,
};

const ClaimItem = z.object({
  id: identity(anyId),
  orderLineItemId: forgivingId,
  customerClaimItemReason: nested(ClaimReason),
  trendyolClaimItemReason: nested(ClaimReason),
  claimItemStatus: nested({ name: forgivingString }),
  resolved: forgivingBoolean,
  autoAccepted: forgivingBoolean,
  acceptedBySeller: forgivingBoolean,
});

const ClaimLine = z.object({
  orderLine: nested({
    id: forgivingId,
    barcode: forgivingId,
    merchantSku: forgivingString,
    productName: forgivingString,
    productColor: forgivingString,
    productSize: forgivingString,
    productCategory: forgivingString,
    salesCampaignId: forgivingInt,
    price: forgivingNumber,
    vatBaseAmount: forgivingNumber,
    vatRate: forgivingNumber,
  }),
  claimItems: forgivingList(ClaimItem),
});

export const TrendyolClaim = z.object({
  id: forgivingId,
  claimId: identity(anyId),
  orderNumber: forgivingId,
  /** Istanbul wall-clock time encoded as UTC epoch, like order packages. */
  orderDate: forgivingInt,
  claimDate: forgivingInt,
  lastModifiedDate: forgivingInt,
  orderShipmentPackageId: forgivingId,
  orderOutboundPackageId: forgivingId,
  cargoProviderName: forgivingString,
  cargoTrackingNumber: forgivingId,
  cargoTrackingLink: forgivingString,
  cargoSenderNumber: forgivingId,
  items: forgivingList(ClaimLine),
});
export type TrendyolClaim = z.infer<typeof TrendyolClaim>;

/** Trendyol sends `content: null` for an empty result. */
export const TrendyolClaimPage = pagedOf(TrendyolClaim);
export type TrendyolClaimPage = z.infer<typeof TrendyolClaimPage>;

export const TrendyolClaimIssueReason = z.object({
  id: identity(anyId),
  name: forgivingString,
});
export type TrendyolClaimIssueReason = z.infer<typeof TrendyolClaimIssueReason>;

export const TrendyolClaimIssueReasons = listOf(TrendyolClaimIssueReason);

/** An audit row has no key of its own, so every field is forgiving. */
export const TrendyolClaimItemAudit = z.object({
  claimId: forgivingId,
  claimItemId: forgivingId,
  /** Empty string for the first entry. */
  previousStatus: forgivingString,
  newStatus: forgivingString,
  date: forgivingInt,
});
export type TrendyolClaimItemAudit = z.infer<typeof TrendyolClaimItemAudit>;

export const TrendyolClaimItemAudits = listOf(TrendyolClaimItemAudit);

const CompensationItem = z.object({
  itemAmount: forgivingNumber,
  itemCode: forgivingString,
  itemCount: forgivingNumber,
  itemName: forgivingString,
});

/**
 * Trendyol sends statuses its documentation does not list, so `currentState` is a plain string. The
 * documentation types `totalItemsAmount` as a string; a numeric string becomes a number.
 */
export const TrendyolCompensationTicket = z.object({
  orderNumber: forgivingId,
  deliveryNumber: forgivingId,
  cargoProvider: forgivingString,
  compensateReason: forgivingString,
  createDate: forgivingInt,
  currentState: forgivingString,
  stateMessage: forgivingString,
  totalItemsAmount: forgivingNumber,
  itemDetails: forgivingList(CompensationItem),
});
export type TrendyolCompensationTicket = z.infer<typeof TrendyolCompensationTicket>;

/** Trendyol answers `{ data, totalCount }` with no page numbers; `data` is exposed as `content`. */
export const TrendyolCompensationTicketPage = z.pipe(
  z.object({
    data: structural(listOf(TrendyolCompensationTicket)),
    totalCount: forgivingInt,
  }),
  z.transform(({ data, totalCount }) => ({ content: data, totalElements: totalCount })),
);
export type TrendyolCompensationTicketPage = z.infer<typeof TrendyolCompensationTicketPage>;

/**
 * Answer of `createClaim`. The docs type `cargoTrackingNumber` as int64 but show a string; both become a string.
 * `claimId` is an identity field (#101): a broken one throws with `writeAccepted: true`.
 */
export const TrendyolCreatedClaim = z.object({
  claimId: identity(anyId),
  cargoTrackingNumber: forgivingId,
  claimItemIds: forgivingIdList,
});
export type TrendyolCreatedClaim = z.infer<typeof TrendyolCreatedClaim>;

// --- inputs ------------------------------------------------------------------

/** Documented limit of a claim issue description. */
export const CLAIM_ISSUE_DESCRIPTION_MAX_LENGTH = 500;
/** Documented size limit of one claim issue attachment. */
export const CLAIM_ISSUE_FILE_MAX_BYTES = 5 * 1024 * 1024;

export interface CreateClaimItem {
  barcode: string;
  /** Positive whole number of units to return. */
  quantity: number;
  /** Trendyol's return reason id. The docs suggest 401 ("Vazgectim"); the full list is undocumented. */
  reasonId: number;
  customerNote?: string;
}

export interface CreateClaimInput {
  orderNumber: string;
  claimItems: readonly CreateClaimItem[];
  customerId?: number;
  excludeListing?: boolean;
  forcePackageCreation?: boolean;
  shipmentCompanyId?: number;
}

export interface CreateClaimIssueInput {
  /** An id from {@link ClaimsApi.getClaimIssueReasons}. */
  claimIssueReasonId: number;
  /** The `id`s of the claim items to dispute. */
  claimItemIds: readonly (string | number)[];
  /** At most 500 characters, counted in UTF-16 units. */
  description: string;
  /** Attachments, each at most 5 MB. A `File` keeps its name; a plain `Blob` is sent as "file". */
  files?: readonly Blob[];
}

export interface CompensationTicketsQuery {
  /** Epoch milliseconds; give both or neither. No span or look-back limit is documented, so none is checked. */
  startDate?: number;
  endDate?: number;
}

export interface ClaimsQuery {
  /**
   * Epoch milliseconds; give both or neither. Trendyol's documentation contradicts itself on whether
   * the dates mean creation or modification, so also scan by `claimItemStatus` to catch every claim.
   */
  startDate?: number;
  endDate?: number;
  /** A claim item status such as "WaitingInAction". Trendyol may send statuses it does not document. */
  claimItemStatus?: string;
}

/** A claim id used as a path segment. */
export const claimIdRule = text();

/** A claim item id used as a path segment: not `.` or `..`. */
export const plainIdRule = refine(trimmedId, (value) =>
  value === "." || value === ".." ? "must be a plain id" : undefined,
);

/** The date window of `getClaims`, bounded by the client's look-back. */
export const claimsWindow = (lookback: Lookback) => dateWindow({ lookback });
/** Compensation tickets document no span or look-back limit. */
export const compensationWindow = dateWindow();
export const claimsQueryRule = object({ claimItemStatus: nullish(nonEmptyString()) });

const claimBodyRule = object({
  orderNumber: string(),
  claimItems: list(
    object({
      barcode: string(),
      quantity: positiveId,
      reasonId: integer(),
      customerNote: optional(string()),
    }),
    { min: 1 },
  ),
  customerId: optional(integer()),
  excludeListing: optional(boolean),
  forcePackageCreation: optional(boolean),
  shipmentCompanyId: optional(integer()),
});

export function createClaimBody(input: CreateClaimInput) {
  return parseInput(claimBodyRule, input, "input");
}

/** The body of `approveClaimLineItems`: the item ids are checked first, then `params`. */
export function approveClaimLineItemsBody(
  claimLineItemIds: readonly (string | number)[],
  params: Record<string, string>,
) {
  const claimLineItemIdList = parseInput(
    list(trimmedId, { min: 1 }),
    claimLineItemIds,
    "claimLineItemIds",
  );
  parseInput(stringMap, params, "params");
  return { claimLineItemIdList, params };
}

const claimIssueRule = object({
  claimIssueReasonId: integer(),
  claimItemIds: list(
    refine(trimmedId, (value) => (value.includes(",") ? "must not contain a comma" : undefined)),
    { min: 1 },
  ),
  description: refine(string(), (value) =>
    value.length > CLAIM_ISSUE_DESCRIPTION_MAX_LENGTH
      ? `must be at most ${CLAIM_ISSUE_DESCRIPTION_MAX_LENGTH} characters (UTF-16 units)`
      : undefined,
  ),
  files: optional(
    list(
      refine(blob, (file) =>
        file.size > CLAIM_ISSUE_FILE_MAX_BYTES
          ? `must be at most ${CLAIM_ISSUE_FILE_MAX_BYTES / (1024 * 1024)} MB`
          : undefined,
      ),
    ),
  ),
});

/** The multipart body of `createClaimIssue`. */
export function claimIssueForm(input: CreateClaimIssueInput): FormData {
  const {
    claimIssueReasonId,
    claimItemIds: ids,
    description,
    files = [],
  } = parseInput(claimIssueRule, input, "input");
  const form = new FormData();
  form.append("claimIssueReasonId", String(claimIssueReasonId));
  form.append("claimItemIdList", ids.join(","));
  form.append("description", description);
  for (const file of files) {
    // Stage accepts the part named `files` and answers 400 for `files[]` (docs/endpoints.md, Claims).
    form.append("files", file, file instanceof File ? file.name : "file");
  }
  return form;
}
