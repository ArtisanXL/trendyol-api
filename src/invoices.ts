import type { CallOptions } from "./call-options.ts";
import type { TrendyolClient } from "./client.ts";
import { contextOf } from "./client-context.ts";
import { callEndpoint, defineEndpoint, noBody } from "./endpoint.ts";
import {
  type DeleteInvoiceLinkInput,
  deleteInvoiceLinkBody,
  type SendInvoiceLinkInput,
  sendInvoiceLinkBody,
  type UploadInvoiceFileInput,
  uploadInvoiceForm,
} from "./invoice-schemas.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";

/** @internal See `MODULE_ENDPOINTS` in endpoint-registry.ts. */
export const INVOICE_ENDPOINTS = {
  // Trendyol documents no rate limit for the invoice endpoints: the per-endpoint window is intentional.
  sendInvoiceLink: defineEndpoint({
    method: "POST",
    path: "sellers/{sellerId}/seller-invoice-links",
    kind: "write",
    pacing: ENDPOINT_PACING,
    response: noBody,
  }),
  deleteInvoiceLink: defineEndpoint({
    method: "POST",
    path: "sellers/{sellerId}/seller-invoice-links/delete",
    kind: "write",
    pacing: ENDPOINT_PACING,
    response: noBody,
  }),
  uploadInvoiceFile: defineEndpoint({
    method: "POST",
    path: "sellers/{sellerId}/seller-invoice-file",
    kind: "write",
    pacing: ENDPOINT_PACING,
    response: noBody,
  }),
} as const;

/** Invoice uploads. Trendyol documents no rate limit for these endpoints, so the default pacing applies. */
export class InvoicesApi {
  readonly #client: TrendyolClient;

  /** Built by `TrendyolClient`; use `client.invoices`. @internal */
  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  /**
   * Registers a link to an invoice that you host. The docs say 409 means an invoice already exists for the
   * package or the link is used by another package (without telling which). Stage (2026-12-07) splits the
   * two: 409 means the package already has a link (a different link, or the same package with
   * `invoiceNumber` and `invoiceDateTime`); the error message echoes the submitted link, so keep it out of
   * logs. The same link again, or on another package, is a 400 (the message names the first package). A first
   * send answers 201 with an empty body. On 2026-12-03 stage answered 201 to repeats instead; stage behaviour
   * moved between the two dates. The micro-export flow (`invoiceNumber` required) was not reachable.
   * Stage-checked on 2026-12-07 (ADR-0008).
   */
  async sendInvoiceLink(input: SendInvoiceLinkInput, options: CallOptions = {}): Promise<void> {
    const body = sendInvoiceLinkBody(input, contextOf(this.#client).clock.now());
    await callEndpoint(this.#client, INVOICE_ENDPOINTS.sendInvoiceLink, { body }, options);
  }

  /**
   * Deletes the invoice link of a package. The docs say 202 and do not say whether deletion is asynchronous;
   * stage answered 201 with an empty body.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async deleteInvoiceLink(input: DeleteInvoiceLinkInput, options: CallOptions = {}): Promise<void> {
    const body = deleteInvoiceLinkBody(input);
    await callEndpoint(this.#client, INVOICE_ENDPOINTS.deleteInvoiceLink, { body }, options);
  }

  /**
   * Uploads an invoice file as multipart form data. The file must be a `Blob` or `Uint8Array` (no path is
   * ever read); its type comes from its magic bytes, not from a name or a declared MIME type. A timeout or network failure
   * sets `outcomeUnknown` (the upload may have been stored, and the client's `timeoutMs` bounds each attempt, so
   * a large file on a slow link may need a higher value): read the package's invoice state before uploading again.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async uploadInvoiceFile(input: UploadInvoiceFileInput, options: CallOptions = {}): Promise<void> {
    const form = await uploadInvoiceForm(input, contextOf(this.#client).clock.now());
    await callEndpoint(this.#client, INVOICE_ENDPOINTS.uploadInvoiceFile, { form }, options);
  }
}
