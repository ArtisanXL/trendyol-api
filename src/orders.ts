import type { TrendyolClient } from "./client.ts";
import { assertWindow } from "./dates.ts";
import { TrendyolMalformedResponseError, TrendyolRequestError } from "./errors.ts";
import { TrendyolOrderStreamPage } from "./order-schemas.ts";
import { parseSplitResult, type TrendyolSplitResult } from "./order-split-schemas.ts";
import { type TrendyolCommonLabel, TrendyolCommonLabelResponse } from "./order-write-schemas.ts";
import { iterateStream, type StreamIterateOptions, type StreamResult } from "./pagination.ts";
import { buildPath } from "./path.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";
import { assertPositiveId, type WriteOptions, writeRequestOptions } from "./write-input.ts";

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

const PACKAGE_PATH = "order/sellers/{sellerId}/shipment-packages/{packageId}";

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

/** A package line with the quantity that the call applies to. */
export interface PackageLineQuantity {
  lineId: number;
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
  orderLineId: number;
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
  lineQuantities: readonly { lineId: number; quantities: readonly number[] }[];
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

function assertNonNegativeNumber(value: unknown, name: string): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new TrendyolRequestError(`\`${name}\` must be a non-negative finite number`);
  }
}

function assertObject(value: unknown, name: string): asserts value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TrendyolRequestError(`\`${name}\` must be an object`);
  }
}

function lineBody(lines: unknown, name: string): PackageLineQuantity[] {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new TrendyolRequestError(`\`${name}\` must be a non-empty array`);
  }
  return lines.map((line: unknown) => {
    assertObject(line, `${name}[]`);
    assertPositiveId(line.lineId, "lineId");
    assertPositiveId(line.quantity, "quantity");
    return { lineId: line.lineId, quantity: line.quantity };
  });
}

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
  ): Promise<TrendyolOrderStreamPage> {
    const { lastModifiedStartDate, lastModifiedEndDate, packageItemStatuses, size, nextCursor } =
      query;
    assertWindow(
      { startDate: lastModifiedStartDate, endDate: lastModifiedEndDate },
      {
        maxDays: ORDER_STREAM_MAX_WINDOW_DAYS,
        maxLookbackDays: this.#client.maxLookbackDays,
        now: this.#client.now(),
      },
    );
    if (
      size !== undefined &&
      (!Number.isInteger(size) || size < 1 || size > ORDER_STREAM_MAX_SIZE)
    ) {
      throw new TrendyolRequestError(
        `\`size\` must be an integer from 1 to ${ORDER_STREAM_MAX_SIZE}`,
      );
    }
    if (nextCursor === "") throw new TrendyolRequestError("`nextCursor` must not be empty");
    if (packageItemStatuses?.some((status) => status === "" || status.includes(","))) {
      throw new TrendyolRequestError("`packageItemStatuses` entries must be non-empty, comma-free");
    }

    const payload = await this.#client.get(`order/sellers/${this.#client.sellerId}/orders/stream`, {
      query: {
        lastModifiedStartDate,
        lastModifiedEndDate,
        size,
        nextCursor,
        packageItemStatuses: packageItemStatuses?.length
          ? packageItemStatuses.join(",")
          : undefined,
      },
      minIntervalMs: ORDER_STREAM_MIN_INTERVAL_MS,
    });
    const parsed = TrendyolOrderStreamPage.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /** Walks the stream. A stored `nextCursor` only resumes with the same query. */
  iteratePackagesStream(
    query: OrderStreamQuery,
    options: StreamIterateOptions = {},
  ): AsyncGenerator<StreamResult<TrendyolOrderStreamPage>> {
    const size = query.size ?? ORDER_STREAM_MAX_SIZE;
    return iterateStream(
      (nextCursor) => this.getPackagesStream({ ...query, size, ...(nextCursor && { nextCursor }) }),
      options,
    );
  }

  /**
   * Moves a package to `Picking` or `Invoiced`; the new status shows in the order stream a moment later.
   * Resolves when Trendyol answers 200 (no body). Never retried after a 5xx or network error
   * (`outcomeUnknown`): read the package back before sending again. `invoiceNumber` is any non-empty string.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async updatePackageStatus(
    packageId: number | string,
    input: UpdatePackageStatusInput,
    options: WriteOptions = {},
  ): Promise<void> {
    assertObject(input, "input");
    const { status, lines, invoiceNumber } = input;
    if (status !== "Picking" && status !== "Invoiced") {
      throw new TrendyolRequestError("`status` must be `Picking` or `Invoiced`");
    }
    if (invoiceNumber !== undefined) {
      if (status !== "Invoiced") {
        throw new TrendyolRequestError("`invoiceNumber` is only allowed with status `Invoiced`");
      }
      if (typeof invoiceNumber !== "string" || invoiceNumber.trim() === "") {
        throw new TrendyolRequestError("`invoiceNumber` must be a non-empty string");
      }
    }
    await this.#client.put(this.#packagePath(packageId), {
      body: {
        status,
        lines: lineBody(lines, "lines"),
        params: invoiceNumber === undefined ? {} : { invoiceNumber },
      },
      ...writeRequestOptions(options),
      pacing: { group: "order-package-status" },
    });
  }

  /**
   * Reports lines the seller cannot supply ("unable to supply"). The package is cancelled and Trendyol
   * creates a new one under the same order number, with a new package id. Irreversible.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async cancelOrderPackageItem(
    packageId: number | string,
    input: CancelPackageItemInput,
    options: WriteOptions = {},
  ): Promise<void> {
    assertObject(input, "input");
    const { lines, reasonId } = input;
    assertPositiveId(reasonId, "reasonId");
    await this.#client.put(this.#packagePath(packageId, "/items/unsupplied"), {
      body: { lines: lineBody(lines, "lines"), reasonId },
      ...writeRequestOptions(options),
      pacing: { group: "order-split" },
    });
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
    assertObject(input, "input");
    const { deci, boxQuantity } = input;
    if (deci === undefined && boxQuantity === undefined) {
      throw new TrendyolRequestError("Pass `deci`, `boxQuantity` or both");
    }
    if (deci !== undefined && (typeof deci !== "number" || !Number.isFinite(deci) || deci <= 0)) {
      throw new TrendyolRequestError("`deci` must be a positive finite number");
    }
    if (boxQuantity !== undefined) assertPositiveId(boxQuantity, "boxQuantity");
    await this.#client.put(this.#packagePath(packageId, "/box-info"), {
      body: { deci, boxQuantity },
      ...writeRequestOptions(options),
      pacing: { group: "order-split" },
    });
  }

  /**
   * Changes the cargo provider of a package. The docs do not say which package statuses allow it. Stage
   * allows one change per package every 5 minutes (409, error code RTE003), even to the same provider.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async changeCargoProvider(
    packageId: number | string,
    cargoProvider: OpenCargoProvider,
    options: WriteOptions = {},
  ): Promise<void> {
    if (typeof cargoProvider !== "string" || !CARGO_PROVIDER_PATTERN.test(cargoProvider)) {
      throw new TrendyolRequestError("`cargoProvider` must be an upper-case provider code");
    }
    await this.#client.put(this.#packagePath(packageId, "/cargo-providers"), {
      body: { cargoProvider },
      ...writeRequestOptions(options),
      pacing: { group: "order-split" },
    });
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
    assertPositiveId(warehouseId, "warehouseId");
    await this.#client.put(this.#packagePath(packageId, "/warehouse"), {
      body: { warehouseId },
      ...writeRequestOptions(options),
      pacing: { group: "order-package-status" },
    });
  }

  /**
   * Sets the labor cost per item for lines of a package. Trendyol documents no rate limit group for it, so
   * the default per-endpoint pacing applies. Stage only ever refused it (category not eligible), so the
   * success path is unverified.
   * @experimental Run against stage on 2026-12-03 (docs/endpoints.md), but only refusals were seen; still experimental (ADR-0008).
   */
  async updateLaborCosts(
    packageId: number | string,
    costs: readonly LaborCost[],
    options: WriteOptions = {},
  ): Promise<void> {
    if (!Array.isArray(costs) || costs.length === 0) {
      throw new TrendyolRequestError("`costs` must be a non-empty array");
    }
    const body = costs.map((cost: unknown) => {
      assertObject(cost, "costs[]");
      assertPositiveId(cost.orderLineId, "orderLineId");
      assertNonNegativeNumber(cost.laborCostPerItem, "laborCostPerItem");
      return { orderLineId: cost.orderLineId, laborCostPerItem: cost.laborCostPerItem };
    });
    await this.#client.put(this.#packagePath(packageId, "/labor-costs"), {
      body,
      ...writeRequestOptions(options),
      pacing: ENDPOINT_PACING,
      pacingKey: `PUT ${PACKAGE_PATH}/labor-costs`,
    });
  }

  /**
   * Asks Trendyol to issue the common label of a cargo tracking number (TEX and Trendyol-paid Aras Kargo).
   * Resolves on 200; read the label with {@link getCommonLabel}.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async createCommonLabel(
    cargoTrackingNumber: number | string,
    input: CreateCommonLabelInput = {},
    options: WriteOptions = {},
  ): Promise<void> {
    assertObject(input, "input");
    const { format = "ZPL", boxQuantity, volumetricHeight } = input;
    if (format !== "ZPL") throw new TrendyolRequestError("`format` must be `ZPL`");
    if (boxQuantity !== undefined) assertPositiveId(boxQuantity, "boxQuantity");
    if (volumetricHeight !== undefined)
      assertNonNegativeNumber(volumetricHeight, "volumetricHeight");
    await this.#client.post(this.#labelPath(cargoTrackingNumber), {
      body: { format, boxQuantity, volumetricHeight },
      ...writeRequestOptions(options),
      pacing: { group: "common-label" },
    });
  }

  /**
   * Reads the common labels of a cargo tracking number: one per parcel. "Not ready" is not documented, so
   * the call is a plain read: an empty `data` (or none) resolves with `[]`, and an HTTP error status
   * (the docs list 400, 401 and, in an example, 404) throws `TrendyolApiError`. Poll it yourself after
   * {@link createCommonLabel}. `label` is a ZPL string per the docs; stage sends a PDF link.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async getCommonLabel(
    cargoTrackingNumber: number | string,
    options: WriteOptions = {},
  ): Promise<TrendyolCommonLabel[]> {
    const payload = await this.#client.get(this.#labelPath(cargoTrackingNumber), {
      ...writeRequestOptions(options),
      pacing: { group: "common-label" },
    });
    const parsed = TrendyolCommonLabelResponse.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data.data;
  }

  /**
   * Splits lines off a package. One group sends `/split`, several groups send `/multi-split` (one new
   * package per group); both leave the original `UnPacked`, and lines left out of every group move
   * together into a package of their own. Only Created, Picking and Invoiced packages can be split.
   *
   * Every call creates new packages, so it is NOT safe to repeat: it is retried only after a 429 (pass
   * `retry: false` to turn that off). After ANY 5xx (502 and 504 included; stage even answered 500 to
   * validation failures, so a 5xx does not prove nothing happened), a timeout or network error
   * (`outcomeUnknown`), read the order stream (`originPackageIds`) before sending again.
   * `TrendyolResponseTooLargeError` on a 200 does not set `outcomeUnknown` although the split happened.
   * Stage answers 200 with an empty body, so `newPackageIds` is empty there.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async splitPackageByLines(
    packageId: number | string,
    groups: readonly (readonly number[])[],
    options: WriteOptions = {},
  ): Promise<TrendyolSplitResult> {
    if (!Array.isArray(groups) || groups.length === 0) {
      throw new TrendyolRequestError("`groups` must be a non-empty array");
    }
    const lineIdGroups = groups.map((group: unknown) => {
      if (!Array.isArray(group) || group.length === 0) {
        throw new TrendyolRequestError("`groups[]` must be a non-empty array of line ids");
      }
      return group.map((lineId: unknown) => {
        assertPositiveId(lineId, "lineId");
        return lineId;
      });
    });
    const [only, ...rest] = lineIdGroups;
    const payload =
      rest.length === 0
        ? await this.#client.post(this.#packagePath(packageId, "/split"), {
            body: { orderLineIds: only },
            ...writeRequestOptions(options),
            pacing: { group: "order-split" },
          })
        : await this.#client.post(this.#packagePath(packageId, "/multi-split"), {
            body: { splitGroups: lineIdGroups.map((orderLineIds) => ({ orderLineIds })) },
            ...writeRequestOptions(options),
            pacing: { group: "order-split" },
          });
    return parseSplitResult(payload);
  }

  /**
   * Splits a package by quantity. Pass `packages` to describe each new package by its lines and
   * quantities (`/split-packages`), or `lineQuantities` to cut quantities off single lines
   * (`/quantity-split`). Same safety rules as {@link splitPackageByLines}: not safe to repeat, only a 429
   * is retried, and after ANY 5xx or `outcomeUnknown` read the order stream (`originPackageIds`) before
   * resending. Stage returns no new package ids.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async splitPackageByQuantity(
    packageId: number | string,
    input: SplitByQuantityInput,
    options: WriteOptions = {},
  ): Promise<TrendyolSplitResult> {
    assertObject(input, "input");
    const { packages, lineQuantities } = input;
    if ((packages === undefined) === (lineQuantities === undefined)) {
      throw new TrendyolRequestError("Pass exactly one of `packages` and `lineQuantities`");
    }
    if (packages !== undefined) {
      if (!Array.isArray(packages) || packages.length === 0) {
        throw new TrendyolRequestError("`packages` must be a non-empty array");
      }
      const splitPackages = packages.map((pkg: unknown) => {
        assertObject(pkg, "packages[]");
        return {
          packageDetails: lineBody(pkg.lines, "packages[].lines").map(({ lineId, quantity }) => ({
            orderLineId: lineId,
            quantities: quantity,
          })),
        };
      });
      const payload = await this.#client.post(this.#packagePath(packageId, "/split-packages"), {
        body: { splitPackages },
        ...writeRequestOptions(options),
        pacing: { group: "order-split" },
      });
      return parseSplitResult(payload);
    }
    if (!Array.isArray(lineQuantities) || lineQuantities.length === 0) {
      throw new TrendyolRequestError("`lineQuantities` must be a non-empty array");
    }
    const quantitySplit = lineQuantities.map((entry: unknown) => {
      assertObject(entry, "lineQuantities[]");
      assertPositiveId(entry.lineId, "lineId");
      if (!Array.isArray(entry.quantities) || entry.quantities.length === 0) {
        throw new TrendyolRequestError("`quantities` must be a non-empty array");
      }
      const quantities = entry.quantities.map((quantity: unknown) => {
        assertPositiveId(quantity, "quantity");
        return quantity;
      });
      return { orderLineId: entry.lineId, quantities };
    });
    const payload = await this.#client.post(this.#packagePath(packageId, "/quantity-split"), {
      body: { quantitySplit },
      ...writeRequestOptions(options),
      pacing: { group: "order-split" },
    });
    return parseSplitResult(payload);
  }

  /**
   * Marks a package as shipped by the authorized service ("Tedarikçi Öder" carriers, such as Horoz
   * Lojistik); callable until the package ships (documented, not stage-checked). Stage answered 200 for
   * a Horoz package in Picking and 400 `shipment.package.is.not.eligible.to.delivered.by.service` for a
   * Kolay Gelsin package; other carriers were not tried.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async deliveredByService(packageId: number | string, options: WriteOptions = {}): Promise<void> {
    await this.#client.put(this.#packagePath(packageId, "/delivered-by-service"), {
      ...writeRequestOptions(options),
      pacing: { group: "order-split" },
    });
  }

  /**
   * Ships a package outside the cargo flow (alternative delivery): the package moves to Shipped. Digital
   * goods use the same call with `digitalCode`. The reference lists a separate `alternative-delivery-digital`
   * path; stage answers 401 for it, so the guide's single path is used. Stage accepted `isPhoneNumber: false`
   * with a link (the guide says `true` always), and a call without `params`; `params` is sent empty anyway.
   * Resolves on 200 (no body documented). Not retried after a 5xx or network error (`outcomeUnknown`).
   * @experimental Stage-checked on 2026-12-03, except the digital success path, which needs a package of
   * the "Digital Goods" business unit (ADR-0008).
   */
  async processAlternativeDelivery(
    packageId: number | string,
    input: AlternativeDeliveryInput,
    options: WriteOptions = {},
  ): Promise<void> {
    assertObject(input, "input");
    const { isPhoneNumber, trackingInfo, boxQuantity, deci, digitalCode } = input;
    if (typeof isPhoneNumber !== "boolean") {
      throw new TrendyolRequestError("`isPhoneNumber` must be a boolean");
    }
    if (typeof trackingInfo !== "string" || trackingInfo.trim() === "") {
      throw new TrendyolRequestError("`trackingInfo` must be a non-empty string");
    }
    if (boxQuantity !== undefined) assertPositiveId(boxQuantity, "boxQuantity");
    if (deci !== undefined) assertNonNegativeNumber(deci, "deci");
    if (digitalCode !== undefined) {
      if (
        typeof digitalCode !== "string" ||
        digitalCode.length < DIGITAL_CODE_MIN_LENGTH ||
        digitalCode.length > DIGITAL_CODE_MAX_LENGTH
      ) {
        throw new TrendyolRequestError(
          `\`digitalCode\` must be ${DIGITAL_CODE_MIN_LENGTH} to ${DIGITAL_CODE_MAX_LENGTH} characters`,
        );
      }
      if (!isPhoneNumber) {
        throw new TrendyolRequestError("`digitalCode` needs `isPhoneNumber: true`");
      }
    }
    await this.#client.put(this.#packagePath(packageId, "/alternative-delivery"), {
      body: {
        isPhoneNumber,
        trackingInfo,
        params: digitalCode === undefined ? {} : { digitalCode },
        boxQuantity,
        deci,
      },
      ...writeRequestOptions(options),
      pacing: { group: "order-package-status" },
    });
  }

  /**
   * Marks an alternative-delivery package as delivered (Trendyol also does it after 3 business days).
   * Stage refuses packages that are not alternative delivery (400) and, right after shipping, ones that
   * shipped less than six hours ago (400). The reference path `manual-invoice-delivery` answers 401 on
   * stage; the guide path `manual-deliver` is used.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async manualDeliverByPackageId(
    packageId: number | string,
    options: WriteOptions = {},
  ): Promise<void> {
    await this.#client.put(this.#packagePath(packageId, "/manual-deliver"), {
      ...writeRequestOptions(options),
      pacing: { group: "order-alt-delivery-final" },
    });
  }

  /**
   * Same as {@link manualDeliverByPackageId}, addressed by cargo tracking number (guide path
   * `/order/sellers/{sellerId}/manual-deliver/{n}`; the reference path answers 401 on stage). Pass the
   * tracking number as a string: a number above 2^53 loses digits and is refused. It must be digits-only
   * (every stage tracking number is, ADR-0004).
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async manualDeliverByTrackingNumber(
    cargoTrackingNumber: number | string,
    options: WriteOptions = {},
  ): Promise<void> {
    await this.#client.put(this.#trackingPath("manual-deliver", cargoTrackingNumber), {
      ...writeRequestOptions(options),
      pacing: { group: "order-alt-delivery-final" },
    });
  }

  /**
   * Marks a Shipped alternative-delivery package as returned undelivered. Stage refuses other carriers (400).
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async manualReturnByPackageId(
    packageId: number | string,
    options: WriteOptions = {},
  ): Promise<void> {
    await this.#client.put(this.#packagePath(packageId, "/manual-return"), {
      ...writeRequestOptions(options),
      pacing: { group: "order-alt-delivery-final" },
    });
  }

  /**
   * Same as {@link manualReturnByPackageId}, addressed by cargo tracking number (guide path
   * `/order/sellers/{sellerId}/manual-return/{n}`; the reference path answers 401 on stage). Pass the
   * tracking number as a string, digits-only, as for {@link manualDeliverByTrackingNumber}.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async manualReturnByTrackingNumber(
    cargoTrackingNumber: number | string,
    options: WriteOptions = {},
  ): Promise<void> {
    await this.#client.put(this.#trackingPath("manual-return", cargoTrackingNumber), {
      ...writeRequestOptions(options),
      pacing: { group: "order-alt-delivery-final" },
    });
  }

  #trackingPath(action: string, cargoTrackingNumber: number | string): string {
    if (typeof cargoTrackingNumber === "number" && !Number.isSafeInteger(cargoTrackingNumber)) {
      throw new TrendyolRequestError(
        "`cargoTrackingNumber` must be a safe integer; pass it as a string",
      );
    }
    return buildPath(
      `order/sellers/{sellerId}/${action}/{cargoTrackingNumber}`,
      { sellerId: this.#client.sellerId, cargoTrackingNumber },
      ["cargoTrackingNumber"],
    );
  }

  #packagePath(packageId: number | string, suffix = ""): string {
    return (
      buildPath(PACKAGE_PATH, { sellerId: this.#client.sellerId, packageId }, ["packageId"]) +
      suffix
    );
  }

  #labelPath(cargoTrackingNumber: number | string): string {
    return buildPath(
      "sellers/{sellerId}/common-label/{cargoTrackingNumber}",
      { sellerId: this.#client.sellerId, cargoTrackingNumber },
      ["cargoTrackingNumber"],
    );
  }
}
