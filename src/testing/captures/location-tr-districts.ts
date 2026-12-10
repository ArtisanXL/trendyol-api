// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolLocationList } from "../../location-schemas.ts";
import type { CapturedPagesFor, Wire } from "./types.ts";

const turkeyDistrictCapturesRaw = [
  {
    parentId: 100,
    pages: [
      [
        {
          id: 113,
          name: "Aladağ",
          code: "",
        },
        {
          id: 103,
          name: "Ceyhan",
          code: "",
        },
        {
          id: 100,
          name: "Çukurova",
          code: "",
        },
        {
          id: 104,
          name: "Feke",
          code: "",
        },
        {
          id: 114,
          name: "İmamoğlu",
          code: "",
        },
        {
          id: 105,
          name: "Karaisalı",
          code: "",
        },
        {
          id: 106,
          name: "Karataş",
          code: "",
        },
        {
          id: 107,
          name: "Kozan",
          code: "",
        },
        {
          id: 108,
          name: "Pozantı",
          code: "",
        },
        {
          id: 109,
          name: "Saimbeyli",
          code: "",
        },
        {
          id: 1053,
          name: "Sarıçam",
          code: "",
        },
        {
          id: 102,
          name: "Seyhan",
          code: "",
        },
        {
          id: 110,
          name: "Tufanbeyli",
          code: "",
        },
        {
          id: 111,
          name: "Yumurtalık",
          code: "",
        },
        {
          id: 112,
          name: "Yüreğir",
          code: "",
        },
      ],
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const turkeyDistrictCaptures: CapturedPagesFor<Wire<typeof TrendyolLocationList>>[] =
  turkeyDistrictCapturesRaw;
