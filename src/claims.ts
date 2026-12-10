import type { CallOptions } from "./call-options.ts";
import {
  approveClaimLineItemsBody,
  type ClaimsQuery,
  type CompensationTicketsQuery,
  type CreateClaimInput,
  type CreateClaimIssueInput,
  claimIdRule,
  claimIssueForm,
  claimsQueryRule,
  claimsWindow,
  compensationWindow,
  createClaimBody,
  plainIdRule,
  type TrendyolClaimIssueReason,
  TrendyolClaimIssueReasons,
  type TrendyolClaimItemAudit,
  TrendyolClaimItemAudits,
  TrendyolClaimPage,
  TrendyolCompensationTicketPage,
  TrendyolCreatedClaim,
} from "./claim-schemas.ts";
import type { TrendyolClient } from "./client.ts";
import { contextOf } from "./client-context.ts";
import { callEndpoint, defineEndpoint, json, noBody, pagedReads } from "./endpoint.ts";
import { lookbackOf, parseInput } from "./input.ts";
import type { IterateOptions, PagedPages, PageRequest, PageResult } from "./pagination.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";

export const CLAIMS_MAX_SIZE = 200;

/** The documentation says 200 in one place and 100 in another; an empty account accepted both and more. */
export const COMPENSATION_TICKETS_MAX_SIZE = 200;

/** @internal See `MODULE_ENDPOINTS` in endpoint-registry.ts. */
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

/** Return claims. Delivered packages that were returned stay `Delivered` in orders; only claims show it. */
export class ClaimsApi {
  readonly #client: TrendyolClient;

  /** Built by `TrendyolClient`; use `client.claims`. @internal */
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
  async getClaimItemAudits(
    claimItemId: string | number,
    options: CallOptions = {},
  ): Promise<TrendyolClaimItemAudit[]> {
    const segment = parseInput(plainIdRule, claimItemId, "claimItemId");
    return callEndpoint(
      this.#client,
      CLAIM_ENDPOINTS.getClaimItemAudits,
      { params: { claimItemId: segment } },
      options,
    );
  }

  /** Reasons a seller can give when disputing a claim. */
  async getClaimIssueReasons(options: CallOptions = {}): Promise<TrendyolClaimIssueReason[]> {
    return callEndpoint(this.#client, CLAIM_ENDPOINTS.getClaimIssueReasons, {}, options);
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
   * On `writeAccepted`, do not send it again: find the claim with {@link getClaims} around now, matched by
   * `orderNumber`.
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
    options: CallOptions = {},
  ): Promise<TrendyolCreatedClaim> {
    const body = createClaimBody(input);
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
    options: CallOptions = {},
  ): Promise<void> {
    const segment = parseInput(claimIdRule, claimId, "claimId");
    const body = approveClaimLineItemsBody(claimLineItemIds, params);
    await callEndpoint(
      this.#client,
      CLAIM_ENDPOINTS.approveClaimLineItems,
      { params: { claimId: segment }, body },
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
    options: CallOptions = {},
  ): Promise<void> {
    const segment = parseInput(claimIdRule, claimId, "claimId");
    const form = claimIssueForm(input);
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
      claimsWindow(lookbackOf(contextOf(this.#client))),
      query,
      "query",
    );
    const { claimItemStatus } = parseInput(claimsQueryRule, query, "query");
    return pagedReads(this.#client, CLAIM_ENDPOINTS.getClaims, {
      query: { startDate, endDate, claimItemStatus },
    });
  }
}
