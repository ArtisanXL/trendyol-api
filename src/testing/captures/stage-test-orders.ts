// Sanitized capture of live Trendyol STAGE responses of the test-order endpoints (captured 2026-12-03 by a
// one-off manual run of scripts/stage-write-smoke.mjs and throwaway scripts). Kept exactly: status codes,
// field names, value types, the empty bodies of the two PUT endpoints, the error body shapes. Changed: the
// order number is pseudonymized, timestamps are shifted back by exactly 104 weeks, and the 500 body's Java
// stack trace is cut to its first line (it only named internal classes).
import type { TrendyolTestOrderCreated } from "../../stage-schemas.ts";
import type { StageCapture, Wire } from "./types.ts";

interface StageErrorBody {
  timestamp: number;
  exception: string;
  message: string;
  errors: unknown[];
}

/** The stage test-order answers: the happy paths and the errors stage was seen to send. */
export interface StageTestOrderCaptures {
  createTestOrder: StageCapture<Wire<typeof TrendyolTestOrderCreated>>;
  updateTestOrderStatus: StageCapture<null>;
  moveTestClaimToWaitingInAction: StageCapture<null>;
  errors: {
    missingSellerHeader: StageCapture<StageErrorBody>;
    unknownPackage: StageCapture<StageErrorBody>;
    unknownBarcode: StageCapture<StageErrorBody>;
  };
}

const stageTestOrderCapturesRaw = {
  /** `POST /test/order/orders/core` with the `sellerID` header. */
  createTestOrder: { status: 200, body: { orderNumber: "1000000001" } },
  /** `PUT .../shipment-packages/{packageId}/status` (Shipped, Delivered, Returned, UnDelivered): empty body. */
  updateTestOrderStatus: { status: 200, body: null },
  /** `PUT .../claims/waiting-in-action` for a claim in `Created`: empty body. */
  moveTestClaimToWaitingInAction: { status: 200, body: null },
  errors: {
    /** Any `/test/...` call without the `sellerID` header; a wrong password gives the same answer. */
    missingSellerHeader: {
      status: 401,
      body: {
        timestamp: 1_788_000_000_000,
        exception: "TrendyolAuthorizationException",
        message:
          "Authorization error occurred: SellerID or Authorization can not be empty on header ",
        errors: [],
      },
    },
    /** An unknown package id (status update) or an id that is not a claim's `orderShipmentPackageId`. */
    unknownPackage: {
      status: 404,
      body: {
        timestamp: 1_788_000_000_001,
        exception: "ClientApiDomainNotFoundException",
        message:
          "BaseResponse[timestamp=1788000000001,exception=feign.Response$InputStreamBody@0,errors=[],httpStatus=404 NOT_FOUND]",
        errors: [],
      },
    },
    /** A barcode that is not a product of the seller. */
    unknownBarcode: {
      status: 500,
      body: {
        timestamp: 1_788_000_000_002,
        exception: "Exception",
        message: "java.lang.RuntimeException: Product not found for barcode: X",
        errors: [],
      },
    },
  },
};

export const stageTestOrderCaptures: StageTestOrderCaptures = stageTestOrderCapturesRaw;
