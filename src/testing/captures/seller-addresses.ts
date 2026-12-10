// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolSellerAddresses } from "../../seller-schemas.ts";
import type { CapturedPages, Wire } from "./types.ts";

const sellerAddressCapturesRaw = [
  {
    params: {},
    pages: [
      {
        supplierAddresses: [
          {
            id: 9000001,
            addressType: "Shipment",
            country: "Türkiye",
            city: "X",
            cityCode: 0,
            district: "X",
            districtId: 0,
            postCode: "X",
            address: "X",
            stateCountyProvince: null,
            buildingNumber: null,
            isDefault: true,
            shortAddress: null,
            fullAddress: "X",
            isShipmentAddress: true,
            isReturningAddress: false,
            isInvoiceAddress: false,
          },
          {
            id: 9000002,
            addressType: "Returning",
            country: "Türkiye",
            city: "X",
            cityCode: 0,
            district: "X",
            districtId: 0,
            postCode: "X",
            address: "X",
            stateCountyProvince: null,
            buildingNumber: null,
            isDefault: true,
            shortAddress: null,
            fullAddress: "X",
            isShipmentAddress: false,
            isReturningAddress: true,
            isInvoiceAddress: false,
          },
          {
            id: 9000003,
            addressType: "Invoice",
            country: "Türkiye",
            city: "X",
            cityCode: 0,
            district: "X",
            districtId: 0,
            postCode: "X",
            address: "X",
            stateCountyProvince: null,
            buildingNumber: null,
            isDefault: true,
            shortAddress: null,
            fullAddress: "X",
            isShipmentAddress: false,
            isReturningAddress: false,
            isInvoiceAddress: true,
          },
        ],
        defaultShipmentAddress: {
          id: 9000001,
          addressType: "Shipment",
          country: "Türkiye",
          city: "X",
          cityCode: 0,
          district: "X",
          districtId: 0,
          postCode: "X",
          address: "X",
          stateCountyProvince: null,
          buildingNumber: null,
          isDefault: true,
          shortAddress: null,
          fullAddress: "X",
          isShipmentAddress: true,
          isReturningAddress: false,
          isInvoiceAddress: false,
        },
        defaultInvoiceAddress: {
          id: 9000003,
          addressType: "Invoice",
          country: "Türkiye",
          city: "X",
          cityCode: 0,
          district: "X",
          districtId: 0,
          postCode: "X",
          address: "X",
          stateCountyProvince: null,
          buildingNumber: null,
          isDefault: true,
          shortAddress: null,
          fullAddress: "X",
          isShipmentAddress: false,
          isReturningAddress: false,
          isInvoiceAddress: true,
        },
        defaultReturningAddress: {
          present: true,
        },
      },
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const sellerAddressCaptures: CapturedPages<Wire<typeof TrendyolSellerAddresses>>[] =
  sellerAddressCapturesRaw;
