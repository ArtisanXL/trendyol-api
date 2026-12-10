// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolAttributeValuePage } from "../../catalog-schemas.ts";
import type { CapturedPagesFor, Wire } from "./types.ts";

const categoryAttributeValueReadsRaw = [
  {
    parentId: 15,
    categoryId: 387,
    attributeId: 15,
    pages: [
      {
        content: [
          {
            attributeValueId: 110,
            attributeValue: "Analog",
          },
          {
            attributeValueId: 750,
            attributeValue: "Analog & Dijital",
          },
          {
            attributeValueId: 752,
            attributeValue: "Dokunmatik",
          },
          {
            attributeValueId: 753,
            attributeValue: "Kinetik",
          },
          {
            attributeValueId: 10613593,
            attributeValue: "Kurmalı",
          },
          {
            attributeValueId: 111,
            attributeValue: "Otomatik",
          },
          {
            attributeValueId: 755,
            attributeValue: "Quartz",
          },
          {
            attributeValueId: 756,
            attributeValue: "Solar",
          },
        ],
        page: 0,
        size: 50,
        totalElements: 8,
        totalPages: 1,
      },
    ],
  },
  {
    parentId: 1203,
    categoryId: 387,
    attributeId: 1203,
    pages: [
      {
        content: [
          {
            attributeValueId: 10621747,
            attributeValue: "23A",
          },
          {
            attributeValueId: 10621720,
            attributeValue: "9V",
          },
          {
            attributeValueId: 10621734,
            attributeValue: "AA",
          },
          {
            attributeValueId: 10621741,
            attributeValue: "AAA",
          },
          {
            attributeValueId: 10621721,
            attributeValue: "AAAA",
          },
          {
            attributeValueId: 10621750,
            attributeValue: "C",
          },
          {
            attributeValueId: 10621725,
            attributeValue: "CR123A",
          },
          {
            attributeValueId: 10621722,
            attributeValue: "CR2032",
          },
          {
            attributeValueId: 10621724,
            attributeValue: "D",
          },
          {
            attributeValueId: 10621729,
            attributeValue: "Uygulanabilir Değil",
          },
        ],
        page: 0,
        size: 50,
        totalElements: 10,
        totalPages: 1,
      },
    ],
  },
  {
    parentId: 303,
    categoryId: 387,
    attributeId: 303,
    pages: [
      {
        content: [
          {
            attributeValueId: 3050,
            attributeValue: "Altın",
          },
          {
            attributeValueId: 10631395,
            attributeValue: "Altın - Pembe",
          },
          {
            attributeValueId: 3051,
            attributeValue: "Bakır",
          },
          {
            attributeValueId: 3052,
            attributeValue: "Bej",
          },
          {
            attributeValueId: 3053,
            attributeValue: "Beyaz",
          },
          {
            attributeValueId: 3054,
            attributeValue: "Bordo",
          },
          {
            attributeValueId: 3055,
            attributeValue: "Bronz",
          },
          {
            attributeValueId: 3056,
            attributeValue: "Çok Renkli",
          },
          {
            attributeValueId: 3057,
            attributeValue: "Desenli",
          },
          {
            attributeValueId: 3059,
            attributeValue: "Füme",
          },
          {
            attributeValueId: 3058,
            attributeValue: "Fuşya",
          },
          {
            attributeValueId: 3060,
            attributeValue: "Gri",
          },
          {
            attributeValueId: 3061,
            attributeValue: "Gümüş",
          },
          {
            attributeValueId: 10630414,
            attributeValue: "Gümüş - Altın",
          },
          {
            attributeValueId: 10630415,
            attributeValue: "Gümüş - Pembe",
          },
          {
            attributeValueId: 1219984,
            attributeValue: "Haki",
          },
          {
            attributeValueId: 3062,
            attributeValue: "İki Renk",
          },
          {
            attributeValueId: 3063,
            attributeValue: "Kahverengi",
          },
          {
            attributeValueId: 3064,
            attributeValue: "Kırmızı",
          },
          {
            attributeValueId: 3065,
            attributeValue: "Lacivert",
          },
          {
            attributeValueId: 3066,
            attributeValue: "Mavi",
          },
          {
            attributeValueId: 3067,
            attributeValue: "Metalik",
          },
          {
            attributeValueId: 3068,
            attributeValue: "Mor",
          },
          {
            attributeValueId: 3069,
            attributeValue: "Pembe",
          },
          {
            attributeValueId: 3070,
            attributeValue: "Rose Gold",
          },
          {
            attributeValueId: 3071,
            attributeValue: "Sarı",
          },
          {
            attributeValueId: 3072,
            attributeValue: "Sedef",
          },
          {
            attributeValueId: 3074,
            attributeValue: "Şeffaf",
          },
          {
            attributeValueId: 3073,
            attributeValue: "Siyah",
          },
          {
            attributeValueId: 3075,
            attributeValue: "Turkuaz",
          },
          {
            attributeValueId: 3076,
            attributeValue: "Turuncu",
          },
          {
            attributeValueId: 3077,
            attributeValue: "Yeşil",
          },
        ],
        page: 0,
        size: 50,
        totalElements: 32,
        totalPages: 1,
      },
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const categoryAttributeValueReads: (CapturedPagesFor<
  Wire<typeof TrendyolAttributeValuePage>
> & { categoryId: number; attributeId: number })[] = categoryAttributeValueReadsRaw;
