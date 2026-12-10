// Test-only entry point (`@artisanxl/trendyol-api/testing`): sanitized captures of real Trendyol responses.
// The main entry never imports this file, so the captures stay out of production bundles.
//
// The captures are the raw wire JSON (numeric ids, nulls, undocumented fields), the same pages the client
// receives from `fetch`. They are typed with the *input* side of the package's own response schemas, so a
// capture that stops matching the schemas fails typecheck. Run them through `TrendyolClient` (inject a fake
// `fetch`) to get the parsed `Trendyol*` types. Shapes and values may change whenever the captures are refreshed.

import type { TrendyolBuyboxResponse } from "./product-write-schemas.ts";
import {
  batchResultCaptures as batchResults,
  buyboxCapture as buybox,
} from "./testing/captures/batch-results.ts";
import { cargoInvoiceItemPages } from "./testing/captures/cargo-invoices.ts";
import { claimItemAuditCaptures as claimItemAudits } from "./testing/captures/claim-item-audits.ts";
import { claimWindows } from "./testing/captures/claims.ts";
import { commonLabelCaptures as commonLabels } from "./testing/captures/common-label.ts";
import { financeWindows } from "./testing/captures/finance.ts";
import { financeByPaymentOrderPages } from "./testing/captures/finance-by-payment-order.ts";
import { orderStreamWindows } from "./testing/captures/orders-stream.ts";
import { paymentOrderPages } from "./testing/captures/payment-orders.ts";
import { stageTestOrderCaptures as stageTestOrders } from "./testing/captures/stage-test-orders.ts";
import type { CapturedPages, Wire } from "./testing/captures/types.ts";

export type { StageTestOrderCaptures } from "./testing/captures/stage-test-orders.ts";
export type { CapturedPages, CapturedPagesFor, StageCapture } from "./testing/captures/types.ts";
export {
  createFakeTrendyol,
  type FakeClientOptions,
  type FakeHandler,
  type FakeRequest,
  type FakeRequestOutcome,
  type FakeStep,
  type FakeTrendyol,
  type FakeTrendyolOptions,
} from "./testing/fake-trendyol.ts";
export {
  type BodyReply,
  type DelayReply,
  delay,
  type HangBodyReply,
  type HangReply,
  hang,
  hangBody,
  jsonResponse,
  type NetworkErrorReply,
  networkError,
  type Reply,
  type ReplyInit,
  rateLimited,
  stageError,
  status,
} from "./testing/replies.ts";
export {
  createVirtualClock,
  type VirtualClock,
  type VirtualClockOptions,
} from "./testing/virtual-clock.ts";

/** `settlements` (Sale, Return) and `otherfinancials` (Stoppage, DeductionInvoices, ...) windows, keyed by transaction type. */
export const financeCaptures = financeWindows;

/** Every financial row of one payment order, per `variant`. `parentId` is the payment order id. */
export const financeByPaymentOrderCaptures = financeByPaymentOrderPages;

/** Order stream windows (shipment packages). */
export const orderStreamCaptures = orderStreamWindows;

/** Claim windows. Empty windows keep their `content: null`. */
export const claimCaptures = claimWindows;

/** Cargo invoice items, one capture per invoice serial number (`parentId`). */
export const cargoInvoiceCaptures = cargoInvoiceItemPages;

/** The paid payment orders listing. */
export const paymentOrderCaptures = paymentOrderPages;

/** Claim item audit trails, one capture per claim item (`parentId`); pages are bare arrays. */
export const claimItemAuditCaptures = claimItemAudits;

/**
 * Stage `getBatchRequestResult` polls, one capture per batch (`parentId` is the batch id). `pages` are the
 * successive polls of that batch in order, from "just accepted" (empty `items`) to the final state. Stage
 * sends no top-level `status`, and the result items are not in request order.
 */
export const batchResultCaptures = batchResults;

/** Stage `getBuyboxInformation` answer. `params.barcodes` is the comma-joined request. */
export const buyboxCaptures: CapturedPages<Wire<typeof TrendyolBuyboxResponse>>[] = [
  { params: { barcodes: "BC-0001,BC-0002" }, pages: [buybox] },
];

/**
 * Stage answers of the test-order endpoints (`/stage` entry): status codes and bodies of the happy paths
 * (`createTestOrder`, the two empty-bodied PUTs) and of the errors stage was seen to send.
 */
export const stageTestOrderCaptures = stageTestOrders;

/** Stage `getCommonLabel` answer, one capture per cargo tracking number (`parentId`). `label` is a ZPL string on stage (2026-12-07). */
export const commonLabelCaptures = commonLabels;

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
