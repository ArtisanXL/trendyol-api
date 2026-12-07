import type { TrendyolClaimIssueReason, TrendyolClaimItemAudit } from "./claim-extras-schemas.ts";
import {
  TrendyolClaimIssueReasons,
  TrendyolClaimItemAudits,
  TrendyolCompensationTicketPage,
} from "./claim-extras-schemas.ts";
import { TrendyolCreatedClaim } from "./claim-write-schemas.ts";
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
import { buildPath } from "./path.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";
import { assertPositiveId, signalOption, type WriteOptions } from "./write-input.ts";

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

export interface WriteCallOptions extends WriteOptions {
  /** `false` throws on the first 429 instead of waiting and resending (ADR-0002). */
  retry?: boolean;
}

function callOptions(options: WriteCallOptions): { signal?: AbortSignal; retry?: boolean } {
  return {
    ...signalOption(options.signal),
    ...(options.retry !== undefined && { retry: options.retry }),
  };
}

function assertString(value: unknown, name: string): asserts value is string {
  if (typeof value !== "string") throw new TrendyolRequestError(`\`${name}\` must be a string`);
}

function assertText(value: unknown, name: string): asserts value is string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TrendyolRequestError(`\`${name}\` must be a non-empty string`);
  }
}

function assertInteger(value: unknown, name: string): asserts value is number {
  if (!Number.isSafeInteger(value)) {
    throw new TrendyolRequestError(`\`${name}\` must be a whole number`);
  }
}

function assertOptional(
  value: unknown,
  name: string,
  check: (value: unknown, name: string) => void,
): void {
  if (value !== undefined) check(value, name);
}

function assertBoolean(value: unknown, name: string): void {
  if (typeof value !== "boolean") throw new TrendyolRequestError(`\`${name}\` must be a boolean`);
}

function claimIdSegment(claimId: unknown): string {
  assertText(claimId, "claimId");
  return claimId;
}

function claimBody(input: CreateClaimInput) {
  if (typeof input !== "object" || input === null) {
    throw new TrendyolRequestError("`input` must be an object");
  }
  const { orderNumber, claimItems, customerId, excludeListing, forcePackageCreation } = input;
  assertString(orderNumber, "orderNumber");
  if (!Array.isArray(claimItems) || claimItems.length === 0) {
    throw new TrendyolRequestError("`claimItems` must be a non-empty array");
  }
  assertOptional(customerId, "customerId", assertInteger);
  assertOptional(excludeListing, "excludeListing", assertBoolean);
  assertOptional(forcePackageCreation, "forcePackageCreation", assertBoolean);
  assertOptional(input.shipmentCompanyId, "shipmentCompanyId", assertInteger);
  return {
    orderNumber,
    claimItems: claimItems.map((item) => {
      if (typeof item !== "object" || item === null) {
        throw new TrendyolRequestError("Each claim item must be an object");
      }
      assertString(item.barcode, "barcode");
      assertPositiveId(item.quantity, "quantity");
      assertInteger(item.reasonId, "reasonId");
      assertOptional(item.customerNote, "customerNote", assertString);
      return {
        barcode: item.barcode,
        quantity: item.quantity,
        reasonId: item.reasonId,
        customerNote: item.customerNote,
      };
    }),
    customerId,
    excludeListing,
    forcePackageCreation,
    shipmentCompanyId: input.shipmentCompanyId,
  };
}

function claimItemIdList(ids: unknown, name: string): string[] {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new TrendyolRequestError(`\`${name}\` must be a non-empty array`);
  }
  return ids.map((value) => {
    if (typeof value === "number") {
      assertInteger(value, name);
      return String(value);
    }
    assertText(value, name);
    return value;
  });
}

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

  /**
   * Creates a return claim for an order package that came without a return code. Not retried on 5xx or
   * network errors: if the error has `outcomeUnknown`, read the claims back before sending again.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async createClaim(
    input: CreateClaimInput,
    options: WriteCallOptions = {},
  ): Promise<TrendyolCreatedClaim> {
    const body = claimBody(input);
    const payload = await this.#client.post(
      buildPath("order/sellers/{sellerId}/claims/create", { sellerId: this.#client.sellerId }),
      { body, ...callOptions(options), pacing: ENDPOINT_PACING },
    );
    const parsed = TrendyolCreatedClaim.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /**
   * Approves returned claim items. Limited to 5 requests per minute. Stage (2026-12-03): a list with an
   * unknown id fails as a whole (400, nothing approved), a repeated or already approved id is accepted (200),
   * and a claim in `Created` is accepted too, not only `WaitingInAction`.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async approveClaimLineItems(
    claimId: string,
    claimLineItemIds: readonly (string | number)[],
    params: Record<string, string> = {},
    options: WriteCallOptions = {},
  ): Promise<void> {
    const segment = claimIdSegment(claimId);
    const claimLineItemIdList = claimItemIdList(claimLineItemIds, "claimLineItemIds");
    if (typeof params !== "object" || params === null || Array.isArray(params)) {
      throw new TrendyolRequestError("`params` must be an object");
    }
    for (const value of Object.values(params)) {
      if (typeof value !== "string") {
        throw new TrendyolRequestError("`params` values must be strings");
      }
    }
    await this.#client.put(
      buildPath("order/sellers/{sellerId}/claims/{claimId}/items/approve", {
        sellerId: this.#client.sellerId,
        claimId: segment,
      }),
      {
        body: { claimLineItemIdList, params },
        ...callOptions(options),
        pacing: { group: "claims-approve" },
      },
    );
  }

  /**
   * Disputes returned claim items (a "reject request"). Sent as `multipart/form-data` as the reference
   * describes; stage also accepts the three fields as query parameters, as the guide shows. Limited to 5
   * requests per minute. Description and ids travel in the body, never in the URL. Stage answers 400 for a
   * reason that needs a file (such as 401) when none is attached, and 409 when the claim is not in
   * `WaitingInAction`.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md); still experimental (ADR-0008).
   */
  async createClaimIssue(
    claimId: string,
    input: CreateClaimIssueInput,
    options: WriteCallOptions = {},
  ): Promise<void> {
    const segment = claimIdSegment(claimId);
    if (typeof input !== "object" || input === null) {
      throw new TrendyolRequestError("`input` must be an object");
    }
    const { claimIssueReasonId, description, files = [] } = input;
    assertInteger(claimIssueReasonId, "claimIssueReasonId");
    const ids = claimItemIdList(input.claimItemIds, "claimItemIds");
    if (ids.some((value) => value.includes(","))) {
      throw new TrendyolRequestError("`claimItemIds` entries must not contain a comma");
    }
    assertString(description, "description");
    if (description.length > CLAIM_ISSUE_DESCRIPTION_MAX_LENGTH) {
      throw new TrendyolRequestError(
        `\`description\` must be at most ${CLAIM_ISSUE_DESCRIPTION_MAX_LENGTH} characters (UTF-16 units)`,
      );
    }
    if (!Array.isArray(files)) throw new TrendyolRequestError("`files` must be an array");
    const form = new FormData();
    form.append("claimIssueReasonId", String(claimIssueReasonId));
    form.append("claimItemIdList", ids.join(","));
    form.append("description", description);
    for (const file of files) {
      if (!(file instanceof Blob)) throw new TrendyolRequestError("`files` must hold File or Blob");
      if (file.size > CLAIM_ISSUE_FILE_MAX_BYTES) {
        throw new TrendyolRequestError("Each file must be at most 5 MB");
      }
      // Stage accepts the part named `files` and answers 400 for `files[]` (docs/endpoints.md, Claims).
      form.append("files", file, file instanceof File ? file.name : "file");
    }
    await this.#client.post(
      buildPath("order/sellers/{sellerId}/claims/{claimId}/issue", {
        sellerId: this.#client.sellerId,
        claimId: segment,
      }),
      { form, ...callOptions(options), pacing: { group: "claims-issue" } },
    );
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
