// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolBrandList } from "../../catalog-schemas.ts";
import type { CapturedPages, Wire } from "./types.ts";

const brandsByNameReadsRaw = {
  Trendyol: [
    {
      params: {
        name: "Trendyol",
      },
      pages: [
        [
          {
            id: 2835984,
            name: "TrendyolAtölyeÜstün",
            luxe: false,
          },
          {
            id: 14161,
            name: "TRENDYOLKIDS",
            luxe: false,
          },
          {
            id: 2836753,
            name: "Trendyola",
            luxe: false,
          },
          {
            id: 40,
            name: "TRENDYOLMİLLA",
            luxe: false,
          },
          {
            id: 1999166,
            name: "TRENDYOLMİLLA PERFUME",
            luxe: false,
          },
          {
            id: 1999167,
            name: "TRENDYOLMİLLA HOME",
            luxe: false,
          },
          {
            id: 2374216,
            name: "Trendyolmilla Beauty",
            luxe: false,
          },
          {
            id: 15508,
            name: "TRENDYOL MAN",
            luxe: false,
          },
          {
            id: 2801740,
            name: "Trendyol Choice",
            luxe: false,
          },
          {
            id: 1914026,
            name: "Trendyol Sanat",
            luxe: false,
          },
          {
            id: 1236534,
            name: "TRENDYOL SHOES",
            luxe: false,
          },
          {
            id: 2801824,
            name: "Trendyol Generic",
            luxe: false,
          },
          {
            id: 1093959,
            name: "Trendyol Modest",
            luxe: false,
          },
          {
            id: 2801829,
            name: "Trendyol Women",
            luxe: false,
          },
          {
            id: 2801010,
            name: "Trendyol Beauty",
            luxe: false,
          },
          {
            id: 1262112,
            name: "Trendyol Curve",
            luxe: false,
          },
          {
            id: 2801827,
            name: "Trendyol Sup",
            luxe: false,
          },
          {
            id: 2906433,
            name: "trendyol g",
            luxe: false,
          },
          {
            id: 2924706,
            name: "Siedres x Trendyolmilla",
            luxe: false,
          },
          {
            id: 2938458,
            name: "Drop by TrendyolMilla",
            luxe: false,
          },
        ],
      ],
    },
  ],
  trendyol: [
    {
      params: {
        name: "trendyol",
      },
      pages: [
        [
          {
            id: 2835984,
            name: "TrendyolAtölyeÜstün",
            luxe: false,
          },
          {
            id: 14161,
            name: "TRENDYOLKIDS",
            luxe: false,
          },
          {
            id: 2836753,
            name: "Trendyola",
            luxe: false,
          },
          {
            id: 40,
            name: "TRENDYOLMİLLA",
            luxe: false,
          },
          {
            id: 1999166,
            name: "TRENDYOLMİLLA PERFUME",
            luxe: false,
          },
          {
            id: 1999167,
            name: "TRENDYOLMİLLA HOME",
            luxe: false,
          },
          {
            id: 2374216,
            name: "Trendyolmilla Beauty",
            luxe: false,
          },
          {
            id: 15508,
            name: "TRENDYOL MAN",
            luxe: false,
          },
          {
            id: 2801740,
            name: "Trendyol Choice",
            luxe: false,
          },
          {
            id: 1914026,
            name: "Trendyol Sanat",
            luxe: false,
          },
          {
            id: 1236534,
            name: "TRENDYOL SHOES",
            luxe: false,
          },
          {
            id: 2801824,
            name: "Trendyol Generic",
            luxe: false,
          },
          {
            id: 1093959,
            name: "Trendyol Modest",
            luxe: false,
          },
          {
            id: 2801829,
            name: "Trendyol Women",
            luxe: false,
          },
          {
            id: 2801010,
            name: "Trendyol Beauty",
            luxe: false,
          },
          {
            id: 1262112,
            name: "Trendyol Curve",
            luxe: false,
          },
          {
            id: 2801827,
            name: "Trendyol Sup",
            luxe: false,
          },
          {
            id: 2906433,
            name: "trendyol g",
            luxe: false,
          },
          {
            id: 2924706,
            name: "Siedres x Trendyolmilla",
            luxe: false,
          },
          {
            id: 2938458,
            name: "Drop by TrendyolMilla",
            luxe: false,
          },
        ],
      ],
    },
  ],
  Milla: [
    {
      params: {
        name: "Milla",
      },
      pages: [
        [
          {
            id: 1126870,
            name: "MİLLA",
            luxe: false,
          },
          {
            id: 1244849,
            name: "MİLLAZONE",
            luxe: false,
          },
          {
            id: 3069317,
            name: "MİLLÅC",
            luxe: false,
          },
          {
            id: 2757391,
            name: "Millane",
            luxe: false,
          },
          {
            id: 26644,
            name: "Millac",
            luxe: false,
          },
          {
            id: 2394070,
            name: "Millania",
            luxe: false,
          },
          {
            id: 1073214,
            name: "Millano",
            luxe: false,
          },
          {
            id: 2690753,
            name: "Millay",
            luxe: false,
          },
          {
            id: 2790679,
            name: "millamoda",
            luxe: false,
          },
          {
            id: 2013930,
            name: "millasia",
            luxe: false,
          },
          {
            id: 1807501,
            name: "Millax",
            luxe: false,
          },
          {
            id: 2907106,
            name: "millacasa",
            luxe: false,
          },
          {
            id: 2617043,
            name: "MillaDesignArt",
            luxe: false,
          },
          {
            id: 1298999,
            name: "Millanoo",
            luxe: false,
          },
          {
            id: 1683084,
            name: "Millawanda",
            luxe: false,
          },
          {
            id: 2792171,
            name: "Millacom",
            luxe: false,
          },
          {
            id: 1196869,
            name: "millasalopet",
            luxe: false,
          },
          {
            id: 945801,
            name: "Milla Milla",
            luxe: false,
          },
          {
            id: 1848308,
            name: "Gault Millau",
            luxe: false,
          },
          {
            id: 2530572,
            name: "Millay Jewelry",
            luxe: false,
          },
        ],
      ],
    },
  ],
  TRENDYOLMİLLA: [
    {
      params: {
        name: "TRENDYOLMİLLA",
      },
      pages: [
        [
          {
            id: 40,
            name: "TRENDYOLMİLLA",
            luxe: false,
          },
          {
            id: 1999166,
            name: "TRENDYOLMİLLA PERFUME",
            luxe: false,
          },
          {
            id: 1999167,
            name: "TRENDYOLMİLLA HOME",
            luxe: false,
          },
          {
            id: 2374216,
            name: "Trendyolmilla Beauty",
            luxe: false,
          },
          {
            id: 2924706,
            name: "Siedres x Trendyolmilla",
            luxe: false,
          },
          {
            id: 2938458,
            name: "Drop by TrendyolMilla",
            luxe: false,
          },
          {
            id: 2890058,
            name: "Bella Maison x Trendyolmilla",
            luxe: false,
          },
          {
            id: 2924705,
            name: "Muse for all x Trendyolmilla",
            luxe: false,
          },
        ],
      ],
    },
  ],
  zzzzqqxx: [
    {
      params: {
        name: "zzzzqqxx",
      },
      pages: [[]],
    },
  ],
};

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const brandsByNameReads: Record<string, CapturedPages<Wire<typeof TrendyolBrandList>>[]> =
  brandsByNameReadsRaw;
