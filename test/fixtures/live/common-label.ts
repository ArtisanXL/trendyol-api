// Sanitized capture of a live Trendyol STAGE `getCommonLabel` answer (re-captured 2026-12-07 by hand, one GET
// on an Aras Kargo package). Stage answers 200 for every numeric tracking number, even one that belongs to no
// package, always with one canned label: a ZPL string (stage has a literal placeholder where the barcode goes; shortened here) and
// `format: "ZPL"`, plus `labelType: "CARGO"` for Aras packages. On 2026-12-03 the same call looked like a PDF
// link; that did not reproduce. Kept: field names and the `format` and `labelType` values. Changed: the
// tracking number, and the ZPL body (shortened).
export const commonLabelCaptures = [
  {
    parentId: "7260000000000001",
    pages: [
      {
        data: [
          {
            label: "^XA^POI^FS^FO50,50^FDBARCODE^FS^XZ",
            format: "ZPL",
            labelType: "CARGO",
          },
        ],
      },
    ],
  },
];
