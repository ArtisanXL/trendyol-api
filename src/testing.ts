// Test-only entry point (`@artisanxl/trendyol-api/testing`): sanitized captures of real Trendyol responses.
// The main entry never imports this file, so the captures stay out of production bundles.
//
// The captures are the raw wire JSON (numeric ids, nulls, undocumented fields), the same pages the client
// receives from `fetch`. They are typed with the *input* side of the package's own response schemas, so a
// capture that stops matching the schemas fails typecheck. Run them through `TrendyolClient` (inject a fake
// `fetch`) to get the parsed `Trendyol*` types. Shapes and values may change whenever the captures are refreshed.

import type * as z from "zod/mini";
import {
  batchResultCaptures as batchResultsRaw,
  buyboxCapture as buyboxRaw,
} from "../test/fixtures/live/batch-results.ts";
import { cargoInvoiceItemPages as cargoInvoicesRaw } from "../test/fixtures/live/cargo-invoices.ts";
import { claimItemAuditCaptures as claimItemAuditsRaw } from "../test/fixtures/live/claim-item-audits.ts";
import { claimWindows as claimsRaw } from "../test/fixtures/live/claims.ts";
import { commonLabelCaptures as commonLabelRaw } from "../test/fixtures/live/common-label.ts";
import { financeWindows as financeRaw } from "../test/fixtures/live/finance.ts";
import { financeByPaymentOrderPages as financeByPaymentOrderRaw } from "../test/fixtures/live/finance-by-payment-order.ts";
import { orderStreamWindows as orderStreamRaw } from "../test/fixtures/live/orders-stream.ts";
import { paymentOrderPages as paymentOrdersRaw } from "../test/fixtures/live/payment-orders.ts";
import { stageTestOrderCaptures as stageTestOrdersRaw } from "../test/fixtures/live/stage-test-orders.ts";
import type { TrendyolClaimItemAudit as ClaimItemAuditSchema } from "./claim-extras-schemas.ts";
import type {
  TrendyolCargoInvoicePage,
  TrendyolFinancialPage,
  TrendyolPaymentOrderPage,
} from "./finance-schemas.ts";
import type { TrendyolClaimPage, TrendyolOrderStreamPage } from "./order-schemas.ts";
import type { TrendyolCommonLabelResponse } from "./order-write-schemas.ts";
import type { TrendyolBatchResult, TrendyolBuyboxResponse } from "./product-write-schemas.ts";
import type { TrendyolTestOrderCreated } from "./stage-schemas.ts";

export {
  createVirtualClock,
  type VirtualClock,
  type VirtualClockOptions,
} from "./virtual-clock.ts";

/** One captured request: its query parameters and the raw response pages it returned, in order. */
export interface CapturedPages<Page> {
  params: Record<string, number | string>;
  pages: Page[];
}

/** Like {@link CapturedPages}, for captures keyed by a parent id (a payment order, a cargo invoice, a claim item). */
export interface CapturedPagesFor<Page> {
  parentId: number | string;
  pages: Page[];
}

type FinancialPageWire = z.input<typeof TrendyolFinancialPage>;
type PaymentOrderPageWire = z.input<typeof TrendyolPaymentOrderPage>;
type CargoInvoicePageWire = z.input<typeof TrendyolCargoInvoicePage>;
type OrderStreamPageWire = z.input<typeof TrendyolOrderStreamPage>;
type ClaimPageWire = z.input<typeof TrendyolClaimPage>;
type BatchResultWire = z.input<typeof TrendyolBatchResult>;
type BuyboxWire = z.input<typeof TrendyolBuyboxResponse>;
type TestOrderCreatedWire = z.input<typeof TrendyolTestOrderCreated>;

/** A captured stage answer: the status code and the parsed JSON body (`null` for an empty body). */
export interface StageCapture<Body> {
  status: number;
  body: Body;
}
interface StageErrorBody {
  timestamp: number;
  exception: string;
  message: string;
  errors: unknown[];
}
export interface StageTestOrderCaptures {
  createTestOrder: StageCapture<TestOrderCreatedWire>;
  updateTestOrderStatus: StageCapture<null>;
  moveTestClaimToWaitingInAction: StageCapture<null>;
  errors: {
    missingSellerHeader: StageCapture<StageErrorBody>;
    unknownPackage: StageCapture<StageErrorBody>;
    unknownBarcode: StageCapture<StageErrorBody>;
  };
}
type CommonLabelWire = z.input<typeof TrendyolCommonLabelResponse>;
type TrendyolClaimItemAuditWire = z.input<typeof ClaimItemAuditSchema>;

/** `settlements` (Sale, Return) and `otherfinancials` (Stoppage, DeductionInvoices, ...) windows, keyed by transaction type. */
export const financeCaptures: Record<string, CapturedPages<FinancialPageWire>[]> = financeRaw;

/** Every financial row of one payment order, per `variant`. `parentId` is the payment order id. */
export const financeByPaymentOrderCaptures: (CapturedPagesFor<FinancialPageWire> & {
  variant: string;
})[] = financeByPaymentOrderRaw;

/** Order stream windows (shipment packages). */
export const orderStreamCaptures: CapturedPages<OrderStreamPageWire>[] = orderStreamRaw;

/** Claim windows. Empty windows keep their `content: null`. */
export const claimCaptures: CapturedPages<ClaimPageWire>[] = claimsRaw;

/** Cargo invoice items, one capture per invoice serial number (`parentId`). */
export const cargoInvoiceCaptures: CapturedPagesFor<CargoInvoicePageWire>[] = cargoInvoicesRaw;

/** The paid payment orders listing. */
export const paymentOrderCaptures: CapturedPages<PaymentOrderPageWire>[] = paymentOrdersRaw;

/** Claim item audit trails, one capture per claim item (`parentId`); pages are bare arrays. */
export const claimItemAuditCaptures: CapturedPagesFor<TrendyolClaimItemAuditWire[]>[] =
  claimItemAuditsRaw;

/**
 * Stage `getBatchRequestResult` polls, one capture per batch (`parentId` is the batch id). `pages` are the
 * successive polls of that batch in order, from "just accepted" (empty `items`) to the final state. Stage
 * sends no top-level `status`, and the result items are not in request order.
 */
export const batchResultCaptures: CapturedPagesFor<BatchResultWire>[] = batchResultsRaw;

/** Stage `getBuyboxInformation` answer. `params.barcodes` is the comma-joined request. */
export const buyboxCaptures: CapturedPages<BuyboxWire>[] = [
  { params: { barcodes: "BC-0001,BC-0002" }, pages: [buyboxRaw] },
];

/**
 * Stage answers of the test-order endpoints (`/stage` entry): status codes and bodies of the happy paths
 * (`createTestOrder`, the two empty-bodied PUTs) and of the errors stage was seen to send.
 */
export const stageTestOrderCaptures: StageTestOrderCaptures = stageTestOrdersRaw;

/** Stage `getCommonLabel` answer, one capture per cargo tracking number (`parentId`). `label` is a ZPL string on stage (2026-12-07). */
export const commonLabelCaptures: CapturedPagesFor<CommonLabelWire>[] = commonLabelRaw;

/** One request seen by {@link createRecordingFetch}. Header names are lower-cased. */
export interface RecordedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  /** The JSON string, the `FormData` of a multipart call, or `undefined` for a bodiless request. */
  body: string | FormData | undefined;
}

/**
 * A fake `fetch` that records every request, for write tests. Pass it as the client's `fetch`. Without a
 * `respond` function every call answers 200 with `{}`.
 */
export function createRecordingFetch(
  respond: (request: RecordedRequest, index: number) => Response | Promise<Response> = () =>
    new Response("{}", { status: 200 }),
): { fetch: typeof globalThis.fetch; requests: RecordedRequest[] } {
  const requests: RecordedRequest[] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request: RecordedRequest = {
      method: init?.method ?? "GET",
      url: String(input instanceof Request ? input.url : input),
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: init?.body as string | FormData | undefined,
    };
    requests.push(request);
    return respond(request, requests.length - 1);
  };
  return { fetch: fetch as typeof globalThis.fetch, requests };
}
