import type { CallOptions } from "./call-options.ts";
import type { TrendyolClient } from "./client.ts";
import { contextOf } from "./client-context.ts";
import { callEndpoint, defineEndpoint, noBody } from "./endpoint.ts";
import {
  bytes,
  fail,
  integer,
  object,
  optional,
  parseInput,
  pattern,
  positiveId,
  refine,
  string,
} from "./input.ts";
import { ENDPOINT_PACING } from "./rate-limit.ts";

/** Documented size limit of an uploaded invoice file. */
export const INVOICE_FILE_MAX_BYTES = 10 * 1024 * 1024;
/** Documented pattern of `invoiceNumber` (micro export and overseas mediation only). */
export const INVOICE_NUMBER_PATTERN = /^[A-Za-z0-9]{3}(20[2-9][0-9])\d{9}$/;
/** The only documented `channelId` of `deleteInvoiceLink`. */
const INVOICE_CHANNEL_ID = 1;

export interface SendInvoiceLinkInput {
  shipmentPackageId: number;
  /** Must be an `https` URL. Trendyol requires the link to stay available for 10 years. */
  invoiceLink: string;
  /** Epoch milliseconds. Documented for micro export and overseas mediation only. */
  invoiceDateTime?: number;
  /** 16 characters, `^[A-Za-z0-9]{3}(20[2-9][0-9])\d{9}$`. Micro export and overseas mediation only. */
  invoiceNumber?: string;
}

export interface DeleteInvoiceLinkInput {
  shipmentPackageId: number;
  customerId: number;
}

export interface UploadInvoiceFileInput {
  shipmentPackageId: number;
  /** PDF, JPEG or PNG, at most 10 MB, checked by magic bytes. A local path is never read. */
  file: Blob | Uint8Array;
  /** Epoch milliseconds, not in the future. Documented for micro export only. */
  invoiceDateTime?: number;
  /** Same pattern as {@link SendInvoiceLinkInput.invoiceNumber}. Micro export only. */
  invoiceNumber?: string;
}

const FILE_TYPES = [
  { magic: [0x25, 0x50, 0x44, 0x46, 0x2d], type: "application/pdf", name: "invoice.pdf" },
  { magic: [0xff, 0xd8, 0xff], type: "image/jpeg", name: "invoice.jpg" },
  {
    magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    type: "image/png",
    name: "invoice.png",
  },
] as const;

/** The optional invoice date and number; a future date is refused only when `rejectFuture` is set. */
const invoiceFields = (now: number, rejectFuture: boolean) => ({
  invoiceDateTime: optional(
    refine(integer({ min: 0 }), (value) =>
      rejectFuture && value > now ? "must not be in the future" : undefined,
    ),
  ),
  invoiceNumber: optional(pattern(INVOICE_NUMBER_PATTERN, "the documented 16-character pattern")),
});

// Whitespace and control characters are stripped or encoded by `new URL`, so they are refused up front.
function hasUnsafeChar(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) as number;
    if (code <= 0x20 || code === 0x7f || /\s/.test(char)) return true;
  }
  return false;
}
const HTTPS_PREFIX = /^https:\/\/[^/\\?#@]/;

/** The check is syntactic only: `https://localhost` and `https://127.0.0.1` pass; fetching is Trendyol's concern. */
const httpsLink = refine(string(), (value) => {
  if (hasUnsafeChar(value) || !HTTPS_PREFIX.test(value)) return INVALID_LINK;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname !== "" && !url.username && !url.password
      ? undefined
      : INVALID_LINK;
  } catch {
    return INVALID_LINK;
  }
});
const INVALID_LINK = "must be an https:// URL without credentials";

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
    const { shipmentPackageId, invoiceLink, invoiceDateTime, invoiceNumber } = parseInput(
      object({
        shipmentPackageId: positiveId,
        invoiceLink: httpsLink,
        ...invoiceFields(contextOf(this.#client).clock.now(), false),
      }),
      input,
      "input",
    );
    await callEndpoint(
      this.#client,
      INVOICE_ENDPOINTS.sendInvoiceLink,
      { body: { invoiceLink, shipmentPackageId, invoiceDateTime, invoiceNumber } },
      options,
    );
  }

  /**
   * Deletes the invoice link of a package. The docs say 202 and do not say whether deletion is asynchronous;
   * stage answered 201 with an empty body.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async deleteInvoiceLink(input: DeleteInvoiceLinkInput, options: CallOptions = {}): Promise<void> {
    const { shipmentPackageId, customerId } = parseInput(
      object({ shipmentPackageId: positiveId, customerId: positiveId }),
      input,
      "input",
    );
    await callEndpoint(
      this.#client,
      INVOICE_ENDPOINTS.deleteInvoiceLink,
      {
        body: {
          serviceSourceId: shipmentPackageId,
          channelId: INVOICE_CHANNEL_ID,
          customerId,
        },
      },
      options,
    );
  }

  /**
   * Uploads an invoice file as multipart form data. The file must be a `Blob` or `Uint8Array` (no path is
   * ever read); its type comes from its magic bytes, not from a name or a declared MIME type. A timeout or network failure
   * sets `outcomeUnknown` (the upload may have been stored, and the client's `timeoutMs` bounds each attempt, so
   * a large file on a slow link may need a higher value): read the package's invoice state before uploading again.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async uploadInvoiceFile(input: UploadInvoiceFileInput, options: CallOptions = {}): Promise<void> {
    const { shipmentPackageId, file, invoiceDateTime, invoiceNumber } = parseInput(
      object({
        shipmentPackageId: positiveId,
        ...invoiceFields(contextOf(this.#client).clock.now(), true),
        file: refine(bytes, (value) => {
          const size = value instanceof Blob ? value.size : value.byteLength;
          if (size === 0) return "must not be empty";
          return size > INVOICE_FILE_MAX_BYTES
            ? `must be at most ${INVOICE_FILE_MAX_BYTES / (1024 * 1024)} MB`
            : undefined;
        }),
      }),
      input,
      "input",
    );
    const head =
      file instanceof Blob
        ? new Uint8Array(await file.slice(0, 8).arrayBuffer())
        : file.subarray(0, 8);
    const kind = FILE_TYPES.find(({ magic }) => magic.every((byte, i) => head[i] === byte));
    if (!kind) fail("input.file", "must be a PDF, JPEG or PNG");

    const form = new FormData();
    form.append("shipmentPackageId", String(shipmentPackageId));
    if (invoiceDateTime !== undefined) form.append("invoiceDateTime", String(invoiceDateTime));
    if (invoiceNumber !== undefined) form.append("invoiceNumber", invoiceNumber);
    form.append(
      "file",
      new Blob([file as Blob | Uint8Array<ArrayBuffer>], { type: kind.type }),
      kind.name,
    );
    await callEndpoint(this.#client, INVOICE_ENDPOINTS.uploadInvoiceFile, { form }, options);
  }
}
