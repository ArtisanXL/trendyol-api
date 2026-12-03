// Sanitized capture of a live Trendyol STAGE `getCommonLabel` answer (captured 2026-12-03 by hand, one GET
// after a `createCommonLabel` on an Aras Kargo package). Stage answered 200 for every numeric tracking
// number, even one that belongs to no package, and sent a PDF link with `labelType: "CARGO"` instead of the
// documented ZPL string. Kept: field names and values of `format` and `labelType`. Changed: the tracking
// number, and the label link (a real link carries an encoded company id).
export const commonLabelCaptures = [
  {
    parentId: "7260000000000001",
    pages: [
      {
        data: [
          {
            label: "https://example.invalid/label/CARGO-0001",
            format: "PDF",
            labelType: "CARGO",
          },
        ],
      },
    ],
  },
];
