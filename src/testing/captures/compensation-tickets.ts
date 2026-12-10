// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolCompensationTicketPage } from "../../claim-extras-schemas.ts";
import type { CapturedPages, Wire } from "./types.ts";

const compensationTicketWindowsRaw = [
  {
    params: {
      startDate: 1732052300124,
      endDate: 1733261900123,
      size: 200,
    },
    pages: [
      {
        data: [],
        totalCount: 0,
      },
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const compensationTicketWindows: CapturedPages<
  Wire<typeof TrendyolCompensationTicketPage>,
  { startDate: number; endDate: number; size: number }
>[] = compensationTicketWindowsRaw;
