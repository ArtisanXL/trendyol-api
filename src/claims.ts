import type { TrendyolClaimIssueReason, TrendyolClaimItemAudit } from "./claim-extras-schemas.ts";
import {
  TrendyolClaimIssueReasons,
  TrendyolClaimItemAudits,
  TrendyolCompensationTicketPage,
} from "./claim-extras-schemas.ts";
import type { TrendyolClient } from "./client.ts";
import { assertWindow } from "./dates.ts";
import { TrendyolMalformedResponseError, TrendyolRequestError } from "./errors.ts";
import { TrendyolClaimPage } from "./order-schemas.ts";
import {
  type IterateOptions,
  type PagedListing,
  type PageRequest,
  type PageResult,
  type PagingRules,
  pagedListing,
} from "./pagination.ts";

export const CLAIMS_MAX_SIZE = 200;

const CLAIMS_PAGING: PagingRules = {
  maxSize: CLAIMS_MAX_SIZE,
  pageTokens: false,
  echoesSize: false, // the response `size` is the item count of the page
};

/** The documentation says 200 in one place and 100 in another; an empty account accepted both and more. */
export const COMPENSATION_TICKETS_MAX_SIZE = 200;

const COMPENSATION_TICKETS_PAGING: PagingRules = {
  maxSize: COMPENSATION_TICKETS_MAX_SIZE,
  pageTokens: false,
  echoesSize: false, // the response carries no page size
};

export interface CompensationTicketsQuery {
  /** Epoch milliseconds; give both or neither. */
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

  async getClaims(query: ClaimsQuery, request: PageRequest): Promise<TrendyolClaimPage> {
    return this.#listing(query).get(request);
  }

  async *iterateClaims(
    query: ClaimsQuery,
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolClaimPage>> {
    yield* this.#listing(query).iterate(options);
  }

  /** The status history of one claim item: the `id` of an entry in a claim's `claimItems`. */
  async getClaimItemAudits(claimItemId: string | number): Promise<TrendyolClaimItemAudit[]> {
    const id = String(claimItemId).trim();
    if (id === "" || id === "NaN" || id === "." || id === "..") {
      throw new TrendyolRequestError("`claimItemId` must be a plain id");
    }
    const body = await this.#client.get(
      `order/sellers/${this.#client.sellerId}/claims/items/${encodeURIComponent(id)}/audit`,
    );
    const parsed = TrendyolClaimItemAudits.safeParse(body);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /** Reasons a seller can give when disputing a claim. */
  async getClaimIssueReasons(): Promise<TrendyolClaimIssueReason[]> {
    const parsed = TrendyolClaimIssueReasons.safeParse(
      await this.#client.get("order/claim-issue-reasons"),
    );
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /** Trendyol Express compensation tickets. Dates are optional; no window limit was found live. */
  async getCompensationTickets(
    query: CompensationTicketsQuery,
    request: PageRequest,
  ): Promise<TrendyolCompensationTicketPage> {
    return this.#compensationListing(query).get(request);
  }

  async *iterateCompensationTickets(
    query: CompensationTicketsQuery,
    options?: IterateOptions,
  ): AsyncGenerator<PageResult<TrendyolCompensationTicketPage>> {
    yield* this.#compensationListing(query).iterate(options);
  }

  #compensationListing(
    query: CompensationTicketsQuery,
  ): PagedListing<typeof TrendyolCompensationTicketPage> {
    const { startDate, endDate } = query;
    if ((startDate === undefined) !== (endDate === undefined)) {
      throw new TrendyolRequestError("`startDate` and `endDate` must be given together");
    }
    if (startDate !== undefined && endDate !== undefined) {
      if (!Number.isSafeInteger(startDate) || !Number.isSafeInteger(endDate)) {
        throw new TrendyolRequestError("`startDate` and `endDate` must be epoch milliseconds");
      }
      if (endDate < startDate) {
        throw new TrendyolRequestError("`endDate` must not be before `startDate`");
      }
    }
    return pagedListing(
      ({ page, size }) =>
        this.#client.get(`tex/compensation/sellers/${this.#client.sellerId}/tickets`, {
          query: { startDate, endDate, page, size },
        }),
      TrendyolCompensationTicketPage,
      COMPENSATION_TICKETS_PAGING,
    );
  }

  #listing(query: ClaimsQuery): PagedListing<typeof TrendyolClaimPage> {
    const { startDate, endDate, claimItemStatus } = query;
    if ((startDate === undefined) !== (endDate === undefined)) {
      throw new TrendyolRequestError("`startDate` and `endDate` must be given together");
    }
    if (startDate !== undefined && endDate !== undefined) {
      assertWindow(
        { startDate, endDate },
        { maxLookbackDays: this.#client.maxLookbackDays, now: this.#client.now() },
      );
    }
    if (claimItemStatus === "")
      throw new TrendyolRequestError("`claimItemStatus` must not be empty");

    return pagedListing(
      ({ page, size }) =>
        this.#client.get(`order/sellers/${this.#client.sellerId}/claims`, {
          query: { startDate, endDate, claimItemStatus, page, size },
        }),
      TrendyolClaimPage,
      CLAIMS_PAGING,
    );
  }
}
