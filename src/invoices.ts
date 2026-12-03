import type { TrendyolClient } from "./client.ts";
import { TrendyolRequestError } from "./errors.ts";
import { buildPath } from "./path.ts";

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
  /** Epoch ms. Micro export and overseas mediation only. */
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
  /** Epoch ms, not in the future. Micro export only. */
  invoiceDateTime?: number;
  /** Same pattern as {@link SendInvoiceLinkInput.invoiceNumber}. Micro export only. */
  invoiceNumber?: string;
}

type WriteOptions = { signal?: AbortSignal };

const FILE_TYPES = [
  { magic: [0x25, 0x50, 0x44, 0x46, 0x2d], type: "application/pdf", name: "invoice.pdf" },
  { magic: [0xff, 0xd8, 0xff], type: "image/jpeg", name: "invoice.jpg" },
  {
    magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    type: "image/png",
    name: "invoice.png",
  },
] as const;

function assertPackageId(value: unknown, name = "shipmentPackageId"): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    throw new TrendyolRequestError(`\`${name}\` must be a positive whole number`);
  }
}

function assertInvoiceFields(
  invoiceDateTime: unknown,
  invoiceNumber: unknown,
  now: number,
  rejectFuture: boolean,
): void {
  if (invoiceDateTime !== undefined) {
    if (!Number.isSafeInteger(invoiceDateTime) || (invoiceDateTime as number) < 0) {
      throw new TrendyolRequestError("`invoiceDateTime` must be epoch milliseconds");
    }
    if (rejectFuture && (invoiceDateTime as number) > now) {
      throw new TrendyolRequestError("`invoiceDateTime` must not be in the future");
    }
  }
  if (
    invoiceNumber !== undefined &&
    (typeof invoiceNumber !== "string" || !INVOICE_NUMBER_PATTERN.test(invoiceNumber))
  ) {
    throw new TrendyolRequestError(
      "`invoiceNumber` must match the documented 16-character pattern",
    );
  }
}

function assertHttpsLink(value: unknown): asserts value is string {
  let url: URL | undefined;
  if (typeof value === "string") {
    try {
      url = new URL(value);
    } catch {
      url = undefined;
    }
  }
  if (url?.protocol !== "https:" || url.hostname === "" || url.username || url.password) {
    throw new TrendyolRequestError("`invoiceLink` must be an https URL without credentials");
  }
}

/** Invoice uploads. Trendyol documents no rate limit for these endpoints, so the default pacing applies. */
export class InvoicesApi {
  readonly #client: TrendyolClient;

  constructor(client: TrendyolClient) {
    this.#client = client;
  }

  /**
   * Registers a link to an invoice that you host. 409 means an invoice already exists for the package or
   * the link is used by another package (the docs do not say which).
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async sendInvoiceLink(input: SendInvoiceLinkInput, options: WriteOptions = {}): Promise<void> {
    if (typeof input !== "object" || input === null) {
      throw new TrendyolRequestError("`input` must be an object");
    }
    const { shipmentPackageId, invoiceLink, invoiceDateTime, invoiceNumber } = input;
    assertPackageId(shipmentPackageId);
    assertHttpsLink(invoiceLink);
    assertInvoiceFields(invoiceDateTime, invoiceNumber, this.#client.now(), false);
    await this.#client.post(this.#path("seller-invoice-links"), {
      body: { invoiceLink, shipmentPackageId, invoiceDateTime, invoiceNumber },
      ...(options.signal && { signal: options.signal }),
    });
  }

  /**
   * Deletes the invoice link of a package. Trendyol answers 202; whether deletion is asynchronous is not
   * documented.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async deleteInvoiceLink(
    input: DeleteInvoiceLinkInput,
    options: WriteOptions = {},
  ): Promise<void> {
    if (typeof input !== "object" || input === null) {
      throw new TrendyolRequestError("`input` must be an object");
    }
    assertPackageId(input.shipmentPackageId);
    assertPackageId(input.customerId, "customerId");
    await this.#client.post(this.#path("seller-invoice-links/delete"), {
      body: {
        serviceSourceId: input.shipmentPackageId,
        channelId: INVOICE_CHANNEL_ID,
        customerId: input.customerId,
      },
      ...(options.signal && { signal: options.signal }),
    });
  }

  /**
   * Uploads an invoice file as multipart form data. The file must be a `Blob` or `Uint8Array` (no path is
   * ever read); its type comes from its magic bytes, not from a name or a declared MIME type.
   * @experimental Stage-checked on 2026-12-03 (ADR-0008).
   */
  async uploadInvoiceFile(
    input: UploadInvoiceFileInput,
    options: WriteOptions = {},
  ): Promise<void> {
    if (typeof input !== "object" || input === null) {
      throw new TrendyolRequestError("`input` must be an object");
    }
    const { shipmentPackageId, file, invoiceDateTime, invoiceNumber } = input;
    assertPackageId(shipmentPackageId);
    assertInvoiceFields(invoiceDateTime, invoiceNumber, this.#client.now(), true);
    if (!(file instanceof Blob) && !(file instanceof Uint8Array)) {
      throw new TrendyolRequestError("`file` must be a Blob or a Uint8Array");
    }
    const size = file instanceof Blob ? file.size : file.byteLength;
    if (size === 0) throw new TrendyolRequestError("`file` must not be empty");
    if (size > INVOICE_FILE_MAX_BYTES) {
      throw new TrendyolRequestError("`file` must be at most 10 MB");
    }
    const head =
      file instanceof Blob
        ? new Uint8Array(await file.slice(0, 8).arrayBuffer())
        : file.subarray(0, 8);
    const kind = FILE_TYPES.find(({ magic }) => magic.every((byte, i) => head[i] === byte));
    if (!kind) throw new TrendyolRequestError("`file` must be a PDF, JPEG or PNG");

    const form = new FormData();
    form.append("shipmentPackageId", String(shipmentPackageId));
    if (invoiceDateTime !== undefined) form.append("invoiceDateTime", String(invoiceDateTime));
    if (invoiceNumber !== undefined) form.append("invoiceNumber", invoiceNumber);
    form.append(
      "file",
      new Blob([file as Blob | Uint8Array<ArrayBuffer>], { type: kind.type }),
      kind.name,
    );
    await this.#client.post(this.#path("seller-invoice-file"), {
      form,
      ...(options.signal && { signal: options.signal }),
    });
  }

  #path(suffix: string): string {
    return buildPath(`sellers/{sellerId}/${suffix}`, { sellerId: this.#client.sellerId });
  }
}
