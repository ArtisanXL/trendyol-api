import { afterEach, describe, expect, it } from "vitest";
import { TrendyolApiError, TrendyolClient } from "../src/index.ts";
import {
  stageInvoiceLinkExists,
  stageInvoiceLinkUsed,
} from "../src/testing/captures/stage-errors.ts";
import { createFakeTrendyol, type FakeTrendyol, type Reply, stageError } from "../src/testing.ts";

// Stage answers of 2026-12-07 (issues #37, #38, #39), replayed through the real methods. The library does
// not enforce any of these server rules (ADR-0003): the calls in the table and the createClaim loop reach the
// wire, and the typed error carries the status and the parsed body. The strict-`params` test is the one
// case that is refused locally, before any request.

const INVOICE_LINK = "POST /sellers/{sellerId}/seller-invoice-links";

const fakes: FakeTrendyol[] = [];

function make() {
  const fake = createFakeTrendyol({ sellerId: 12345 });
  fakes.push(fake);
  const client = new TrendyolClient({ ...fake.clientOptions(), rateLimit: false });
  return { fake, client, requests: fake.requests };
}

/** A fake whose `routes` always answer `reply`. */
function answering(routes: string | readonly string[], reply: Reply) {
  const made = make();
  for (const route of typeof routes === "string" ? [routes] : routes) {
    made.fake.route(route, () => reply);
  }
  return made;
}

const SELLER_INVOICES = "https://apigw.trendyol.com/integration/sellers/12345";
const LINK = "https://example.com/invoice.pdf";

type Case = [
  name: string,
  call: (c: TrendyolClient) => Promise<unknown>,
  status: number,
  body: unknown,
  method: string,
  url: string,
  route: string,
];

const refusals: Case[] = [
  [
    "invoice link: package already has a link",
    (c) => c.invoices.sendInvoiceLink({ shipmentPackageId: 7, invoiceLink: LINK }),
    409,
    stageInvoiceLinkExists,
    "POST",
    `${SELLER_INVOICES}/seller-invoice-links`,
    INVOICE_LINK,
  ],
  [
    "invoice link: link already used",
    (c) => c.invoices.sendInvoiceLink({ shipmentPackageId: 7, invoiceLink: LINK }),
    400,
    stageInvoiceLinkUsed,
    "POST",
    `${SELLER_INVOICES}/seller-invoice-links`,
    INVOICE_LINK,
  ],
];

describe("stage answers of 2026-12-07 replayed through the methods", () => {
  afterEach(() => {
    for (const fake of fakes.splice(0)) fake.assertDone();
  });

  it.each(refusals)("%s", async (_name, call, status, body, method, url, route) => {
    const { client, requests } = answering(route, stageError(body, { status }));
    const error = await call(client).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolApiError);
    expect((error as TrendyolApiError).status).toBe(status);
    expect((error as TrendyolApiError).body).toEqual(body);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe(method);
    expect(requests[0]?.url.href).toBe(url);
  });
});
