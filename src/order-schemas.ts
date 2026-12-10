// Order package and line: the order stream, common labels, the answer of a split, and the input rules and
// bodies of the package writes.
import * as z from "zod/mini";
import {
  boolean,
  dateWindow,
  finite,
  integer,
  type Lookback,
  list,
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
import {
  forgivingBoolean,
  forgivingFinite,
  forgivingNumeric,
  forgivingString,
  forgivingStringList,
  anyId as id,
  lenient,
  listOf,
} from "./schemas.ts";

// Customer and address fields are never listed, so z.object drops them: no personal data leaves the client.
// Statuses are plain strings because Trendyol sends statuses its documentation does not list.

const DiscountDetail = z.object({
  lineItemId: lenient(id),
  lineItemPrice: lenient(z.number()),
  lineItemSellerDiscount: lenient(z.number()),
  lineItemTyDiscount: lenient(z.number()),
});

/** Money fields on a line are per unit; `discountDetails` lists every unit with its own `lineItemId`. */
export const TrendyolOrderLine = z.object({
  lineId: id,
  quantity: lenient(z.int()),
  contentId: lenient(z.int()),
  barcode: lenient(z.string()),
  stockCode: lenient(z.string()),
  productName: lenient(z.string()),
  productSize: lenient(z.string()),
  productColor: lenient(z.string()),
  productCategoryId: lenient(z.int()),
  businessUnit: lenient(z.string()),
  salesCampaignId: lenient(z.int()),
  currencyCode: lenient(z.string()),
  vatRate: lenient(z.number()),
  commission: lenient(z.number()),
  lineGrossAmount: lenient(z.number()),
  lineSellerDiscount: lenient(z.number()),
  lineTyDiscount: lenient(z.number()),
  lineTotalDiscount: lenient(z.number()),
  lineUnitPrice: lenient(z.number()),
  discountDetails: listOf(DiscountDetail),
  orderLineItemStatusName: lenient(z.string()),
  cancelledBy: lenient(z.string()),
  cancelReason: lenient(z.string()),
  cancelReasonCode: lenient(z.int()),
  /**
   * Trendyol's OpenAPI puts the fast-delivery label on lines; its guide sample puts `fastDelivery` and
   * `fastDeliveryType` on the package. Both are kept so the label survives wherever production sends it.
   */
  fastDelivery: forgivingBoolean,
  fastDeliveryType: forgivingString,
  fastDeliveryOptions: forgivingStringList,
});
export type TrendyolOrderLine = z.infer<typeof TrendyolOrderLine>;

export const TrendyolOrderPackage = z.object({
  shipmentPackageId: id,
  orderNumber: id,
  /** Istanbul wall-clock time encoded as UTC epoch; see `orderDateToUtc`. */
  orderDate: lenient(z.number()),
  lastModifiedDate: lenient(z.number()),
  status: lenient(z.string()),
  shipmentPackageStatus: lenient(z.string()),
  createdBy: lenient(z.string()),
  commercial: lenient(z.boolean()),
  micro: lenient(z.boolean()),
  is4P: lenient(z.boolean()),
  isCod: lenient(z.boolean()),
  paymentMethod: lenient(z.string()),
  currencyCode: lenient(z.string()),
  packageGrossAmount: lenient(z.number()),
  packageSellerDiscount: lenient(z.number()),
  packageTyDiscount: lenient(z.number()),
  packageTotalDiscount: lenient(z.number()),
  packageTotalPrice: lenient(z.number()),
  discountDisplays: listOf(
    z.object({ displayName: lenient(z.string()), discountAmount: lenient(z.number()) }),
  ),
  cargoProviderName: lenient(z.string()),
  cargoTrackingNumber: lenient(id),
  cargoSenderNumber: lenient(id),
  /** Trendyol may change `cargoDeci` after the fact. */
  cargoDeci: lenient(z.number()),
  /** Desi the seller declared. */
  deci: forgivingFinite,
  /**
   * `1` when the seller ships on their own carrier contract; absent when Trendyol's contract applies. Absence is
   * meaningful, so it stays `undefined` and a value that is not a number (or numeric string) also becomes `undefined`.
   */
  whoPays: forgivingNumeric,
  boxQuantity: lenient(z.number()),
  deliveryType: lenient(z.string()),
  /** Package-level fast-delivery flag, and its type (documented: TodayDelivery, SameDayShipping, FastDelivery, or ""). */
  fastDelivery: forgivingBoolean,
  fastDeliveryType: forgivingString,
  agreedDeliveryDate: lenient(z.number()),
  estimatedDeliveryStartDate: lenient(z.number()),
  estimatedDeliveryEndDate: lenient(z.number()),
  originShipmentDate: lenient(z.number()),
  channelId: lenient(z.int()),
  warehouseId: lenient(z.int()),
  shipmentNumber: lenient(id),
  originPackageIds: listOf(id),
  /** True UTC, unlike `orderDate`. */
  packageHistories: listOf(
    z.object({ createdDate: lenient(z.number()), status: lenient(z.string()) }),
  ),
  lines: listOf(TrendyolOrderLine),
});
export type TrendyolOrderPackage = z.infer<typeof TrendyolOrderPackage>;

export const TrendyolOrderStreamPage = z.object({
  content: listOf(TrendyolOrderPackage),
  size: z.optional(z.int()),
  hasMore: lenient(z.boolean()),
  nextCursor: lenient(z.string()),
});
export type TrendyolOrderStreamPage = z.infer<typeof TrendyolOrderStreamPage>;

/**
 * One common label. The docs say `label` is a ZPL string, and stage (2026-12-07) agrees: `format: "ZPL"`,
 * plus an extra `labelType: "CARGO"` for Aras packages. `label` stays an opaque string and `format` an open
 * string.
 */
export const TrendyolCommonLabel = z.object({
  label: z.string(),
  format: lenient(z.string()),
  labelType: lenient(z.string()),
});
export type TrendyolCommonLabel = z.infer<typeof TrendyolCommonLabel>;

export const TrendyolCommonLabelResponse = z.object({ data: listOf(TrendyolCommonLabel) });

/**
 * Package ids a split answer may carry. The docs show `{ newPackageId }`, `{ results: [{ newPackageId }] }`
 * and `{ newPackageIds }` depending on the variant; stage answers 200 with an empty body for all four.
 * The fields are read one by one so a malformed entry cannot hide the valid ids next to it.
 */
const SplitBody = z.object({
  newPackageId: z.optional(z.unknown()),
  newPackageIds: z.optional(z.unknown()),
  results: z.optional(z.unknown()),
});

export interface TrendyolSplitResult {
  /** Ids Trendyol reported; empty when it sent none (stage always does). Read the order stream for the new packages. */
  newPackageIds: string[];
}

function idOf(value: unknown): string[] {
  const parsed = id.safeParse(value);
  return parsed.success ? [parsed.data] : [];
}

function idsOf(value: unknown): string[] {
  return Array.isArray(value) ? value.flatMap(idOf) : [];
}

/** Never throws: a split already happened by the time the body is read, so an odd body must not look like a failure. */
export function parseSplitResult(payload: unknown): TrendyolSplitResult {
  const parsed = SplitBody.safeParse(payload);
  if (!parsed.success) return { newPackageIds: [] };
  const { newPackageId, newPackageIds, results } = parsed.data;
  const resultIds = Array.isArray(results)
    ? results.flatMap((result: unknown) =>
        typeof result === "object" && result !== null
          ? idOf((result as { newPackageId?: unknown }).newPackageId)
          : [],
      )
    : [];
  return {
    newPackageIds: [...new Set([...idOf(newPackageId), ...idsOf(newPackageIds), ...resultIds])],
  };
}

// --- inputs ------------------------------------------------------------------

export const ORDER_STREAM_MAX_SIZE = 200;
export const ORDER_STREAM_MAX_WINDOW_DAYS = 14;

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

export type OpenCargoProvider = CargoProviderCode | (string & {});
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

/** The date window of the order stream: required, at most 14 days, within the client's look-back. */
export const streamWindow = (lookback: Lookback) =>
  dateWindow({
    required: true,
    keys: ["lastModifiedStartDate", "lastModifiedEndDate"],
    maxDays: ORDER_STREAM_MAX_WINDOW_DAYS,
    lookback,
  });

/** The rest of a stream query: size, cursor and statuses. */
export const streamQueryRule = object({
  size: optional(integer({ min: 1, max: ORDER_STREAM_MAX_SIZE })),
  nextCursor: nullish(nonEmptyString()),
  packageItemStatuses: nullish(list(commaFreeText)),
});

const packageStatusRule = refine(
  object({
    status: oneOf(["Picking", "Invoiced"]),
    lines: packageLines,
    invoiceNumber: optional(text()),
  }),
  ({ status, invoiceNumber }) =>
    invoiceNumber !== undefined && status !== "Invoiced"
      ? "has `invoiceNumber`, which is only allowed with status `Invoiced`"
      : undefined,
);

export function updatePackageStatusBody(input: UpdatePackageStatusInput) {
  const { status, lines, invoiceNumber } = parseInput(packageStatusRule, input, "input");
  return { status, lines, params: invoiceNumber === undefined ? {} : { invoiceNumber } };
}

const cancelPackageItemRule = object({ lines: packageLines, reasonId: positiveId });

export function cancelPackageItemBody(input: CancelPackageItemInput) {
  const { lines, reasonId } = parseInput(cancelPackageItemRule, input, "input");
  return { lines, reasonId };
}

const boxInfoRule = refine(
  object({ deci: optional(finite({ positive: true })), boxQuantity: optional(positiveId) }),
  ({ deci, boxQuantity }) =>
    deci === undefined && boxQuantity === undefined
      ? "needs `deci`, `boxQuantity` or both"
      : undefined,
);

export function boxInfoBody(input: BoxInfoInput) {
  const { deci, boxQuantity } = parseInput(boxInfoRule, input, "input");
  return { deci, boxQuantity };
}

export const cargoProviderRule = pattern(CARGO_PROVIDER_PATTERN, "an upper-case provider code");

const laborCostsRule = list(object({ orderLineId: looseId, laborCostPerItem: nonNegative }), {
  min: 1,
});

export function laborCostsBody(costs: readonly LaborCost[]) {
  return parseInput(laborCostsRule, costs, "costs");
}

const commonLabelRule = object({
  format: optional(oneOf(["ZPL"])),
  boxQuantity: optional(positiveId),
  volumetricHeight: optional(nonNegative),
});

export function commonLabelBody(input: CreateCommonLabelInput) {
  const {
    format = "ZPL",
    boxQuantity,
    volumetricHeight,
  } = parseInput(commonLabelRule, input, "input");
  return { format, boxQuantity, volumetricHeight };
}

/** The line id groups of `splitPackageByLines`: at least one group, each with at least one line. */
export const splitGroupsRule = list(list(looseId, { min: 1 }), { min: 1 });

const splitByQuantityRule = refine(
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
);

/** The body of a split by quantity: `splitPackages` for `/split-packages`, `quantitySplit` for `/quantity-split`. */
export function splitByQuantityBody(input: SplitByQuantityInput) {
  const { packages, lineQuantities } = parseInput(splitByQuantityRule, input, "input");
  if (packages !== undefined) {
    const splitPackages = packages.map((pkg) => ({
      packageDetails: pkg.lines.map(({ lineId, quantity }) => ({
        orderLineId: lineId,
        quantities: quantity,
      })),
    }));
    return { splitPackages };
  }
  const quantitySplit = (lineQuantities ?? []).map((entry) => ({
    orderLineId: entry.lineId,
    quantities: entry.quantities,
  }));
  return { quantitySplit };
}

const alternativeDeliveryRule = refine(
  object({
    isPhoneNumber: boolean,
    trackingInfo: text(),
    boxQuantity: optional(positiveId),
    deci: optional(nonNegative),
    digitalCode: optional(string({ min: DIGITAL_CODE_MIN_LENGTH, max: DIGITAL_CODE_MAX_LENGTH })),
  }),
  ({ isPhoneNumber, digitalCode }) =>
    digitalCode !== undefined && !isPhoneNumber
      ? "has `digitalCode`, which needs `isPhoneNumber: true`"
      : undefined,
);

export function alternativeDeliveryBody(input: AlternativeDeliveryInput) {
  const { isPhoneNumber, trackingInfo, boxQuantity, deci, digitalCode } = parseInput(
    alternativeDeliveryRule,
    input,
    "input",
  );
  return {
    isPhoneNumber,
    trackingInfo,
    params: digitalCode === undefined ? {} : { digitalCode },
    boxQuantity,
    deci,
  };
}
