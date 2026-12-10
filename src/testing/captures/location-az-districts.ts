// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolLocationList } from "../../location-schemas.ts";
import type { CapturedPagesFor, Wire } from "./types.ts";

const azerbaijanDistrictCapturesRaw = [
  {
    parentId: 200,
    pages: [
      [
        {
          id: 102005,
          name: "Aşağı Güzdək",
          code: "78",
        },
        {
          id: 102014,
          name: "Ceyranbatan",
          code: "74",
        },
        {
          id: 102021,
          name: "Digah",
          code: "79",
        },
        {
          id: 102022,
          name: "Fatmayı",
          code: "83",
        },
        {
          id: 102027,
          name: "Görədil",
          code: "84",
        },
        {
          id: 102031,
          name: "Güzdək",
          code: "77",
        },
        {
          id: 102033,
          name: "Hökməli",
          code: "76",
        },
        {
          id: 102045,
          name: "Masazır",
          code: "80",
        },
        {
          id: 102046,
          name: "Mehdiabad",
          code: "73",
        },
        {
          id: 102047,
          name: "Məmmədli",
          code: "82",
        },
        {
          id: 102055,
          name: "Novxanı",
          code: "81",
        },
        {
          id: 102059,
          name: "Pirəkəşkül",
          code: "85",
        },
        {
          id: 102064,
          name: "Qobu",
          code: "86",
        },
        {
          id: 102078,
          name: "Saray",
          code: "72",
        },
        {
          id: 102097,
          name: "Xırdalan",
          code: "42",
        },
      ],
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const azerbaijanDistrictCaptures: CapturedPagesFor<Wire<typeof TrendyolLocationList>>[] =
  azerbaijanDistrictCapturesRaw;
