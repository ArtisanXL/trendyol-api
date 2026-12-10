// The stage-only endpoint declarations. They live outside the `./stage` entry module because everything that
// module exports becomes public in `dist/stage.js` (`stripInternal` only strips the `.d.ts`).

import { defineEndpoint, json, noBody } from "./endpoint.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";
import { TrendyolTestOrderCreated } from "./stage-schemas.ts";

// Stage wants the seller id again in a `sellerID` header.
const sellerIdHeader = ({ sellerId }: { sellerId: string }) => ({ sellerID: sellerId });

/**
 * Every stage endpoint, keyed by operation name (docs/endpoints.md). Trendyol documents no service group for
 * them, so the per-endpoint window is intentional. Internal: read by `StageApi` and the endpoint registry, and
 * no entry point exports it.
 * @internal
 */
export const STAGE_ENDPOINTS = {
  createTestOrder: defineEndpoint({
    method: "POST",
    path: "test/order/orders/core",
    kind: "write",
    pacing: ENDPOINT_PACING,
    headers: sellerIdHeader,
    response: json(TrendyolTestOrderCreated),
  }),
  updateTestOrderStatus: defineEndpoint({
    method: "PUT",
    path: "test/order/sellers/{sellerId}/shipment-packages/{packageId}/status",
    kind: "write",
    pacing: ENDPOINT_PACING,
    numeric: ["packageId"],
    headers: sellerIdHeader,
    response: noBody,
  }),
  updateTestClaimToWaitingInAction: defineEndpoint({
    method: "PUT",
    path: "test/order/sellers/{sellerId}/claims/waiting-in-action",
    kind: "write",
    pacing: ENDPOINT_PACING,
    headers: sellerIdHeader,
    response: noBody,
  }),
} as const;
