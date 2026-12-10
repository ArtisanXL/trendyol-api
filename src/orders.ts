import type { TrendyolClient } from "./client.ts";
import {
  type CallOptions,
  callEndpoint,
  defineEndpoint,
  json,
  noBody,
  raw,
  type WriteOptions,
} from "./endpoint.ts";
import {
  boolean,
  dateWindow,
  finite,
  integer,
  list,
  lookbackOf,
  looseId,
  nonEmptyString,
  nullish,
  object,
  oneOf,
  optional,
  parseInput,
  pattern,
  positiveId,
  refine,
  string,
  text,
} from "./input.ts";
import { TrendyolOrderStreamPage } from "./order-schemas.ts";
import { parseSplitResult, type TrendyolSplitResult } from "./order-split-schemas.ts";
import { type TrendyolCommonLabel, TrendyolCommonLabelResponse } from "./order-write-schemas.ts";
import { iterateStream, type StreamIterateOptions, type StreamResult } from "./pagination.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";

export const ORDER_STREAM_MAX_SIZE = 200;
export const ORDER_STREAM_MAX_WINDOW_DAYS = 14;
/** Trendyol asks for at least this much time between stream calls. */
export const ORDER_STREAM_MIN_INTERVAL_MS = 5_000;

export interface OrderStreamQuery {
  /** Epoch milliseconds, by last modification. The window may span at most 14 days. */
  lastModifiedStartDate: number;
  lastModifiedEndDate: number;
  /** Restrict to these package item statuses. Without it Trendyol also returns cancelled packages. */
  packageItemStatuses?: readonly string[];
  /** 1 to 200. */
  size?: number;
}

/** Documented `reasonId` values of `cancelOrderPackageItem`. Suggestions only: any positive whole number is sent. */
export const UNSUPPLIED_REASON_IDS = [500, 501, 502, 504, 505, 506] as const;
export type UnsuppliedReasonId = (typeof UNSUPPLIED_REASON_IDS)[number];

type OpenReasonId = UnsuppliedReasonId | (number & {});

/** Documented `cargoProvider` values of `changeCargoProvider`. Suggestions only: stage also accepts UPSMP, MARSMP, OCTOMP and more. */
export const CARGO_PROVIDER_CODES = [
  "YKMP",
  "ARASMP",
  "SURATMP",
  "HOROZMP",
  "DHLECOMMP",
  "PTTMP",
  "CEVAMP",
  "TEXMP",
  "KOLAYGELSINMP",
  "CEVATEDARIK",
] as const;
export type CargoProviderCode = (typeof CARGO_PROVIDER_CODES)[number];

type OpenCargoProvider = CargoProviderCode | (string & {});
const CARGO_PROVIDER_PATTERN = /^[A-Z0-9]{2,32}$/;

/**
 * A Trendyol line id as given to a write: a number, or the string the client returns when reading
 * (`TrendyolOrderLine.lineId`). A string must be digits only and within the safe integer range. The id is
 * always sent as a JSON number.
 */
export type LineId = number | string;

/** A package line with the quantity that the call applies to. `lineId` may be passed as read. */
export interface PackageLineQuantity {
  lineId: LineId;
  quantity: number;
}

export interface UpdatePackageStatusInput {
  /** `Picking` or `Invoiced`. */
  status: "Picking" | "Invoiced";
  /** The docs do not say whether it is required; stage refuses a call without it, so it is required here. */
  lines: readonly PackageLineQuantity[];
  /** Only with `Invoiced`; sent as `params.invoiceNumber`. */
  invoiceNumber?: string;
}

export interface CancelPackageItemInput {
  lines: readonly PackageLineQuantity[];
  reasonId: OpenReasonId;
}

export interface BoxInfoInput {
  /** Volumetric weight. */
  deci?: number;
  boxQuantity?: number;
}

export interface LaborCost {
  /** The line id, as read (string) or as a number. */
  orderLineId: LineId;
  /** Cost of one single item. */
  laborCostPerItem: number;
}

export interface CreateCommonLabelInput {
  /** Only `ZPL` is documented. Default `ZPL`. */
  format?: "ZPL";
  boxQuantity?: number;
  /** Unit not stated in the docs. */
  volumetricHeight?: number;
}

/** Documented bounds of `digitalCode`. */
export const DIGITAL_CODE_MIN_LENGTH = 6;
export const DIGITAL_CODE_MAX_LENGTH = 120;

export interface SplitByQuantityPackages {
  /** One entry per package to create; the lines left out end up together in a package of their own. */
  packages: readonly { lines: readonly PackageLineQuantity[] }[];
  lineQuantities?: never;
}

export interface SplitByQuantityLines {
  /** Per line, one quantity per package to cut off it (each at least 1). */
  lineQuantities: readonly { lineId: LineId; quantities: readonly number[] }[];
  packages?: never;
}

export type SplitByQuantityInput = SplitByQuantityPackages | SplitByQuantityLines;

export interface AlternativeDeliveryInput {
  /** `true` when `trackingInfo` is the customer's phone number, `false` for a link or other tracking text. */
  isPhoneNumber: boolean;
  trackingInfo: string;
  boxQuantity?: number;
  deci?: number;
  /**
   * Digital goods only: 6 to 120 characters, needs `isPhoneNumber: true` and a "Digital Goods" package.
   * Length is counted in UTF-16 code units; whether Trendyol counts characters or bytes is unconfirmed.
   */
  digitalCode?: string;
}

const nonNegative = finite({ min: 0 });
const commaFreeText = refine(nonEmptyString(), (value) =>
  value.includes(",") ? "must not contain a comma" : undefined,
);
const packageLines = list(object({ lineId: looseId, quantity: positiveId }), { min: 1 });

// One declaration per endpoint: method, path template, kind, pacing and response live here, once.
const PACKAGE = "order/sellers/{sellerId}/shipment-packages/{packageId}";

/**
 * Every endpoint this module declares, keyed by operation name (docs/endpoints.md). Internal: read by the
 * endpoint registry, and no entry point exports it.
 * @internal
 */
export const ORDER_ENDPOINTS = {
  getShipmentPackagesStream: defineEndpoint({
    method: "GET",
    path: "order/sellers/{sellerId}/orders/stream",
    kind: "read",
    // Trendyol documents no service group for the stream; it asks for a gap between calls instead.
    pacing: ENDPOINT_PACING,
    minIntervalMs: ORDER_STREAM_MIN_INTERVAL_MS,
    response: json(TrendyolOrderStreamPage),
  }),
  updatePackageStatus: defineEndpoint({
    method: "PUT",
    path: PACKAGE,
    kind: "write",
    pacing: "order-package-status",
    numeric: ["packageId"],
    response: noBody,
  }),
  cancelOrderPackageItem: defineEndpoint({
    method: "PUT",
    path: "order/sellers/{sellerId}/shipment-packages/{packageId}/items/unsupplied",
    kind: "write",
    pacing: "order-split",
    numeric: ["packageId"],
    response: noBody,
  }),
  updateBoxInfo: defineEndpoint({
    method: "PUT",
    path: "order/sellers/{sellerId}/shipment-packages/{packageId}/box-info",
    kind: "write",
    pacing: "order-split",
    numeric: ["packageId"],
    response: noBody,
  }),
  changeCargoProvider: defineEndpoint({
    method: "PUT",
    path: "order/sellers/{sellerId}/shipment-packages/{packageId}/cargo-providers",
    kind: "write",
    pacing: "order-split",
    numeric: ["packageId"],
    response: noBody,
  }),
  updateWarehouse: defineEndpoint({
    method: "PUT",
    path: "order/sellers/{sellerId}/shipment-packages/{packageId}/warehouse",
    kind: "write",
    pacing: "order-package-status",
    numeric: ["packageId"],
    response: noBody,
  }),
  updateLaborCosts: defineEndpoint({
    method: "PUT",
    path: "order/sellers/{sellerId}/shipment-packages/{packageId}/labor-costs",
    kind: "write",
    // Trendyol documents no service group for it: the per-endpoint window is intentional.
    pacing: ENDPOINT_PACING,
    numeric: ["packageId"],
    response: noBody,
  }),
  createCommonLabel: defineEndpoint({
    method: "POST",
    path: "sellers/{sellerId}/common-label/{cargoTrackingNumber}",
    kind: "write",
    pacing: "common-label",
    numeric: ["cargoTrackingNumber"],
    response: noBody,
  }),
  getCommonLabel: defineEndpoint({
    method: "GET",
    path: "sellers/{sellerId}/common-label/{cargoTrackingNumber}",
    // A plain read: a lost response leaves nothing unknown. It still takes `WriteOptions` (signal, retry),
    // which are valid for reads too.
    kind: "read",
    pacing: "common-label",
    numeric: ["cargoTrackingNumber"],
    response: json(TrendyolCommonLabelResponse),
  }),
  // A malformed split body must not throw: the write already happened, so `parseSplitResult` never throws.
  splitShipmentPackage: defineEndpoint({
    method: "POST",
    path: "order/sellers/{sellerId}/shipment-packages/{packageId}/split",
    kind: "write",
    pacing: "order-split",
    numeric: ["packageId"],
    response: raw(parseSplitResult),
  }),
  multiSplitShipmentPackage: defineEndpoint({
    method: "POST",
    path: "order/sellers/{sellerId}/shipment-packages/{packageId}/multi-split",
    kind: "write",
    pacing: "order-split",
    numeric: ["packageId"],
    response: raw(parseSplitResult),
  }),
  splitMultiPackagesByQuantity: defineEndpoint({
    method: "POST",
    path: "order/sellers/{sellerId}/shipment-packages/{packageId}/split-packages",
    kind: "write",
    pacing: "order-split",
    numeric: ["packageId"],
    response: raw(parseSplitResult),
  }),
  splitShipmentPackageByQuantity: defineEndpoint({
    method: "POST",
    path: "order/sellers/{sellerId}/shipment-packages/{packageId}/quantity-split",
    kind: "write",
    pacing: "order-split",
    numeric: ["packageId"],
    response: raw(parseSplitResult),
  }),
  deliveredByService: defineEndpoint({
    method: "PUT",
    path: "order/sellers/{sellerId}/shipment-packages/{packageId}/delivered-by-service",
    kind: "write",
    pacing: "order-split",
    numeric: ["packageId"],
    response: noBody,
  }),
  processAlternativeDelivery: defineEndpoint({
    method: "PUT",
    path: "order/sellers/{sellerId}/shipment-packages/{packageId}/alternative-delivery",
    kind: "write",
    pacing: "order-package-status",
    numeric: ["packageId"],
    response: noBody,
  }),
  manualDeliverByPackageId: defineEndpoint({
    method: "PUT",
    path: "order/sellers/{sellerId}/shipment-packages/{packageId}/manual-deliver",
    kind: "write",
    pacing: "order-alt-delivery-final",
    numeric: ["packageId"],
    response: noBody,
  }),
  manualReturnByPackageId: defineEndpoint({
    method: "PUT",
    path: "order/sellers/{sellerId}/shipment-packages/{packageId}/manual-return",
    kind: "write",
    pacing: "order-alt-delivery-final",
    numeric: ["packageId"],
    response: noBody,
  }),
  manualDeliverByTrackingNumber: defineEndpoint({
    method: "PUT",
    path: "order/sellers/{sellerId}/manual-deliver/{cargoTrackingNumber}",
    kind: "write",
    pacing: "order-alt-delivery-final",
    numeric: ["cargoTrackingNumber"],
    response: noBody,
  }),
  manualReturnByTrackingNumber: defineEndpoint({
    method: "PUT",
    path: "order/sellers/{sellerId}/manual-return/{cargoTrackingNumber}",
    kind: "write",
    pacing: "order-alt-delivery-final",
    numeric: ["cargoTrackingNumber"],
    response: noBody,
  }),
} as const;

/**
 * Order packages through the cursor-based stream endpoint. The paged v2 endpoint stops at 10,000
 * records and is deliberately not offered.
 */
export class OrdersApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  async getPackagesStream(
    query: OrderStreamQuery & { nextCursor?: string },
    options?: CallOptions,
  ): Promise<TrendyolOrderStreamPage> {
    const { lastModifiedStartDate, lastModifiedEndDate, size, nextCursor, packageItemStatuses } =
      this.#streamQuery(query);
    return callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.getShipmentPackagesStream,
      {
        query: {
          lastModifiedStartDate,
          lastModifiedEndDate,
          size,
          nextCursor,
          packageItemStatuses: packageItemStatuses?.length
            ? packageItemStatuses.join(",")
            : undefined,
        },
      },
      options,
    );
  }

  /**
   * Walks the stream. A stored `nextCursor` only resumes with the same query. `signal` and `retry` reach every
   * page; an aborted signal rejects with its reason before the next page.
   */
  async *iteratePackagesStream(
    query: OrderStreamQuery,
    options: StreamIterateOptions = {},
  ): AsyncGenerator<StreamResult<TrendyolOrderStreamPage>> {
    const size = query.size ?? ORDER_STREAM_MAX_SIZE;
    // Checked once before any page, so an input error wins over an aborted signal (each page checks again).
    this.#streamQuery({ ...query, size });
    yield* iterateStream(
      (nextCursor, callOptions) =>
        this.getPackagesStream({ ...query, size, ...(nextCursor && { nextCursor }) }, callOptions),
      options,
    );
  }

  /** Checks a stream query (window, size, cursor, statuses) before any request. */
  #streamQuery(query: OrderStreamQuery & { nextCursor?: string }) {
    const { packageItemStatuses, size, nextCursor } = query;
    const { lastModifiedStartDate, lastModifiedEndDate } = parseInput(
      dateWindow({
        required: true,
        keys: ["lastModifiedStartDate", "lastModifiedEndDate"],
        maxDays: ORDER_STREAM_MAX_WINDOW_DAYS,
        lookback: lookbackOf(this.#client),
      }),
      query,
      "query",
    );
    parseInput(
      object({
        size: optional(integer({ min: 1, max: ORDER_STREAM_MAX_SIZE })),
        nextCursor: nullish(nonEmptyString()),
        packageItemStatuses: nullish(list(commaFreeText)),
      }),
      { size, nextCursor, packageItemStatuses },
      "query",
    );
    return { lastModifiedStartDate, lastModifiedEndDate, size, nextCursor, packageItemStatuses };
  }

  /**
   * Moves a package to `Picking` or `Invoiced`; the new status shows in the order stream a moment later.
   * Resolves when Trendyol answers 200 (no body). Never retried after a 5xx or network error
   * (`outcomeUnknown`): read the package back before sending again. `invoiceNumber` is any non-empty string.
   * Line ids may be given as read, as a string or a number ({@link LineId}).
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async updatePackageStatus(
    packageId: number | string,
    input: UpdatePackageStatusInput,
    options: WriteOptions = {},
  ): Promise<void> {
    const { status, lines, invoiceNumber } = parseInput(
      refine(
        object({
          status: oneOf(["Picking", "Invoiced"]),
          lines: packageLines,
          invoiceNumber: optional(text()),
        }),
        ({ status, invoiceNumber }) =>
          invoiceNumber !== undefined && status !== "Invoiced"
            ? "has `invoiceNumber`, which is only allowed with status `Invoiced`"
            : undefined,
      ),
      input,
      "input",
    );
    await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.updatePackageStatus,
      {
        params: { packageId },
        body: { status, lines, params: invoiceNumber === undefined ? {} : { invoiceNumber } },
      },
      options,
    );
  }

  /**
   * Reports lines the seller cannot supply ("unable to supply"). The package is cancelled and Trendyol
   * creates a new one under the same order number, with a new package id. Irreversible.
   * Line ids may be given as read, as a string or a number ({@link LineId}).
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async cancelOrderPackageItem(
    packageId: number | string,
    input: CancelPackageItemInput,
    options: WriteOptions = {},
  ): Promise<void> {
    const { lines, reasonId } = parseInput(
      object({ lines: packageLines, reasonId: positiveId }),
      input,
      "input",
    );
    await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.cancelOrderPackageItem,
      { params: { packageId }, body: { lines, reasonId } },
      options,
    );
  }

  /**
   * Sets the volumetric weight and box count of a package. Stage accepts it only for CEVAMP, UPSMP, HOROZMP,
   * CEVATEDARIK, MARSMP, OCTOMP, STARLINKSHB, FLOWPL and BIRGUNDEMP packages, wants both values positive, a
   * minimum `deci` above 10 (30 passed), and refuses a second assignment. The docs mark neither field required,
   * but stage's message asks for positive values, so an empty call and a non-positive `deci` are refused locally.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async updateBoxInfo(
    packageId: number | string,
    input: BoxInfoInput,
    options: WriteOptions = {},
  ): Promise<void> {
    const { deci, boxQuantity } = parseInput(
      refine(
        object({ deci: optional(finite({ positive: true })), boxQuantity: optional(positiveId) }),
        ({ deci, boxQuantity }) =>
          deci === undefined && boxQuantity === undefined
            ? "needs `deci`, `boxQuantity` or both"
            : undefined,
      ),
      input,
      "input",
    );
    await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.updateBoxInfo,
      { params: { packageId }, body: { deci, boxQuantity } },
      options,
    );
  }

  /**
   * Changes the cargo provider of a package. The docs do not say which package statuses allow it. Stage
   * allows one change per package every 5 minutes (409, error code RTE003), even to the same provider.
   * Stage (2026-12-07): `TEXMP` answers 409 `CPE007` (the package cannot travel with Trendyol Express
   * Marketplace); a package in a status that does not allow a change answers 400
   * `shipment.package.update.provider.statusnoteligible`. `ARASMP` answered 200 several times (2026-12-03 and
   * 2026-12-07); stage-checked (ADR-0008).
   */
  async changeCargoProvider(
    packageId: number | string,
    cargoProvider: OpenCargoProvider,
    options: WriteOptions = {},
  ): Promise<void> {
    parseInput(
      pattern(CARGO_PROVIDER_PATTERN, "an upper-case provider code"),
      cargoProvider,
      "cargoProvider",
    );
    await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.changeCargoProvider,
      { params: { packageId }, body: { cargoProvider } },
      options,
    );
  }

  /**
   * Assigns a package to a warehouse. Only for packages in Created, Invoiced or Picking status.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async updateWarehouse(
    packageId: number | string,
    warehouseId: number,
    options: WriteOptions = {},
  ): Promise<void> {
    parseInput(positiveId, warehouseId, "warehouseId");
    await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.updateWarehouse,
      { params: { packageId }, body: { warehouseId } },
      options,
    );
  }

  /**
   * Sets the labor cost per item for lines of a package. Trendyol documents no rate limit group for it, so
   * the default per-endpoint pacing applies. Stage (2026-12-07) always answered 400 with the key
   * `product.category.is.not.eligible.for.labor.cost.status.invalid` (message "product category is eligible
   * for labor cost"), whatever the package status (Created, Picking, Invoiced, Shipped), the number of
   * lines or the cost. Every stage test-order line comes back in category 626, so no eligible package could
   * be made and the success path is unverified. An unknown line is a 404 (2026-12-03).
   * `orderLineId` may be given as read, as a string or a number ({@link LineId}).
   * @experimental Success path unverified on stage as of 2026-12-07 (ADR-0008, #38).
   */
  async updateLaborCosts(
    packageId: number | string,
    costs: readonly LaborCost[],
    options: WriteOptions = {},
  ): Promise<void> {
    const body = parseInput(
      list(object({ orderLineId: looseId, laborCostPerItem: nonNegative }), { min: 1 }),
      costs,
      "costs",
    );
    await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.updateLaborCosts,
      { params: { packageId }, body },
      options,
    );
  }

  /**
   * Asks Trendyol to issue the common label of a cargo tracking number (TEX and Trendyol-paid Aras Kargo).
   * Resolves on 200; read the label with {@link getCommonLabel}. Stage-checked on 2026-12-07 (ADR-0008):
   * 200 for Aras Kargo (`ARASMP`) packages, repeatable (a second call answers 200 again) and also without
   * input, but not every time. Some Aras packages answered 400 first and 200 30 s later, one stayed 400
   * in Created and Invoiced; the condition is not identified. PTT packages always answered 400
   * `PACKAGE_STATUS_NOT_VALID` (error body `{ error: { status, errors: [{ code, type, title }] } }`),
   * and so does a Shipped Aras package. TEX is not reachable on stage (`changeCargoProvider` to `TEXMP`
   * answers 409 `CPE007`). Pass a tracking number above 2^53 as a string: such a number has lost digits and
   * is refused.
   */
  async createCommonLabel(
    cargoTrackingNumber: number | string,
    input: CreateCommonLabelInput = {},
    options: WriteOptions = {},
  ): Promise<void> {
    const {
      format = "ZPL",
      boxQuantity,
      volumetricHeight,
    } = parseInput(
      object({
        format: optional(oneOf(["ZPL"])),
        boxQuantity: optional(positiveId),
        volumetricHeight: optional(nonNegative),
      }),
      input,
      "input",
    );
    await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.createCommonLabel,
      { params: { cargoTrackingNumber }, body: { format, boxQuantity, volumetricHeight } },
      options,
    );
  }

  /**
   * Reads the common labels of a cargo tracking number: one per parcel. "Not ready" is not documented, so
   * the call is a plain read: an empty `data` (or none) resolves with `[]`, and an HTTP error status
   * (the docs list 400, 401 and, in an example, 404) throws `TrendyolApiError`. Poll it yourself after
   * {@link createCommonLabel}. `label` is a ZPL string (stage, 2026-12-07: `format: "ZPL"`, plus
   * `labelType: "CARGO"` for Aras packages; the label carries a literal `${barcode}` placeholder). On
   * 2026-12-03 stage seemed to send a PDF link; that was not reproduced. Stage answers 200 for any numeric
   * tracking number, also one that belongs to no package, always with one canned label, so it never showed
   * an empty or "not ready" answer; a non-numeric number is a 500. Stage-checked on 2026-12-07 (ADR-0008).
   * Pass a tracking number above 2^53 as a string: such a number has lost digits and is refused.
   */
  async getCommonLabel(
    cargoTrackingNumber: number | string,
    options: WriteOptions = {},
  ): Promise<TrendyolCommonLabel[]> {
    const response = await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.getCommonLabel,
      { params: { cargoTrackingNumber } },
      options,
    );
    return response.data;
  }

  /**
   * Splits lines off a package. One group sends `/split`, several groups send `/multi-split` (one new
   * package per group); both leave the original `UnPacked`, and lines left out of every group move
   * together into a package of their own. Only Created, Picking and Invoiced packages can be split.
   * Line ids may be given as read, as a string or a number ({@link LineId}).
   *
   * Every call creates new packages, so it is NOT safe to repeat: it is retried only after a 429 (pass
   * `retry: false` to turn that off). After ANY 5xx (502 and 504 included; stage even answered 500 to
   * validation failures, so a 5xx does not prove nothing happened), a timeout or network error
   * (`outcomeUnknown`), read the order stream (`originPackageIds`) before sending again.
   * Stage answers 200 with an empty body and no id header, so `newPackageIds` is empty there.
   *
   * Server rules seen on stage on 2026-12-07 (not enforced here, ADR-0003; Trendyol documents none of them
   * as a limit): a 400 `fulfillment.api.split.is.not.valid.request.generated.the.same.package` comes when
   * ONE group holds every line of the package; several groups that together cover all lines are accepted.
   * A line id repeated across groups is a 400 `fulfillment.api.split.is.not.valid.request.contains.recurring.order.line.item.ids`;
   * repeated inside one group it is accepted. On `/multi-split` an unknown line id is a 404 `orders.not.found` (2026-12-03: 500; `/split` was not tried with one).
   * A package that is not splittable answers 400 `fulfillment.api.split.is.not.valid.shipment.package.not.available.for.split`.
   * Stage-checked on 2026-12-07 (ADR-0008).
   */
  async splitPackageByLines(
    packageId: number | string,
    groups: readonly (readonly LineId[])[],
    options: WriteOptions = {},
  ): Promise<TrendyolSplitResult> {
    const lineIdGroups = parseInput(list(list(looseId, { min: 1 }), { min: 1 }), groups, "groups");
    const [only, ...rest] = lineIdGroups;
    if (rest.length === 0) {
      return callEndpoint(
        this.#client,
        ORDER_ENDPOINTS.splitShipmentPackage,
        { params: { packageId }, body: { orderLineIds: only } },
        options,
      );
    }
    return callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.multiSplitShipmentPackage,
      {
        params: { packageId },
        body: { splitGroups: lineIdGroups.map((orderLineIds) => ({ orderLineIds })) },
      },
      options,
    );
  }

  /**
   * Splits a package by quantity. Pass `packages` to describe each new package by its lines and
   * quantities (`/split-packages`), or `lineQuantities` to cut quantities off single lines
   * (`/quantity-split`). Same safety rules as {@link splitPackageByLines}: not safe to repeat, only a 429
   * is retried, and after ANY 5xx or `outcomeUnknown` read the order stream (`originPackageIds`) before
   * resending. Stage returns no new package ids.
   * Line ids may be given as read, as a string or a number ({@link LineId}).
   *
   * Server rules seen on stage on 2026-12-07 (not enforced here): a quantity above the line quantity
   * is a 400 `fulfillment.api.split.is.not.valid.request.generated.the.same.package` (2026-12-03: 500, not
   * reproducible, and nothing was left half-split); a sum above the line quantity is clamped
   * (`[2, 2]` on a line of 3 gave packages of 2 and 1); `[200, 100]` on a line of 500 gave 200, 100 and
   * a remainder of 200. An unknown line id is a 400 `fulfillment.api.split.request.order.line.id.empty`
   * on `lineQuantities` (`/quantity-split`) and the same-package 400 on `packages` (`/split-packages`).
   * Stage-checked on 2026-12-07 (ADR-0008).
   */
  async splitPackageByQuantity(
    packageId: number | string,
    input: SplitByQuantityInput,
    options: WriteOptions = {},
  ): Promise<TrendyolSplitResult> {
    const { packages, lineQuantities } = parseInput(
      refine(
        object({
          packages: optional(list(object({ lines: packageLines }), { min: 1 })),
          lineQuantities: optional(
            list(object({ lineId: looseId, quantities: list(positiveId, { min: 1 }) }), {
              min: 1,
            }),
          ),
        }),
        ({ packages, lineQuantities }) =>
          (packages === undefined) === (lineQuantities === undefined)
            ? "needs exactly one of `packages` and `lineQuantities`"
            : undefined,
      ),
      input,
      "input",
    );
    if (packages !== undefined) {
      const splitPackages = packages.map((pkg) => ({
        packageDetails: pkg.lines.map(({ lineId, quantity }) => ({
          orderLineId: lineId,
          quantities: quantity,
        })),
      }));
      return callEndpoint(
        this.#client,
        ORDER_ENDPOINTS.splitMultiPackagesByQuantity,
        { params: { packageId }, body: { splitPackages } },
        options,
      );
    }
    const quantitySplit = (lineQuantities ?? []).map((entry) => ({
      orderLineId: entry.lineId,
      quantities: entry.quantities,
    }));
    return callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.splitShipmentPackageByQuantity,
      { params: { packageId }, body: { quantitySplit } },
      options,
    );
  }

  /**
   * Marks a package as shipped by the authorized service ("Tedarikçi Öder" carriers, such as Horoz
   * Lojistik); callable until the package ships (documented, not stage-checked). Stage answered 200 for
   * a Horoz package in Picking and 400 `shipment.package.is.not.eligible.to.delivered.by.service` for a
   * Kolay Gelsin package; other carriers were not tried.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async deliveredByService(packageId: number | string, options: WriteOptions = {}): Promise<void> {
    await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.deliveredByService,
      { params: { packageId } },
      options,
    );
  }

  /**
   * Ships a package outside the cargo flow (alternative delivery): the package moves to Shipped. Digital
   * goods use the same call with `digitalCode`. The reference lists a separate `alternative-delivery-digital`
   * path; stage answers an empty 401 for it, which means "no such route" (a made-up path answers the same,
   * 2026-12-07), so the guide's single path is used. Stage accepted `isPhoneNumber: false`
   * with a link (the guide says `true` always), and a call without `params`; `params` is sent empty anyway.
   * Resolves on 200 (no body documented). Not retried after a 5xx or network error (`outcomeUnknown`).
   * @experimental The physical path is stage-checked (200, 2026-12-03 and 2026-12-07; the package moves to
   * the `Alternative Delivery` provider and Shipped). The digital success path is unverified: on a physical
   * package `digitalCode` answers 400 `digital.good.business.unit.not.valid` and the stage test-order
   * gateway only makes "Temizlik" packages (ADR-0008, #38).
   */
  async processAlternativeDelivery(
    packageId: number | string,
    input: AlternativeDeliveryInput,
    options: WriteOptions = {},
  ): Promise<void> {
    const { isPhoneNumber, trackingInfo, boxQuantity, deci, digitalCode } = parseInput(
      refine(
        object({
          isPhoneNumber: boolean,
          trackingInfo: text(),
          boxQuantity: optional(positiveId),
          deci: optional(nonNegative),
          digitalCode: optional(
            string({ min: DIGITAL_CODE_MIN_LENGTH, max: DIGITAL_CODE_MAX_LENGTH }),
          ),
        }),
        ({ isPhoneNumber, digitalCode }) =>
          digitalCode !== undefined && !isPhoneNumber
            ? "has `digitalCode`, which needs `isPhoneNumber: true`"
            : undefined,
      ),
      input,
      "input",
    );
    await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.processAlternativeDelivery,
      {
        params: { packageId },
        body: {
          isPhoneNumber,
          trackingInfo,
          params: digitalCode === undefined ? {} : { digitalCode },
          boxQuantity,
          deci,
        },
      },
      options,
    );
  }

  /**
   * Marks an alternative-delivery package as delivered (Trendyol also does it after 3 business days).
   * Stage refuses packages that are not alternative delivery (400) and, right after shipping, ones that
   * shipped less than six hours ago (400 `shipment.package.date.is.unavailable.to.be.delivered`) or already
   * returned (400 `shipment.package.status.is.unavailable.to.be.delivered`). The reference path
   * `manual-invoice-delivery` answers an empty 401 on stage (no such route, as for a made-up path); the guide
   * path `manual-deliver` is used. A 200 was seen on 2026-12-03 only; on 2026-12-07 every call hit a
   * business-rule 400 (ADR-0008).
   */
  async manualDeliverByPackageId(
    packageId: number | string,
    options: WriteOptions = {},
  ): Promise<void> {
    await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.manualDeliverByPackageId,
      { params: { packageId } },
      options,
    );
  }

  /**
   * Same as {@link manualDeliverByPackageId}, addressed by cargo tracking number (guide path
   * `/order/sellers/{sellerId}/manual-deliver/{n}`; the reference path answers an empty 401 on stage, which
   * means no such route). Same stage rules as {@link manualDeliverByPackageId}. Pass the
   * tracking number as a string: a number above 2^53 loses digits and is refused. It must be digits-only
   * (every stage tracking number is, ADR-0004).
   */
  async manualDeliverByTrackingNumber(
    cargoTrackingNumber: number | string,
    options: WriteOptions = {},
  ): Promise<void> {
    await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.manualDeliverByTrackingNumber,
      { params: { cargoTrackingNumber } },
      options,
    );
  }

  /**
   * Marks a Shipped alternative-delivery package as returned undelivered. Stage refuses other carriers (400).
   * Stage-checked on 2026-12-07: 200 (ADR-0008).
   */
  async manualReturnByPackageId(
    packageId: number | string,
    options: WriteOptions = {},
  ): Promise<void> {
    await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.manualReturnByPackageId,
      { params: { packageId } },
      options,
    );
  }

  /**
   * Same as {@link manualReturnByPackageId}, addressed by cargo tracking number (guide path
   * `/order/sellers/{sellerId}/manual-return/{n}`; the reference path answers an empty 401 on stage, which
   * means no such route). Stage-checked on 2026-12-07: 200 (ADR-0008). Pass the
   * tracking number as a string, digits-only, as for {@link manualDeliverByTrackingNumber}.
   */
  async manualReturnByTrackingNumber(
    cargoTrackingNumber: number | string,
    options: WriteOptions = {},
  ): Promise<void> {
    await callEndpoint(
      this.#client,
      ORDER_ENDPOINTS.manualReturnByTrackingNumber,
      { params: { cargoTrackingNumber } },
      options,
    );
  }
}
