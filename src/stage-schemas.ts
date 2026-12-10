// Test order: the answer of `createTestOrder` and the input rules and bodies of the stage-only writes.
// Reached only from the `./stage` entry (ADR-0009).
import * as z from "zod/mini";
import {
  boolean,
  finite,
  list,
  looseId,
  object,
  oneOf,
  optional,
  parseInput,
  positiveId,
  stringMap,
  text,
} from "./input.ts";
import { anyId, forgivingString, identity } from "./schemas.ts";

/** Answer of `createTestOrder`. Trendyol documents only `orderNumber`; anything else is dropped. */
export const TrendyolTestOrderCreated = z.object({
  orderNumber: identity(anyId),
  /** Not documented; kept when Trendyol sends it. */
  message: forgivingString,
});
export type TrendyolTestOrderCreated = z.infer<typeof TrendyolTestOrderCreated>;

// --- inputs ------------------------------------------------------------------

/** Statuses `updateTestOrderStatus` documents. Trendyol documents forward-only moves; stage also accepted others. */
export const TEST_ORDER_STATUSES = [
  "Shipped",
  "AtCollectionPoint",
  "Delivered",
  "UnDelivered",
  "Returned",
] as const;
export type TestOrderStatus = (typeof TEST_ORDER_STATUSES)[number];

export type TestOrderMicroRegion = "AZ" | "GULF";

export interface TestOrderCustomer {
  customerFirstName: string;
  customerLastName: string;
}

export interface TestOrderInvoiceAddress {
  addressText: string;
  city: string;
  district: string;
  invoiceFirstName: string;
  invoiceLastName: string;
  phone: string;
  email: string;
  /** With `commercial: true` the next three are required. */
  company?: string;
  invoiceTaxNumber?: string;
  invoiceTaxOffice?: string;
}

export interface TestOrderShippingAddress {
  addressText: string;
  city: string;
  district: string;
  phone: string;
  shippingFirstName: string;
  shippingLastName: string;
  email: string;
}

export interface TestOrderLine {
  barcode: string;
  /** Whole units, at least 1. */
  quantity: number;
  /** Percentage in [0, 100]. */
  discountPercentage?: number;
}

export interface CreateTestOrderInput {
  customer: TestOrderCustomer;
  invoiceAddress: TestOrderInvoiceAddress;
  shippingAddress: TestOrderShippingAddress;
  lines: readonly TestOrderLine[];
  /** Default false. */
  commercial?: boolean;
  microRegion?: TestOrderMicroRegion;
}

export interface UpdateTestOrderStatusInput {
  status: TestOrderStatus;
  lines: readonly { lineId: string | number; quantity: number }[];
  /** Free-form string map the endpoint accepts. */
  params?: Readonly<Record<string, string>>;
}

const addressFields = (keys: readonly string[]) =>
  Object.fromEntries(keys.map((key) => [key, text()]));

const customerRule = object({
  customerFirstName: text(),
  customerLastName: text(),
});
const invoiceAddressRule = object(
  addressFields([
    "addressText",
    "city",
    "district",
    "invoiceFirstName",
    "invoiceLastName",
    "phone",
    "email",
  ]),
);
const commercialInvoiceRule = object(
  addressFields(["company", "invoiceTaxNumber", "invoiceTaxOffice"]),
);
const shippingAddressRule = object(
  addressFields([
    "addressText",
    "city",
    "district",
    "phone",
    "shippingFirstName",
    "shippingLastName",
    "email",
  ]),
);
const testOrderRule = object({
  commercial: optional(boolean),
  microRegion: optional(oneOf(["AZ", "GULF"])),
  customer: customerRule,
  invoiceAddress: invoiceAddressRule,
  shippingAddress: shippingAddressRule,
  lines: list(
    object({
      barcode: text(),
      quantity: positiveId,
      discountPercentage: optional(finite({ min: 0, max: 100 })),
    }),
    { min: 1 },
  ),
});

export function createTestOrderBody(input: CreateTestOrderInput, sellerId: string) {
  const root = parseInput(testOrderRule, input, "input");
  const invoiceAddress: Record<string, string> = root.invoiceAddress;
  if (root.commercial === true) {
    Object.assign(
      invoiceAddress,
      parseInput(
        commercialInvoiceRule,
        (input as { invoiceAddress: unknown }).invoiceAddress,
        "input.invoiceAddress",
      ),
    );
  }
  return {
    customer: root.customer,
    invoiceAddress,
    shippingAddress: root.shippingAddress,
    lines: root.lines,
    seller: { sellerId: parseInput(looseId, sellerId, "sellerId") },
    commercial: root.commercial,
    microRegion: root.microRegion,
  };
}

const statusRule = object({
  status: oneOf(TEST_ORDER_STATUSES),
  lines: list(object({ lineId: looseId, quantity: positiveId }), { min: 1 }),
  params: optional(stringMap),
});

export function testOrderStatusBody(input: UpdateTestOrderStatusInput) {
  const { lines, status, params } = parseInput(statusRule, input, "input");
  return { lines, status, params };
}
