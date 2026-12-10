// Sanitized capture of live Trendyol responses (read-only GETs, captured 2026-12-01)
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.

import type { TrendyolClaimPage } from "../../order-schemas.ts";
import type { CapturedPages, Wire } from "./types.ts";

const claimWindowsRaw = [
  {
    params: {
      startDate: 1732050041109,
      endDate: 1733259641108,
      size: 200,
    },
    pages: [
      {
        totalElements: 0,
        totalPages: 0,
        page: 0,
        size: 0,
        content: null,
      },
    ],
  },
  {
    params: {
      startDate: 1730840441109,
      endDate: 1732050041108,
      size: 200,
    },
    pages: [
      {
        totalElements: 0,
        totalPages: 0,
        page: 0,
        size: 0,
        content: null,
      },
    ],
  },
  {
    params: {
      startDate: 1729630841109,
      endDate: 1730840441108,
      size: 200,
    },
    pages: [
      {
        totalElements: 0,
        totalPages: 0,
        page: 0,
        size: 0,
        content: null,
      },
    ],
  },
  {
    params: {
      startDate: 1728421241109,
      endDate: 1729630841108,
      size: 200,
    },
    pages: [
      {
        totalElements: 1,
        totalPages: 1,
        page: 0,
        size: 1,
        content: [
          {
            id: "REF-0006",
            claimId: "REF-0006",
            channelId: 1,
            orderNumber: "90000000154",
            orderDate: 1727957130954,
            customerFirstName: "X",
            customerLastName: "X",
            claimDate: 1728375686607,
            cargoTrackingNumber: 9000000000000261,
            cargoProviderName: "Yurtiçi Kargo Marketplace",
            orderShipmentPackageId: 9000000262,
            items: [
              {
                orderLine: {
                  id: 9000000159,
                  productName: "Sample Product 8",
                  barcode: "REF-0004",
                  merchantSku: "REF-0004",
                  productColor: "",
                  productSize: "Tek Ebat",
                  price: 244.65,
                  vatBaseAmount: 20,
                  vatRate: 20,
                  salesCampaignId: 61,
                  productCategory: "Pasta Cila",
                  lineItems: null,
                },
                claimItems: [
                  {
                    id: "REF-0007",
                    orderLineItemId: 9000000158,
                    customerClaimItemReason: {
                      id: 0,
                      name: "X",
                      externalReasonId: 0,
                      code: "X",
                    },
                    trendyolClaimItemReason: {
                      id: 9263,
                      name: "Bedeni/Ebatı Küçük Geldi",
                      externalReasonId: 73,
                      code: "SMALLSIZE",
                    },
                    claimItemStatus: {
                      name: "Cancelled",
                    },
                    note: "X",
                    customerNote: "X",
                    resolved: true,
                    autoAccepted: null,
                    acceptedBySeller: null,
                    acceptDetail: null,
                  },
                ],
              },
            ],
            lastModifiedDate: 1728980486786,
            orderOutboundPackageId: 9000000155,
            sellerOtp: "",
            sellerDeliveryMethod: "",
            sellerCollectionPointDetails: {
              collectionPointId: "X",
            },
          },
        ],
      },
    ],
  },
  {
    params: {
      startDate: 1727211641109,
      endDate: 1728421241108,
      size: 200,
    },
    pages: [
      {
        totalElements: 1,
        totalPages: 1,
        page: 0,
        size: 1,
        content: [
          {
            id: "REF-0008",
            claimId: "REF-0008",
            channelId: 1,
            orderNumber: "90000000176",
            orderDate: 1727686999870,
            customerFirstName: "X",
            customerLastName: "X",
            claimDate: 1727865431618,
            cargoTrackingNumber: 9000000000000264,
            cargoProviderName: "Yurtiçi Kargo Marketplace",
            cargoSenderNumber: "900000000265",
            cargoTrackingLink: "https://example.invalid/redacted",
            orderShipmentPackageId: 9000000266,
            items: [
              {
                orderLine: {
                  id: 9000000181,
                  productName: "Sample Product 4",
                  barcode: "REF-0002",
                  merchantSku: "REF-0002",
                  productColor: "",
                  productSize: "Tek Ebat",
                  price: 174.75,
                  vatBaseAmount: 20,
                  vatRate: 20,
                  salesCampaignId: 61,
                  productCategory: "Pasta Cila",
                  lineItems: null,
                },
                claimItems: [
                  {
                    id: "REF-0009",
                    orderLineItemId: 9000000180,
                    customerClaimItemReason: {
                      id: 0,
                      name: "X",
                      externalReasonId: 0,
                      code: "X",
                    },
                    trendyolClaimItemReason: {
                      id: 9263,
                      name: "Bedeni/Ebatı Küçük Geldi",
                      externalReasonId: 73,
                      code: "SMALLSIZE",
                    },
                    claimItemStatus: {
                      name: "Accepted",
                    },
                    autoApproveDate: 1728114534522,
                    note: "X",
                    resolved: true,
                    autoAccepted: null,
                    acceptedBySeller: true,
                    acceptDetail: "X",
                  },
                ],
              },
            ],
            lastModifiedDate: 1727941752438,
            orderOutboundPackageId: 9000000177,
            sellerOtp: "",
            sellerDeliveryMethod: "",
            sellerCollectionPointDetails: {
              collectionPointId: "X",
            },
          },
        ],
      },
    ],
  },
  {
    params: {
      startDate: 1726002041109,
      endDate: 1727211641108,
      size: 200,
    },
    pages: [
      {
        totalElements: 2,
        totalPages: 1,
        page: 0,
        size: 2,
        content: [
          {
            id: "REF-0010",
            claimId: "REF-0010",
            channelId: 1,
            orderNumber: "90000000247",
            orderDate: 1725512733274,
            customerFirstName: "X",
            customerLastName: "X",
            claimDate: 1726128329728,
            cargoProviderName: "",
            orderShipmentPackageId: 9000000267,
            items: [
              {
                orderLine: {
                  id: 9000000252,
                  productName: "Sample Product 10",
                  barcode: "9000000000235",
                  merchantSku: "9000000000235",
                  productColor: "",
                  productSize: "Tek Ebat",
                  price: 115.28,
                  vatBaseAmount: 20,
                  vatRate: 20,
                  salesCampaignId: 61,
                  productCategory: "Oda Kokusu",
                  lineItems: null,
                },
                claimItems: [
                  {
                    id: "REF-0011",
                    orderLineItemId: 9000000251,
                    customerClaimItemReason: {
                      id: 0,
                      name: "X",
                      externalReasonId: 0,
                      code: "X",
                    },
                    trendyolClaimItemReason: {
                      id: 9268,
                      name: "Teslim edilemeyen gönderi",
                      externalReasonId: 2015,
                      code: "UNDELIVERED",
                    },
                    claimItemStatus: {
                      name: "Accepted",
                    },
                    note: "X",
                    resolved: true,
                    autoAccepted: null,
                    acceptedBySeller: false,
                    acceptDetail: "X",
                  },
                ],
              },
            ],
            lastModifiedDate: 1726128335604,
            orderOutboundPackageId: 9000000248,
            sellerOtp: "",
            sellerDeliveryMethod: "",
            sellerCollectionPointDetails: {
              collectionPointId: "X",
            },
          },
          {
            id: "REF-0012",
            claimId: "REF-0012",
            channelId: 1,
            orderNumber: "90000000224",
            orderDate: 1726601954091,
            customerFirstName: "X",
            customerLastName: "X",
            claimDate: 1726824092673,
            cargoTrackingNumber: 9000000000000269,
            cargoProviderName: "Yurtiçi Kargo Marketplace",
            cargoSenderNumber: "900000000270",
            cargoTrackingLink: "https://example.invalid/redacted",
            orderShipmentPackageId: 9000000271,
            items: [
              {
                orderLine: {
                  id: 9000000229,
                  productName: "Sample Product 8",
                  barcode: "REF-0004",
                  merchantSku: "REF-0004",
                  productColor: "",
                  productSize: "Tek Ebat",
                  price: 244.65,
                  vatBaseAmount: 20,
                  vatRate: 20,
                  salesCampaignId: 61,
                  productCategory: "Pasta Cila",
                  lineItems: null,
                },
                claimItems: [
                  {
                    id: "REF-0013",
                    orderLineItemId: 9000000228,
                    customerClaimItemReason: {
                      id: 0,
                      name: "X",
                      externalReasonId: 0,
                      code: "X",
                    },
                    trendyolClaimItemReason: {
                      id: 9272,
                      name: "Vazgeçtim",
                      externalReasonId: 25,
                      code: "ABANDON",
                    },
                    claimItemStatus: {
                      name: "Accepted",
                    },
                    autoApproveDate: 1727165478954,
                    note: "X",
                    resolved: true,
                    autoAccepted: null,
                    acceptedBySeller: true,
                    acceptDetail: "X",
                  },
                ],
              },
            ],
            lastModifiedDate: 1726912372946,
            orderOutboundPackageId: 9000000225,
            sellerOtp: "",
            sellerDeliveryMethod: "",
            sellerCollectionPointDetails: {
              collectionPointId: "X",
            },
          },
        ],
      },
    ],
  },
  {
    params: {
      startDate: 1724792441109,
      endDate: 1726002041108,
      size: 200,
    },
    pages: [
      {
        totalElements: 0,
        totalPages: 0,
        page: 0,
        size: 0,
        content: null,
      },
    ],
  },
];

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const claimWindows: CapturedPages<Wire<typeof TrendyolClaimPage>>[] = claimWindowsRaw;
