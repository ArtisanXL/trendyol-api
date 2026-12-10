// Sanitized capture of live Trendyol STAGE responses (captured 2026-12-03 by a one-off manual script, not
// kept in the repo). One product with two variants was sent unchanged values: a 1-item batch, and a 3-item batch
// that also carried a barcode that does not exist. Each batch lists every poll of getBatchRequestResult in
// order, so the in-between states (empty or partial `items`, `itemCount` still null) are kept as they came.
// Kept exactly: field names, statuses, the missing top-level `status`, item order, amounts, the Turkish
// failure text. Changed: batch ids and barcodes are pseudonymized, the supplier id is 1111, and every
// timestamp is shifted back by exactly 104 weeks.

import type { TrendyolBatchResult } from "../../batch-schemas.ts";
import type { TrendyolBuyboxResponse } from "../../product-schemas.ts";
import type { CapturedPagesFor, Wire } from "./types.ts";

const batchResultCapturesRaw = [
  {
    parentId: "BATCH-0001",
    pages: [
      {
        batchRequestId: "BATCH-0001",
        items: [],
        creationDate: null,
        lastModification: null,
        sourceType: null,
        itemCount: null,
        failedItemCount: null,
        batchRequestType: null,
        notes: null,
        objectKey: null,
        storeFrontCode: null,
      },
      {
        batchRequestId: "BATCH-0001",
        items: [],
        creationDate: null,
        lastModification: null,
        sourceType: null,
        itemCount: null,
        failedItemCount: null,
        batchRequestType: null,
        notes: null,
        objectKey: null,
        storeFrontCode: null,
      },
      {
        batchRequestId: "BATCH-0001",
        items: [],
        creationDate: 1733417358846,
        lastModification: 1733417358846,
        sourceType: "API",
        itemCount: 1,
        failedItemCount: 0,
        batchRequestType: "ProductInventoryUpdate",
        notes: null,
        objectKey: null,
        storeFrontCode: null,
      },
      {
        batchRequestId: "BATCH-0001",
        items: [
          {
            requestItem: {
              updateRequestDate: "2024-12-05T16:49:18.847+00:00",
              quantity: 336,
              salePrice: 500,
              barcode: "BC-0001",
              listPrice: 500,
            },
            status: "SUCCESS",
            failureReasons: [],
          },
        ],
        creationDate: 1733417358846,
        lastModification: 1733417358846,
        sourceType: "API",
        itemCount: 1,
        failedItemCount: 0,
        batchRequestType: "ProductInventoryUpdate",
        notes: null,
        objectKey: null,
        storeFrontCode: null,
      },
    ],
  },
  {
    parentId: "BATCH-0002",
    pages: [
      {
        batchRequestId: "BATCH-0002",
        items: [],
        creationDate: null,
        lastModification: null,
        sourceType: null,
        itemCount: null,
        failedItemCount: null,
        batchRequestType: null,
        notes: null,
        objectKey: null,
        storeFrontCode: null,
      },
      {
        batchRequestId: "BATCH-0002",
        items: [
          {
            requestItem: {
              updateRequestDate: "2024-12-05T16:49:24.379+00:00",
              quantity: 3,
              salePrice: 500,
              barcode: "BC-0002",
              listPrice: 500,
            },
            status: "SUCCESS",
            failureReasons: [],
          },
        ],
        creationDate: 1733417364377,
        lastModification: 1733417364377,
        sourceType: "API",
        itemCount: 3,
        failedItemCount: 0,
        batchRequestType: "ProductInventoryUpdate",
        notes: null,
        objectKey: null,
        storeFrontCode: null,
      },
      {
        batchRequestId: "BATCH-0002",
        items: [
          {
            requestItem: {
              updateRequestDate: "2024-12-05T16:49:24.379+00:00",
              quantity: 3,
              salePrice: 500,
              barcode: "BC-0002",
              listPrice: 500,
            },
            status: "SUCCESS",
            failureReasons: [],
          },
        ],
        creationDate: 1733417364377,
        lastModification: 1733417364377,
        sourceType: "API",
        itemCount: 3,
        failedItemCount: 0,
        batchRequestType: "ProductInventoryUpdate",
        notes: null,
        objectKey: null,
        storeFrontCode: null,
      },
      {
        batchRequestId: "BATCH-0002",
        items: [
          {
            requestItem: {
              updateRequestDate: "2024-12-05T16:49:24.379+00:00",
              quantity: 3,
              salePrice: 500,
              barcode: "BC-0002",
              listPrice: 500,
            },
            status: "SUCCESS",
            failureReasons: [],
          },
        ],
        creationDate: 1733417364377,
        lastModification: 1733417364377,
        sourceType: "API",
        itemCount: 3,
        failedItemCount: 0,
        batchRequestType: "ProductInventoryUpdate",
        notes: null,
        objectKey: null,
        storeFrontCode: null,
      },
      {
        batchRequestId: "BATCH-0002",
        items: [
          {
            requestItem: {
              updateRequestDate: "2024-12-05T16:49:24.379+00:00",
              quantity: 3,
              salePrice: 500,
              barcode: "BC-0002",
              listPrice: 500,
            },
            status: "SUCCESS",
            failureReasons: [],
          },
          {
            requestItem: {
              updateRequestDate: "2024-12-05T16:49:24.379+00:00",
              quantity: 1,
              salePrice: null,
              barcode: "BC-0003",
              listPrice: null,
            },
            status: "FAILED",
            failureReasons: ["1111  tedarikçi id si ve BC-0003 barkod ile ürün bulunamadı."],
          },
          {
            requestItem: {
              updateRequestDate: "2024-12-05T16:49:24.379+00:00",
              quantity: 336,
              salePrice: 500,
              barcode: "BC-0001",
              listPrice: 500,
            },
            status: "SUCCESS",
            failureReasons: [],
          },
        ],
        creationDate: 1733417364377,
        lastModification: 1733417364377,
        sourceType: "API",
        itemCount: 3,
        failedItemCount: 1,
        batchRequestType: "ProductInventoryUpdate",
        notes: null,
        objectKey: null,
        storeFrontCode: null,
      },
    ],
  },
  {
    parentId: "BATCH-0000",
    pages: [
      {
        batchRequestId: "BATCH-0000",
        items: [],
        creationDate: null,
        lastModification: null,
        sourceType: null,
        itemCount: null,
        failedItemCount: null,
        batchRequestType: null,
        notes: null,
        objectKey: null,
        storeFrontCode: null,
      },
    ],
  },
];

// getBuyboxInformation for the two variants of that product.
const buyboxCaptureRaw = {
  buyboxInfo: [
    {
      barcode: "BC-0001",
      buyboxPrice: 493,
      buyboxOrder: 1,
      hasMultipleSeller: false,
    },
    {
      barcode: "BC-0002",
      buyboxPrice: 500,
      buyboxOrder: 1,
      hasMultipleSeller: false,
    },
  ],
};

// The raw literals keep the undocumented fields the schemas drop; assigning them through a typed binding
// still fails typecheck when a capture stops matching its schema's input side.
export const batchResultCaptures: CapturedPagesFor<Wire<typeof TrendyolBatchResult>>[] =
  batchResultCapturesRaw;
export const buyboxCapture: Wire<typeof TrendyolBuyboxResponse> = buyboxCaptureRaw;
