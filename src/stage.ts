// Stage-only entry point (`@artisanxl/trendyol-api/stage`). The main entry never imports this file.
// Every method here changes data on Trendyol's test environment, so the constructor refuses a client that
// points at the production host before any request can be built (ADR-0001, ADR-0009).

import { STAGE_HOST } from "./base-urls.ts";
import type { CallOptions } from "./call-options.ts";
import type { TrendyolClient } from "./client.ts";
import { tryContextOf } from "./client-context.ts";
import { callEndpoint } from "./endpoint.ts";
import { TrendyolConfigError } from "./errors.ts";
import { looseId, parseInput } from "./input.ts";
import { STAGE_ENDPOINTS } from "./stage-endpoints.ts";
import {
  type CreateTestOrderInput,
  createTestOrderBody,
  type TrendyolTestOrderCreated,
  testOrderStatusBody,
  type UpdateTestOrderStatusInput,
} from "./stage-schemas.ts";

export type {
  CreateTestOrderInput,
  TestOrderCustomer,
  TestOrderInvoiceAddress,
  TestOrderLine,
  TestOrderMicroRegion,
  TestOrderShippingAddress,
  TestOrderStatus,
  TrendyolTestOrderCreated,
  UpdateTestOrderStatusInput,
} from "./stage-schemas.ts";
export { TEST_ORDER_STATUSES } from "./stage-schemas.ts";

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

/**
 * Test-order endpoints of Trendyol's stage environment. Construct it with a client whose `baseUrl` is the
 * stage host (or a forwarder to it); the constructor throws `TrendyolConfigError` for the production host.
 * All three calls worked on stage on 2026-12-03 and served as fixtures in every later probe (ADR-0008).
 */
export class StageApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    // The context holds the base URL requests are built from, so an own `baseUrl` property defined on the
    // instance cannot steer the guard. A miss means a lookalike or a client from another copy of the package.
    const context = tryContextOf(client);
    if (context === undefined) throw new TrendyolConfigError("`StageApi` needs a TrendyolClient");
    if (isRefusedHost(context.baseUrl)) {
      throw new TrendyolConfigError("Stage-only APIs refuse the production host");
    }
    this.#client = client;
  }

  /**
   * Creates a test order for the client's seller (the `sellerID` header and `seller.sellerId` are both the
   * client's seller id). Resolves with the order number; read the order's packages from the order stream.
   * Not retried on 5xx or network errors: check `outcomeUnknown` before repeating, or you create a second order.
   * On `writeAccepted`, do not send it again: the order was created, so find it in the order stream.
   */
  async createTestOrder(
    input: CreateTestOrderInput,
    options: CallOptions = {},
  ): Promise<TrendyolTestOrderCreated> {
    const body = createTestOrderBody(input, this.#client.sellerId);
    return callEndpoint(this.#client, STAGE_ENDPOINTS.createTestOrder, { body }, options);
  }

  /**
   * Moves one test package forward to `Shipped`, `AtCollectionPoint`, `Delivered`, `UnDelivered` or `Returned`.
   * Trendyol documents "forward only", but stage accepted skipped, repeated and backward moves too. A package
   * created a moment ago can answer 404 for a few seconds; retry. `Returned` opens a claim that stage accepts
   * on its own within seconds, so it never rests in `WaitingInAction` (see {@link moveTestClaimToWaitingInAction}).
   */
  async updateTestOrderStatus(
    packageId: string | number,
    input: UpdateTestOrderStatusInput,
    options: CallOptions = {},
  ): Promise<void> {
    const packageIdNumber = parseInput(looseId, packageId, "packageId");
    const body = testOrderStatusBody(input);
    await callEndpoint(
      this.#client,
      STAGE_ENDPOINTS.updateTestOrderStatus,
      { params: { packageId: packageIdNumber }, body },
      options,
    );
  }

  /**
   * Moves a claim in `Created` to `WaitingInAction`, so it can be approved or disputed. Pass the claim's
   * `orderShipmentPackageId` from `getClaims`; it is NOT the order package's own `shipmentPackageId` (that
   * answers 404). Works on a claim made with `createClaim` on a `Delivered` test package; the claim a `Returned`
   * status opens is already accepted by the time it can be listed.
   */
  async moveTestClaimToWaitingInAction(
    shipmentPackageId: string | number,
    options: CallOptions = {},
  ): Promise<void> {
    const packageNumber = parseInput(looseId, shipmentPackageId, "shipmentPackageId");
    await callEndpoint(
      this.#client,
      STAGE_ENDPOINTS.updateTestClaimToWaitingInAction,
      { body: { shipmentPackageId: packageNumber } },
      options,
    );
  }
}
