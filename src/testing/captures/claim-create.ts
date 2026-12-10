// Sanitized capture of the Trendyol stage answer to createClaim (2026-12-03, through a stage forwarder; the
// forwarder host is not recorded). The three ids are pseudonymized.

import type { TrendyolCreatedClaim } from "../../claim-write-schemas.ts";
import type { Wire } from "./types.ts";

const createClaimCaptureRaw = {
  claimId: "9011",
  cargoTrackingNumber: "9012",
  claimItemIds: ["9013"],
};

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const createClaimCapture: Wire<typeof TrendyolCreatedClaim> = createClaimCaptureRaw;
