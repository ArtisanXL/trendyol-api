// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolClaimItemAudit } from "../../claim-extras-schemas.ts";
import type { CapturedPagesFor, Wire } from "./types.ts";

const claimItemAuditCapturesRaw = [
  {
    parentId: "REF-0003",
    pages: [
      [
        {
          claimId: "REF-0001",
          claimItemId: "REF-0003",
          previousStatus: "",
          newStatus: "Created",
          userInfoDocument: {
            executorId: "X",
            executorApp: "X",
            executorUser: "X",
          },
          date: 1728375686607,
        },
      ],
    ],
  },
  {
    parentId: "REF-0006",
    pages: [
      [
        {
          claimId: "REF-0004",
          claimItemId: "REF-0006",
          previousStatus: "",
          newStatus: "Created",
          userInfoDocument: {
            executorId: "X",
            executorApp: "X",
            executorUser: "X",
          },
          date: 1727865431618,
        },
        {
          claimId: "REF-0004",
          claimItemId: "REF-0006",
          previousStatus: "Created",
          newStatus: "WaitingInAction",
          userInfoDocument: {
            executorId: "X",
            executorApp: "X",
            executorUser: "X",
          },
          date: 1727941734528,
        },
        {
          claimId: "REF-0004",
          claimItemId: "REF-0006",
          previousStatus: "WaitingInAction",
          newStatus: "WaitingFraudCheck",
          userInfoDocument: {
            executorId: "X",
            executorApp: "X",
            executorUser: "X",
          },
          date: 1727941751427,
        },
        {
          claimId: "REF-0004",
          claimItemId: "REF-0006",
          previousStatus: "WaitingFraudCheck",
          newStatus: "Accepted",
          userInfoDocument: {
            executorId: "X",
            executorApp: "X",
            executorUser: "X",
          },
          date: 1727941752436,
        },
      ],
    ],
  },
  {
    parentId: "REF-0008",
    pages: [
      [
        {
          claimId: "REF-0007",
          claimItemId: "REF-0008",
          previousStatus: "Created",
          newStatus: "WaitingFraudCheck",
          userInfoDocument: {
            executorId: "X",
            executorApp: "X",
            executorUser: "X",
          },
          date: 1726128329728,
        },
        {
          claimId: "REF-0007",
          claimItemId: "REF-0008",
          previousStatus: "",
          newStatus: "Created",
          userInfoDocument: {
            executorId: "X",
            executorApp: "X",
            executorUser: "X",
          },
          date: 1726128329728,
        },
        {
          claimId: "REF-0007",
          claimItemId: "REF-0008",
          previousStatus: "WaitingFraudCheck",
          newStatus: "Accepted",
          userInfoDocument: {
            executorId: "X",
            executorApp: "X",
            executorUser: "X",
          },
          date: 1726128335601,
        },
      ],
    ],
  },
  {
    parentId: "REF-0010",
    pages: [
      [
        {
          claimId: "REF-0009",
          claimItemId: "REF-0010",
          previousStatus: "",
          newStatus: "Created",
          userInfoDocument: {
            executorId: "X",
            executorApp: "X",
            executorUser: "X",
          },
          date: 1726824092673,
        },
        {
          claimId: "REF-0009",
          claimItemId: "REF-0010",
          previousStatus: "Created",
          newStatus: "WaitingInAction",
          userInfoDocument: {
            executorId: "X",
            executorApp: "X",
            executorUser: "X",
          },
          date: 1726906278957,
        },
        {
          claimId: "REF-0009",
          claimItemId: "REF-0010",
          previousStatus: "WaitingFraudCheck",
          newStatus: "Accepted",
          userInfoDocument: {
            executorId: "X",
            executorApp: "X",
            executorUser: "X",
          },
          date: 1726912372945,
        },
        {
          claimId: "REF-0009",
          claimItemId: "REF-0010",
          previousStatus: "WaitingInAction",
          newStatus: "WaitingFraudCheck",
          userInfoDocument: {
            executorId: "X",
            executorApp: "X",
            executorUser: "X",
          },
          date: 1726912370956,
        },
      ],
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const claimItemAuditCaptures: CapturedPagesFor<Wire<typeof TrendyolClaimItemAudit>[]>[] =
  claimItemAuditCapturesRaw;
