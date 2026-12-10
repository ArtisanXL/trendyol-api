// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolProductBase } from "../../product-schemas.ts";
import type { CapturedPagesFor, Wire } from "./types.ts";

const productBaseReadsRaw = [
  {
    parentId: "REF-0001",
    pages: [
      {
        barcode: "REF-0001",
        approved: true,
        approvedDate: 1732806454000,
        archived: false,
        contentId: 9000000001,
        listingId: "REF-0005",
      },
    ],
  },
  {
    parentId: "REF-0002",
    pages: [
      {
        barcode: "REF-0002",
        approved: true,
        approvedDate: 1732806447000,
        archived: false,
        contentId: 9000000004,
        listingId: "REF-0006",
      },
    ],
  },
  {
    parentId: "REF-0003",
    pages: [
      {
        barcode: "REF-0003",
        approved: true,
        approvedDate: 1732806438000,
        archived: false,
        contentId: 9000000005,
        listingId: "REF-0007",
      },
    ],
  },
  {
    parentId: "9000000000008",
    pages: [
      {
        barcode: "9000000000008",
        approved: true,
        approvedDate: 1732799141000,
        archived: false,
        contentId: 9000000006,
        listingId: "REF-0008",
      },
    ],
  },
  {
    parentId: "REF-0004",
    pages: [
      {
        barcode: "REF-0004",
        approved: true,
        approvedDate: 1732021688000,
        archived: false,
        contentId: 9000000009,
        listingId: "REF-0009",
      },
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const productBaseReads: CapturedPagesFor<Wire<typeof TrendyolProductBase>>[] =
  productBaseReadsRaw;
