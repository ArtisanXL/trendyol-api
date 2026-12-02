// Test-only entry point (`@artisanxl/trendyol-api/testing`): sanitized captures of real Trendyol responses.
// The main entry never imports this file, so the captures stay out of production bundles.
//
// The captures are the raw wire JSON (numeric ids, nulls, undocumented fields), the same pages the client
// receives from `fetch`. They are typed with the *input* side of the package's own response schemas, so a
// capture that stops matching the schemas fails typecheck. Run them through `TrendyolClient` (inject a fake
// `fetch`) to get the parsed `Trendyol*` types. Shapes and values may change whenever the captures are refreshed.

import type * as z from "zod/mini";
import { cargoInvoiceItemPages as cargoInvoicesRaw } from "../test/fixtures/live/cargo-invoices.ts";
import { claimItemAuditCaptures as claimItemAuditsRaw } from "../test/fixtures/live/claim-item-audits.ts";
import { claimWindows as claimsRaw } from "../test/fixtures/live/claims.ts";
import { financeWindows as financeRaw } from "../test/fixtures/live/finance.ts";
import { financeByPaymentOrderPages as financeByPaymentOrderRaw } from "../test/fixtures/live/finance-by-payment-order.ts";
import { orderStreamWindows as orderStreamRaw } from "../test/fixtures/live/orders-stream.ts";
import { paymentOrderPages as paymentOrdersRaw } from "../test/fixtures/live/payment-orders.ts";
import type { TrendyolClaimItemAudit as ClaimItemAuditSchema } from "./claim-extras-schemas.ts";
import type {
  TrendyolCargoInvoicePage,
  TrendyolFinancialPage,
  TrendyolPaymentOrderPage,
} from "./finance-schemas.ts";
import type { TrendyolClaimPage, TrendyolOrderStreamPage } from "./order-schemas.ts";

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
