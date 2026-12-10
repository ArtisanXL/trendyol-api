// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolCargoProviderList } from "../../catalog-schemas.ts";
import type { CapturedPages, Wire } from "./types.ts";

const cargoProviderReadsRaw = {
  default: [
    {
      params: {},
      pages: [
        [
          {
            code: "YKMP",
            name: "Yurtiçi Kargo",
          },
          {
            code: "HOROZMP",
            name: "Horoz Lojistik",
          },
          {
            code: "ARASMP",
            name: "Aras Kargo",
          },
          {
            code: "SURATMP",
            name: "Sürat Kargo",
          },
          {
            code: "DHLECOMMP",
            name: "DHL eCommerce",
          },
          {
            code: "PTTMP",
            name: "PTT Kargo",
          },
          {
            code: "CEVAMP",
            name: "CEVA Lojistik",
          },
          {
            code: "KOLAYGELSINMP",
            name: "Kolay Gelsin",
          },
        ],
      ],
    },
  ],
};

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const cargoProviderReads: Record<
  string,
  CapturedPages<Wire<typeof TrendyolCargoProviderList>>[]
> = cargoProviderReadsRaw;
