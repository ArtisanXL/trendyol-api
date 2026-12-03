// Stage-only entry point (`@artisanxl/trendyol-api/stage`). The main entry never imports this file.
// Every method here changes data on Trendyol's test environment, so the constructor refuses a client that
// points at the production host before any request can be built (ADR-0001, ADR-0009).

import type { TrendyolClient } from "./client.ts";
import {
  TrendyolConfigError,
  TrendyolMalformedResponseError,
  TrendyolRequestError,
} from "./errors.ts";
import { buildPath, numericPathId } from "./path.ts";
import { TrendyolTestOrderCreated } from "./stage-schemas.ts";

export type { TrendyolTestOrderCreated } from "./stage-schemas.ts";

/** Hosts a stage-only API refuses. Compared by hostname only; no forwarder or proxy knowledge. */
export const PRODUCTION_HOSTS: readonly string[] = ["apigw.trendyol.com", "api.trendyol.com"];

/** Statuses `updateTestOrderStatus` documents. Trendyol only moves a package forward. */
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

interface CallOptions {
  signal?: AbortSignal;
}

function signalOption(signal: AbortSignal | undefined): { signal?: AbortSignal } {
  return signal ? { signal } : {};
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, name: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TrendyolRequestError(`\`${name}\` must be a non-empty string`);
  }
  return value;
}

function section(value: unknown, name: string): Record<string, unknown> {
  if (!isObject(value)) throw new TrendyolRequestError(`\`${name}\` must be an object`);
  return value;
}

function pick(source: Record<string, unknown>, parent: string, keys: readonly string[]) {
  const out: Record<string, string> = {};
  for (const key of keys) out[key] = text(source[key], `${parent}.${key}`);
  return out;
}

function positiveInt(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new TrendyolRequestError(`\`${name}\` must be a whole number >= 1`);
  }
  return value;
}

function createTestOrderBody(input: CreateTestOrderInput, sellerId: string) {
  const root = section(input, "input");
  const commercial = root.commercial;
  if (commercial !== undefined && typeof commercial !== "boolean") {
    throw new TrendyolRequestError("`commercial` must be a boolean");
  }
  const microRegion = root.microRegion;
  if (microRegion !== undefined && microRegion !== "AZ" && microRegion !== "GULF") {
    throw new TrendyolRequestError("`microRegion` must be AZ or GULF");
  }
  const customer = pick(section(root.customer, "customer"), "customer", [
    "customerFirstName",
    "customerLastName",
  ]);
  const invoiceSource = section(root.invoiceAddress, "invoiceAddress");
  const invoiceAddress: Record<string, string> = pick(invoiceSource, "invoiceAddress", [
    "addressText",
    "city",
    "district",
    "invoiceFirstName",
    "invoiceLastName",
    "phone",
    "email",
  ]);
  if (commercial === true) {
    Object.assign(
      invoiceAddress,
      pick(invoiceSource, "invoiceAddress", ["company", "invoiceTaxNumber", "invoiceTaxOffice"]),
    );
  }
  const shippingAddress = pick(
    section(root.shippingAddress, "shippingAddress"),
    "shippingAddress",
    ["addressText", "city", "district", "phone", "shippingFirstName", "shippingLastName", "email"],
  );
  if (!Array.isArray(root.lines) || root.lines.length === 0) {
    throw new TrendyolRequestError("`lines` must be a non-empty array");
  }
  const lines = root.lines.map((raw: unknown, index: number) => {
    const line = section(raw, `lines[${index}]`);
    const discount = line.discountPercentage;
    if (
      discount !== undefined &&
      (typeof discount !== "number" || !Number.isFinite(discount) || discount < 0 || discount > 100)
    ) {
      throw new TrendyolRequestError(`\`lines[${index}].discountPercentage\` must be 0 to 100`);
    }
    return {
      barcode: text(line.barcode, `lines[${index}].barcode`),
      quantity: positiveInt(line.quantity, `lines[${index}].quantity`),
      discountPercentage: discount,
    };
  });
  return {
    customer,
    invoiceAddress,
    shippingAddress,
    lines,
    seller: { sellerId: Number(sellerId) },
    commercial,
    microRegion,
  };
}

function statusBody(input: UpdateTestOrderStatusInput) {
  const root = section(input, "input");
  if (!(TEST_ORDER_STATUSES as readonly unknown[]).includes(root.status)) {
    throw new TrendyolRequestError(`\`status\` must be one of ${TEST_ORDER_STATUSES.join(", ")}`);
  }
  if (!Array.isArray(root.lines) || root.lines.length === 0) {
    throw new TrendyolRequestError("`lines` must be a non-empty array");
  }
  const lines = root.lines.map((raw: unknown, index: number) => {
    const line = section(raw, `lines[${index}]`);
    return {
      lineId: Number(numericPathId(line.lineId as string | number, `lines[${index}].lineId`)),
      quantity: positiveInt(line.quantity, `lines[${index}].quantity`),
    };
  });
  const params = root.params;
  if (params !== undefined) {
    if (!isObject(params) || Object.values(params).some((v) => typeof v !== "string")) {
      throw new TrendyolRequestError("`params` must be a map of strings");
    }
  }
  return { lines, status: root.status, params };
}

/**
 * Test-order endpoints of Trendyol's stage environment. Construct it with a client whose `baseUrl` is the
 * stage host (or a forwarder to it); the constructor throws `TrendyolConfigError` for the production host.
 * @experimental Run against stage on 2026-12-03 (see the README); still marked experimental (ADR-0008).
 */
export class StageApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    let host: string;
    try {
      host = new URL(client.baseUrl).hostname.toLowerCase();
    } catch {
      throw new TrendyolConfigError("The client `baseUrl` is not a valid URL");
    }
    if (PRODUCTION_HOSTS.includes(host)) {
      throw new TrendyolConfigError("Stage-only APIs refuse the production host");
    }
    this.#client = client;
  }

  /**
   * Creates a test order for the client's seller (the `sellerID` header and `seller.sellerId` are both the
   * client's seller id). Resolves with the order number; read the order's packages from the order stream.
   * Not retried on 5xx or network errors: check `outcomeUnknown` before repeating, or you create a second order.
   * @experimental
   */
  async createTestOrder(
    input: CreateTestOrderInput,
    options: CallOptions = {},
  ): Promise<TrendyolTestOrderCreated> {
    const body = createTestOrderBody(input, this.#client.sellerId);
    const payload = await this.#client.post("test/order/orders/core", {
      body,
      headers: { sellerID: this.#client.sellerId },
      ...signalOption(options.signal),
    });
    const parsed = TrendyolTestOrderCreated.safeParse(payload);
    if (!parsed.success) throw new TrendyolMalformedResponseError();
    return parsed.data;
  }

  /**
   * Moves one test package forward to `Shipped`, `AtCollectionPoint`, `Delivered`, `UnDelivered` or `Returned`.
   * Trendyol documents "forward only", but stage accepted skipped, repeated and backward moves too. A package
   * created a moment ago can answer 404 for a few seconds; retry. `Returned` opens a claim that stage accepts
   * on its own within seconds, so it never rests in `WaitingInAction` (see {@link moveTestClaimToWaitingInAction}).
   * @experimental
   */
  async updateTestOrderStatus(
    packageId: string | number,
    input: UpdateTestOrderStatusInput,
    options: CallOptions = {},
  ): Promise<void> {
    const body = statusBody(input);
    await this.#client.put(
      buildPath(
        "test/order/sellers/{sellerId}/shipment-packages/{packageId}/status",
        { sellerId: this.#client.sellerId, packageId },
        ["packageId"],
      ),
      {
        body,
        headers: { sellerID: this.#client.sellerId },
        ...signalOption(options.signal),
      },
    );
  }

  /**
   * Moves a claim in `Created` to `WaitingInAction`, so it can be approved or disputed. Pass the claim's
   * `orderShipmentPackageId` from `getClaims`; it is NOT the order package's own `shipmentPackageId` (that
   * answers 404). Works on a claim made with `createClaim` on a `Delivered` test package; the claim a `Returned`
   * status opens is already accepted by the time it can be listed.
   * @experimental
   */
  async moveTestClaimToWaitingInAction(
    shipmentPackageId: string | number,
    options: CallOptions = {},
  ): Promise<void> {
    const id = Number(numericPathId(shipmentPackageId, "shipmentPackageId"));
    await this.#client.put(
      buildPath("test/order/sellers/{sellerId}/claims/waiting-in-action", {
        sellerId: this.#client.sellerId,
      }),
      {
        body: { shipmentPackageId: id },
        headers: { sellerID: this.#client.sellerId },
        ...signalOption(options.signal),
      },
    );
  }
}
