import type { TrendyolClaimIssueReason, TrendyolClaimItemAudit } from "./claim-extras-schemas.ts";
import {
  TrendyolClaimIssueReasons,
  TrendyolClaimItemAudits,
  TrendyolCompensationTicketPage,
} from "./claim-extras-schemas.ts";
import { TrendyolCreatedClaim } from "./claim-write-schemas.ts";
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
import {
  blob,
  boolean,
  dateWindow,
  integer,
  list,
  lookbackOf,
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
import { TrendyolClaimPage } from "./order-schemas.ts";
import type { IterateOptions, PagedPages, PageRequest, PageResult } from "./pagination.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";

export const CLAIMS_MAX_SIZE = 200;

/** The documentation says 200 in one place and 100 in another; an empty account accepted both and more. */
export const COMPENSATION_TICKETS_MAX_SIZE = 200;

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

/** @deprecated Use {@link WriteOptions}; it already carries `signal` and `retry`. */
export type WriteCallOptions = WriteOptions;

/**
 * Every endpoint this module declares, keyed by operation name (docs/endpoints.md). Internal: read by the
 * endpoint registry, and no entry point exports it.
 * @internal
 */
export const CLAIM_ENDPOINTS = {
  getClaims: defineEndpoint({
    method: "GET",
    path: "order/sellers/{sellerId}/claims",
    kind: "read",
    // Trendyol documents no service group for the claims listing: the per-endpoint window is intentional.
    pacing: ENDPOINT_PACING,
    response: json(TrendyolClaimPage),
    paging: {
      maxSize: CLAIMS_MAX_SIZE,
      pageTokens: false,
      echoesSize: false, // the response `size` is the item count of the page
    },
  }),
  getClaimItemAudits: defineEndpoint({
    method: "GET",
    path: "order/sellers/{sellerId}/claims/items/{claimItemId}/audit",
    kind: "read",
    // The key is the template, so every claim item id shares one window.
    pacing: ENDPOINT_PACING,
    response: json(TrendyolClaimItemAudits),
  }),
  getClaimIssueReasons: defineEndpoint({
    method: "GET",
    path: "order/claim-issue-reasons",
    kind: "read",
    pacing: ENDPOINT_PACING,
    response: json(TrendyolClaimIssueReasons),
  }),
  getCompensationTickets: defineEndpoint({
    method: "GET",
    path: "tex/compensation/sellers/{sellerId}/tickets",
    kind: "read",
    pacing: ENDPOINT_PACING,
    response: json(TrendyolCompensationTicketPage),
    paging: {
      maxSize: COMPENSATION_TICKETS_MAX_SIZE,
      pageTokens: false,
      echoesSize: false, // the response carries no page size
    },
  }),
  createClaim: defineEndpoint({
    method: "POST",
    path: "order/sellers/{sellerId}/claims/create",
    kind: "write",
    pacing: ENDPOINT_PACING,
    response: json(TrendyolCreatedClaim),
  }),
  approveClaimLineItems: defineEndpoint({
    method: "PUT",
    path: "order/sellers/{sellerId}/claims/{claimId}/items/approve",
    kind: "write",
    pacing: "claims-approve",
    response: noBody,
  }),
  createClaimIssue: defineEndpoint({
    method: "POST",
    path: "order/sellers/{sellerId}/claims/{claimId}/issue",
    kind: "write",
    pacing: "claims-issue",
    response: noBody,
  }),
} as const;

const claimIdRule = text();

/** A claim item id used as a path segment: not `.` or `..`. */
const plainIdRule = refine(trimmedId, (value) =>
  value === "." || value === ".." ? "must be a plain id" : undefined,
);

/** Compensation tickets document no span or look-back limit. */
const compensationWindow = dateWindow();
const claimsQueryRule = object({ claimItemStatus: nullish(nonEmptyString()) });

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

/** Return claims. Delivered packages that were returned stay `Delivered` in orders; only claims show it. */
export class ClaimsApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  async getClaims(
    query: ClaimsQuery,
    request: PageRequest,
    options?: CallOptions,
  ): Promise<TrendyolClaimPage> {
    return this.#listing(query).get(request, options);
  }

  async *iterateClaims(
    query: ClaimsQuery,
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolClaimPage>> {
    yield* this.#listing(query).iterate(options);
  }

  /** The status history of one claim item: the `id` of an entry in a claim's `claimItems`. */
  async getClaimItemAudits(claimItemId: string | number): Promise<TrendyolClaimItemAudit[]> {
    const segment = parseInput(plainIdRule, claimItemId, "claimItemId");
    return callEndpoint(this.#client, CLAIM_ENDPOINTS.getClaimItemAudits, {
      params: { claimItemId: segment },
    });
  }

  /** Reasons a seller can give when disputing a claim. */
  async getClaimIssueReasons(): Promise<TrendyolClaimIssueReason[]> {
    return callEndpoint(this.#client, CLAIM_ENDPOINTS.getClaimIssueReasons, {});
  }

  /** Trendyol Express compensation tickets. Dates are optional; no window limit was found live. */
  async getCompensationTickets(
    query: CompensationTicketsQuery,
    request: PageRequest,
    options?: CallOptions,
  ): Promise<TrendyolCompensationTicketPage> {
    return this.#compensationListing(query).get(request, options);
  }

  async *iterateCompensationTickets(
    query: CompensationTicketsQuery,
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolCompensationTicketPage>> {
    yield* this.#compensationListing(query).iterate(options);
  }

  /**
   * Creates a return claim for an order package that came without a return code. Not retried on 5xx or
   * network errors: if the error has `outcomeUnknown`, read the claims back before sending again.
   * Stage-checked on 2026-12-07 (ADR-0008): success is HTTP 201 with `{ claimId, cargoTrackingNumber, claimItemIds }`
   * (`cargoTrackingNumber` is a JSON number there). `shipmentCompanyId` is required in practice (400
   * `create.claim.shipmentCompanyId.invalid` when missing or 0) though the docs call it optional; it is not
   * checked here. Stage accepted ids 1 to 19, 21 to 32, 34 to 40, 42, 45, 50, 60 and 100, answered 500 for
   * 20, 33, 41 and unknown ids such as 99999, and 400 `shipment.company.id.not.found.in.ff.cargo.providers`
   * for 1000. Customer reason ids that worked include 1, 51, 101, 151, 201, 251, 301, 351, 401, 451, 501,
   * 551, 601, 651, 701, 751, 801, 851, 1651 and 1701; others answer 404 `claim.item.reason.not.found` (this
   * list differs from {@link ClaimsApi.getClaimIssueReasons}). `excludeListing`, `forcePackageCreation` and
   * `customerId` were accepted with no observable effect. Only packages that are Shipped or Delivered are
   * claimable (a Created one answers 400 `order.line.not.claimable`); a quantity above the ordered one is
   * 400 `order.line.item.quantity.exceed`; a second claim on the same order within seconds is 409. The
   * carrier and package id attach to the claim asynchronously, a few seconds after the call.
   */
  async createClaim(
    input: CreateClaimInput,
    options: WriteOptions = {},
  ): Promise<TrendyolCreatedClaim> {
    const body = parseInput(claimBodyRule, input, "input");
    return callEndpoint(this.#client, CLAIM_ENDPOINTS.createClaim, { body }, options);
  }

  /**
   * Approves returned claim items. Limited to 5 requests per minute. Stage (2026-12-03): a list with an
   * unknown id fails as a whole (400, nothing approved), a repeated or already approved id is accepted (200),
   * and a claim in `Created` is accepted too, not only `WaitingInAction`.
   * Stage-checked on 2026-12-07 (ADR-0008), none of it enforced here: the list holds at most 1000 entries
   * (1000 repeats answer 200, 1001 or more answer 500; the cap for distinct ids is unverified). `params` is
   * accepted when omitted, null or with non-string values (the client stays strict and sends strings); no
   * key of it had a visible effect. Approving only some items of a claim works, and an item in `Unresolved`
   * (disputed) can be approved. 409 comes when another approve arrives within the few seconds
   * `WaitingFraudCheck` lasts. The `claimId` in the path is not matched against the items on stage (an item
   * of another claim was accepted); that looks like a stage quirk, do not rely on it.
   */
  async approveClaimLineItems(
    claimId: string,
    claimLineItemIds: readonly (string | number)[],
    params: Record<string, string> = {},
    options: WriteOptions = {},
  ): Promise<void> {
    const segment = parseInput(claimIdRule, claimId, "claimId");
    const claimLineItemIdList = parseInput(
      list(trimmedId, { min: 1 }),
      claimLineItemIds,
      "claimLineItemIds",
    );
    parseInput(stringMap, params, "params");
    await callEndpoint(
      this.#client,
      CLAIM_ENDPOINTS.approveClaimLineItems,
      { params: { claimId: segment }, body: { claimLineItemIdList, params } },
      options,
    );
  }

  /**
   * Disputes returned claim items (a "reject request"). Sent as `multipart/form-data` as the reference
   * describes; stage also accepts the three fields as query parameters, as the guide shows. Limited to 5
   * requests per minute. Description and ids travel in the body, never in the URL. Stage answers 400 for a
   * reason that needs a file (such as 401) when none is attached, and 409 when the claim is not in
   * `WaitingInAction`.
   *
   * Stage (2026-12-07): a file is required for reasons 51, 151, 201, 401, 1801, 1851, 1901, 1951, 2051 and
   * 3000 and optional for 451, 2101, 2077, 2078 and 2079 (2079 only tested without a file; the docs name 1651, 451 and 2101 as the file-optional
   * ones). Reason 1651 ("İade paketi tarafıma teslim edilmedi") is never accepted: always 400 with the body
   * `{ exception: "Request Failed", errors: null }` (no message), with or without a file, for
   * the 30 carriers tried and claims of 1 to 6 items; unknown reason ids answer 404. 1651 is a known reason that stage refuses on a
   * condition it does not show (probably the return cargo state). Disputing one item of a multi-item claim
   * works and only that item becomes `Unresolved`. Nothing about files is checked locally.
   * @experimental The 1651 success path is unverified on stage as of 2026-12-07 (ADR-0008, #39).
   */
  async createClaimIssue(
    claimId: string,
    input: CreateClaimIssueInput,
    options: WriteOptions = {},
  ): Promise<void> {
    const segment = parseInput(claimIdRule, claimId, "claimId");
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
    await callEndpoint(
      this.#client,
      CLAIM_ENDPOINTS.createClaimIssue,
      { params: { claimId: segment }, form },
      options,
    );
  }

  #compensationListing(
    query: CompensationTicketsQuery,
  ): PagedPages<TrendyolCompensationTicketPage> {
    const { startDate, endDate } = parseInput(compensationWindow, query, "query");
    return pagedReads(this.#client, CLAIM_ENDPOINTS.getCompensationTickets, {
      query: { startDate, endDate },
    });
  }

  #listing(query: ClaimsQuery): PagedPages<TrendyolClaimPage> {
    const { startDate, endDate } = parseInput(
      dateWindow({ lookback: lookbackOf(this.#client) }),
      query,
      "query",
    );
    const { claimItemStatus } = parseInput(claimsQueryRule, query, "query");
    return pagedReads(this.#client, CLAIM_ENDPOINTS.getClaims, {
      query: { startDate, endDate, claimItemStatus },
    });
  }
}
