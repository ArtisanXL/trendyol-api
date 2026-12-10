// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolNeighborhoodList } from "../../location-schemas.ts";
import type { CapturedPagesFor, Wire } from "./types.ts";

const turkeyNeighborhoodCapturesRaw = [
  {
    cityId: 100,
    parentId: 113,
    pages: [
      [
        {
          id: 53,
          name: "Akören Mah",
          postCode: "01722",
        },
        {
          id: 8,
          name: "Akpınar Mah",
          postCode: "01720",
        },
        {
          id: 21,
          name: "Başpınar Mah",
          postCode: "01720",
        },
        {
          id: 70,
          name: "Boztahta Mah",
          postCode: "01722",
        },
        {
          id: 82,
          name: "Büyüksofulu Mah",
          postCode: "01722",
        },
        {
          id: 99,
          name: "Ceritler Mah",
          postCode: "01722",
        },
        {
          id: 118,
          name: "Dailer Mah",
          postCode: "01722",
        },
        {
          id: 123,
          name: "Darılık Mah",
          postCode: "01722",
        },
        {
          id: 156,
          name: "Dölekli Mah",
          postCode: "01722",
        },
        {
          id: 137,
          name: "Ebrişim Mah",
          postCode: "01722",
        },
        {
          id: 163,
          name: "Eğner Mah",
          postCode: "01722",
        },
        {
          id: 186,
          name: "Gerdibi Mah",
          postCode: "01722",
        },
        {
          id: 232,
          name: "Gireğiyeniköy Mah",
          postCode: "01722",
        },
        {
          id: 274,
          name: "Gökçeköy Mah",
          postCode: "01722",
        },
        {
          id: 159,
          name: "Kabasakal Mah",
          postCode: "01722",
        },
        {
          id: 196,
          name: "Karahan Mah",
          postCode: "01722",
        },
        {
          id: 233,
          name: "Kıcak Mah",
          postCode: "01722",
        },
        {
          id: 198,
          name: "Kışlak Mah",
          postCode: "01722",
        },
        {
          id: 235,
          name: "Kızıldam Mah",
          postCode: "01722",
        },
        {
          id: 269,
          name: "Kökez Mah",
          postCode: "01722",
        },
        {
          id: 302,
          name: "Köprücük Mah",
          postCode: "01722",
        },
        {
          id: 297,
          name: "Küp Mah",
          postCode: "01722",
        },
        {
          id: 331,
          name: "Madenli Mah",
          postCode: "01722",
        },
        {
          id: 29,
          name: "Mansurlu Mah",
          postCode: "01720",
        },
        {
          id: 314,
          name: "Mazılık Mah",
          postCode: "01722",
        },
        {
          id: 378,
          name: "Posyağbasan Mah",
          postCode: "01722",
        },
        {
          id: 39,
          name: "Sinanpaşa Mah",
          postCode: "01720",
        },
        {
          id: 400,
          name: "Topallı Mah",
          postCode: "01722",
        },
        {
          id: 439,
          name: "Uzunkuyu Mah",
          postCode: "01722",
        },
        {
          id: 330,
          name: "Yetimli Mah",
          postCode: "01722",
        },
        {
          id: 368,
          name: "Yüksekören Mah",
          postCode: "01722",
        },
      ],
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const turkeyNeighborhoodCaptures: (CapturedPagesFor<
  Wire<typeof TrendyolNeighborhoodList>
> & { cityId: number })[] = turkeyNeighborhoodCapturesRaw;
