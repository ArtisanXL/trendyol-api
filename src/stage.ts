// Stage-only entry point (`@artisanxl/trendyol-api/stage`). The main entry never imports this file.
// Every method here changes data on Trendyol's test environment, so the constructor refuses a client that
// points at the production host before any request can be built (ADR-0001, ADR-0009).

import { TrendyolClient } from "./client.ts";
import { callEndpoint, defineEndpoint, json, noBody } from "./endpoint.ts";
import { TrendyolConfigError } from "./errors.ts";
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
import { ENDPOINT_PACING } from "./rate-limit.ts";
import { TrendyolTestOrderCreated } from "./stage-schemas.ts";
import type { WriteOptions } from "./write-input.ts";

export type { TrendyolTestOrderCreated } from "./stage-schemas.ts";

const STAGE_HOST = "stageapigw.trendyol.com";

/**
 * Refuses `trendyol.com` and every host under it except the stage host. Trailing dots are removed first, so
 * `apigw.trendyol.com.` (and its `%2e` spelling, which `URL` decodes) cannot slip past. A forwarder host is not
 * under `trendyol.com`, so it passes: the library knows nothing about forwarders (ADR-0001, ADR-0009).
 */
function isRefusedHost(baseUrl: string): boolean {
  let host = new URL(baseUrl).hostname.toLowerCase();
  while (host.endsWith(".")) host = host.slice(0, -1);
  return host !== STAGE_HOST && (host === "trendyol.com" || host.endsWith(".trendyol.com"));
}

// The prototype getter reads the private `#baseUrl` that requests are built from. Going through it, not
// through `client.baseUrl`, keeps an own property defined on the instance from steering the guard.
const readBaseUrl = Object.getOwnPropertyDescriptor(TrendyolClient.prototype, "baseUrl")?.get as (
  this: TrendyolClient,
) => string;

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

function createTestOrderBody(input: CreateTestOrderInput, sellerId: string) {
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

// Stage-only endpoints: Trendyol documents no service group, so the per-endpoint window is intentional.
// Stage wants the seller id again in a `sellerID` header.
const sellerIdHeader = ({ sellerId }: { sellerId: string }) => ({ sellerID: sellerId });

const CREATE_TEST_ORDER = defineEndpoint({
  method: "POST",
  path: "test/order/orders/core",
  kind: "write",
  pacing: ENDPOINT_PACING,
  headers: sellerIdHeader,
  response: json(TrendyolTestOrderCreated),
});
const UPDATE_TEST_ORDER_STATUS = defineEndpoint({
  method: "PUT",
  path: "test/order/sellers/{sellerId}/shipment-packages/{packageId}/status",
  kind: "write",
  pacing: ENDPOINT_PACING,
  numeric: ["packageId"],
  headers: sellerIdHeader,
  response: noBody,
});
const MOVE_TEST_CLAIM_TO_WAITING_IN_ACTION = defineEndpoint({
  method: "PUT",
  path: "test/order/sellers/{sellerId}/claims/waiting-in-action",
  kind: "write",
  pacing: ENDPOINT_PACING,
  headers: sellerIdHeader,
  response: noBody,
});

const statusRule = object({
  status: oneOf(TEST_ORDER_STATUSES),
  lines: list(object({ lineId: looseId, quantity: positiveId }), { min: 1 }),
  params: optional(stringMap),
});

function statusBody(input: UpdateTestOrderStatusInput) {
  const { lines, status, params } = parseInput(statusRule, input, "input");
  return { lines, status, params };
}

/**
 * Test-order endpoints of Trendyol's stage environment. Construct it with a client whose `baseUrl` is the
 * stage host (or a forwarder to it); the constructor throws `TrendyolConfigError` for the production host.
 * @experimental Stage-checked on 2026-12-03 (see the README); stays experimental (ADR-0008).
 */
export class StageApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    if (!(client instanceof TrendyolClient)) {
      throw new TrendyolConfigError("`StageApi` needs a TrendyolClient");
    }
    let refused: boolean;
    try {
      refused = isRefusedHost(readBaseUrl.call(client));
    } catch {
      throw new TrendyolConfigError("The client `baseUrl` is not a valid URL");
    }
    if (refused) throw new TrendyolConfigError("Stage-only APIs refuse the production host");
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
    options: WriteOptions = {},
  ): Promise<TrendyolTestOrderCreated> {
    const body = createTestOrderBody(input, this.#client.sellerId);
    return callEndpoint(this.#client, CREATE_TEST_ORDER, { body }, options);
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
    options: WriteOptions = {},
  ): Promise<void> {
    const packageIdNumber = parseInput(looseId, packageId, "packageId");
    const body = statusBody(input);
    await callEndpoint(
      this.#client,
      UPDATE_TEST_ORDER_STATUS,
      { params: { packageId: packageIdNumber }, body },
      options,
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
    options: WriteOptions = {},
  ): Promise<void> {
    const packageNumber = parseInput(looseId, shipmentPackageId, "shipmentPackageId");
    await callEndpoint(
      this.#client,
      MOVE_TEST_CLAIM_TO_WAITING_IN_ACTION,
      { body: { shipmentPackageId: packageNumber } },
      options,
    );
  }
}
