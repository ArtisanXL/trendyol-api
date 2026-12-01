import type { TrendyolClient } from "./client.ts";
import { assertWindow } from "./dates.ts";
import { TrendyolRequestError } from "./errors.ts";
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

  #listing(query: ClaimsQuery): PagedListing<typeof TrendyolClaimPage> {
    const { startDate, endDate, claimItemStatus } = query;
    if ((startDate === undefined) !== (endDate === undefined)) {
      throw new TrendyolRequestError("`startDate` and `endDate` must be given together");
    }
    if (startDate !== undefined && endDate !== undefined) {
      assertWindow({ startDate, endDate }, { now: this.#client.now() });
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
