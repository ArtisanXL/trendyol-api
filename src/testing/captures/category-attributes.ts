// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolCategoryAttributes } from "../../catalog-schemas.ts";
import type { CapturedPagesFor, Wire } from "./types.ts";

const categoryAttributeReadsRaw = [
  {
    parentId: 387,
    pages: [
      {
        id: 387,
        name: "Saat",
        displayName: "Saat",
        categoryAttributes: [
          {
            allowCustom: true,
            attribute: {
              id: 1301,
              name: "Üçüncül İthalatçı Mail Adresi",
            },
            categoryId: 387,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: false,
            attribute: {
              id: 15,
              name: "Mekanizma",
            },
            categoryId: 387,
            required: true,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: false,
            attribute: {
              id: 1203,
              name: "Batarya Boyutu",
            },
            categoryId: 387,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1216,
              name: "Birincil İthalatçı Adı",
            },
            categoryId: 387,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1300,
              name: "Üçüncül İthalatçı Adı",
            },
            categoryId: 387,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1302,
              name: "Üçüncül İthalatçı Adres Bilgisi",
            },
            categoryId: 387,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1299,
              name: "İkincil İthalatçı Adres Bilgisi",
            },
            categoryId: 387,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: false,
            attribute: {
              id: 303,
              name: "Kordon Renk",
            },
            categoryId: 387,
            required: true,
            varianter: false,
            slicer: true,
            allowMultipleAttributeValues: false,
          },
        ],
      },
    ],
  },
  {
    parentId: 394,
    pages: [
      {
        id: 394,
        name: "Şapka",
        displayName: "Şapka",
        categoryAttributes: [
          {
            allowCustom: false,
            attribute: {
              id: 870,
              name: "Persona",
            },
            categoryId: 394,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: false,
            attribute: {
              id: 14,
              name: "Materyal",
            },
            categoryId: 394,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1296,
              name: "Üretici Adres Bilgisi",
            },
            categoryId: 394,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1324,
              name: "Kullanım Talimatı",
            },
            categoryId: 394,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1305,
              name: "Birincil İthalatçı Mail Adresi",
            },
            categoryId: 394,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: false,
            attribute: {
              id: 1192,
              name: "Menşei",
            },
            categoryId: 394,
            required: true,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1299,
              name: "İkincil İthalatçı Adres Bilgisi",
            },
            categoryId: 394,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1294,
              name: "Üretici Mail Adresi",
            },
            categoryId: 394,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
        ],
      },
    ],
  },
  {
    parentId: 453,
    pages: [
      {
        id: 453,
        name: "Bebek Banyo Aksesuarı",
        displayName: "Bebek Banyo Aksesuarı",
        categoryAttributes: [
          {
            allowCustom: true,
            attribute: {
              id: 1298,
              name: "İkincil İthalatçı Mail Adresi",
            },
            categoryId: 453,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1304,
              name: "Birincil İthalatçı Adres Bilgisi",
            },
            categoryId: 453,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: false,
            attribute: {
              id: 348,
              name: "Web Color",
            },
            categoryId: 453,
            required: true,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1216,
              name: "Birincil İthalatçı Adı",
            },
            categoryId: 453,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1305,
              name: "Birincil İthalatçı Mail Adresi",
            },
            categoryId: 453,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1294,
              name: "Üretici Mail Adresi",
            },
            categoryId: 453,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1296,
              name: "Üretici Adres Bilgisi",
            },
            categoryId: 453,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
          {
            allowCustom: true,
            attribute: {
              id: 1244,
              name: "Paket Görseli (ön)",
            },
            categoryId: 453,
            required: false,
            varianter: false,
            slicer: false,
            allowMultipleAttributeValues: false,
          },
        ],
      },
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const categoryAttributeReads: CapturedPagesFor<Wire<typeof TrendyolCategoryAttributes>>[] =
  categoryAttributeReadsRaw;
