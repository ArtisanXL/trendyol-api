// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolCargoInvoicePage } from "../../finance-schemas.ts";
import type { CapturedPagesFor, Wire } from "./types.ts";

const cargoInvoiceItemPagesRaw = [
  {
    parentId: "REF-0027",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 1,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000072,
            orderNumber: "90000000070",
            amount: 146.1,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0029",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 1,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000080,
            orderNumber: "90000000078",
            amount: 146.1,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0031",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 1,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000115,
            orderNumber: "90000000113",
            amount: 135.99,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0033",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 2,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000149,
            orderNumber: "90000000147",
            amount: 135.99,
            desi: 1,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000122,
            orderNumber: "90000000120",
            amount: 162.49,
            desi: 4,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0034",
    pages: [
      {
        page: 0,
        size: 0,
        totalPages: 0,
        totalElements: 0,
        content: [],
      },
    ],
  },
  {
    parentId: "REF-0036",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 3,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000108,
            orderNumber: "90000000106",
            amount: 135.99,
            desi: 1,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000092,
            orderNumber: "90000000090",
            amount: 146.1,
            desi: 1,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000099,
            orderNumber: "90000000097",
            amount: 146.1,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0038",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 1,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000163,
            orderNumber: "90000000161",
            amount: 146.1,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0040",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 3,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000202,
            orderNumber: "90000000200",
            amount: 99.99,
            desi: 0,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000192,
            orderNumber: "90000000190",
            amount: 146.1,
            desi: 1,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000185,
            orderNumber: "90000000183",
            amount: 99.99,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0042",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 1,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000156,
            orderNumber: "90000000154",
            amount: 135.99,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0044",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 6,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000233,
            orderNumber: "90000000231",
            amount: 99.99,
            desi: 1,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000226,
            orderNumber: "90000000224",
            amount: 135.99,
            desi: 1,
          },
          {
            shipmentPackageType: "İade Kargo Bedeli",
            parcelUniqueId: 9000000000000269,
            orderNumber: "90000000224",
            amount: 146.09,
            desi: 1,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000178,
            orderNumber: "90000000176",
            amount: 99.99,
            desi: 1,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000171,
            orderNumber: "90000000169",
            amount: 135.99,
            desi: 1,
          },
          {
            shipmentPackageType: "İade Kargo Bedeli",
            parcelUniqueId: 9000000000000264,
            orderNumber: "90000000176",
            amount: 146.09,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0046",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 1,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000218,
            orderNumber: "90000000216",
            amount: 146.1,
            desi: 0,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0048",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 1,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000242,
            orderNumber: "90000000240",
            amount: 135.99,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0050",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 2,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000256,
            orderNumber: "90000000254",
            amount: 135.99,
            desi: 0,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000409,
            orderNumber: "90000000376",
            amount: 146.1,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0052",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 1,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000249,
            orderNumber: "90000000247",
            amount: 99.99,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0054",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 4,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000410,
            orderNumber: "90000000411",
            amount: 135.99,
            desi: 1,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000412,
            orderNumber: "90000000413",
            amount: 146.1,
            desi: 1,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000414,
            orderNumber: "90000000415",
            amount: 146.1,
            desi: 1,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000416,
            orderNumber: "90000000417",
            amount: 135.99,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0056",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 1,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000418,
            orderNumber: "90000000419",
            amount: 135.99,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0058",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 1,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000420,
            orderNumber: "90000000421",
            amount: 135.99,
            desi: 1,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0060",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 2,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000422,
            orderNumber: "90000000423",
            amount: 146.1,
            desi: 0,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000424,
            orderNumber: "90000000425",
            amount: 135.99,
            desi: 0,
          },
        ],
      },
    ],
  },
  {
    parentId: "REF-0062",
    pages: [
      {
        page: 0,
        size: 500,
        totalPages: 1,
        totalElements: 2,
        content: [
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000426,
            orderNumber: "90000000427",
            amount: 135.99,
            desi: 1,
          },
          {
            shipmentPackageType: "Gönderi Kargo Bedeli",
            parcelUniqueId: 9000000000000428,
            orderNumber: "90000000429",
            amount: 135.99,
            desi: 1,
          },
        ],
      },
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const cargoInvoiceItemPages: CapturedPagesFor<Wire<typeof TrendyolCargoInvoicePage>>[] =
  cargoInvoiceItemPagesRaw;
