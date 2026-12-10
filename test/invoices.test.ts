import { afterEach, describe, expect, it } from "vitest";
import { INVOICE_FILE_MAX_BYTES, TrendyolClient, TrendyolRequestError } from "../src/index.ts";
import { createFakeTrendyol, type FakeTrendyol, type Reply, status } from "../src/testing.ts";
import { JPEG_BYTES, PDF_BYTES, PNG_BYTES } from "./fixtures/orders.writes.ts";

const BASE = "https://apigw.trendyol.com/integration";
const NOW = 1_800_000_000_000;

const INVOICE_LINK = "POST /sellers/{sellerId}/seller-invoice-links";
const DELETE_INVOICE_LINK = "POST /sellers/{sellerId}/seller-invoice-links/delete";
const INVOICE_FILE = "POST /sellers/{sellerId}/seller-invoice-file";

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

function make(options: Partial<ConstructorParameters<typeof TrendyolClient>[0]> = {}) {
  const fake = createFakeTrendyol({ sellerId: 12345, clock: { start: NOW } });
  fakes.push(fake);
  const client = new TrendyolClient({ ...fake.clientOptions(), ...options });
  return { fake, client, requests: fake.requests };
}

/** A fake whose `routes` always answer `reply`. */
function answering(
  routes: string | readonly string[],
  reply: Reply,
  options?: Parameters<typeof make>[0],
) {
  const made = make(options);
  for (const route of typeof routes === "string" ? [routes] : routes) {
    made.fake.route(route, () => reply);
  }
  return made;
}

const rejectsLocally = async (call: (c: TrendyolClient) => Promise<unknown>) => {
  const { client, requests } = make();
  await expect(call(client)).rejects.toBeInstanceOf(TrendyolRequestError);
  expect(requests).toEqual([]);
};

describe("invoices.sendInvoiceLink", () => {
  it("posts the link and package id", async () => {
    const { client, requests } = answering(INVOICE_LINK, status(201));
    await expect(
      client.invoices.sendInvoiceLink({
        shipmentPackageId: 777,
        invoiceLink: "https://example.com/inv/1.pdf",
      }),
    ).resolves.toBeUndefined();
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.href).toBe(`${BASE}/sellers/12345/seller-invoice-links`);
    expect(requests[0]?.body).toEqual({
      invoiceLink: "https://example.com/inv/1.pdf",
      shipmentPackageId: 777,
    });
  });

  it("sends invoiceNumber and invoiceDateTime when given", async () => {
    const { client, requests } = answering(INVOICE_LINK, status(201));
    await client.invoices.sendInvoiceLink({
      shipmentPackageId: 777,
      invoiceLink: "https://example.com/inv/1.pdf",
      invoiceDateTime: NOW - 1000,
      invoiceNumber: "ABC2026000000001",
    });
    expect(requests[0]?.body).toMatchObject({
      invoiceDateTime: NOW - 1000,
      invoiceNumber: "ABC2026000000001",
    });
  });

  it("rejects non-https links, credentials, bad numbers and ids", async () => {
    const ok = { shipmentPackageId: 777, invoiceLink: "https://example.com/a.pdf" };
    const bad: unknown[] = [
      { ...ok, invoiceLink: "http://example.com/a.pdf" },
      { ...ok, invoiceLink: "ftp://example.com/a.pdf" },
      { ...ok, invoiceLink: "javascript:alert(1)" },
      { ...ok, invoiceLink: "file:///etc/passwd" },
      { ...ok, invoiceLink: "/etc/passwd" },
      { ...ok, invoiceLink: "https://user:pw@example.com/a.pdf" },
      { ...ok, invoiceLink: " https://x/a" },
      { ...ok, invoiceLink: "https://x/a b" },
      { ...ok, invoiceLink: "HTTPS://EXAMPLE.com/\n" },
      { ...ok, invoiceLink: "HTTPS://EXAMPLE.com/a" },
      { ...ok, invoiceLink: "https://example.com/a\tb" },
      { ...ok, invoiceLink: "https:example.com" },
      { ...ok, invoiceLink: "https:///x" },
      { ...ok, invoiceLink: "https:\\\\example.com" },
      { ...ok, invoiceLink: "" },
      { ...ok, shipmentPackageId: 0 },
      { ...ok, shipmentPackageId: "777" },
      { ...ok, invoiceNumber: "ABC20260000001" },
      { ...ok, invoiceNumber: "ABC2019000000001" },
      { ...ok, invoiceDateTime: 1.5 },
      null,
    ];
    for (const input of bad) {
      await rejectsLocally((c) => c.invoices.sendInvoiceLink(input as never));
    }
  });
});

describe("invoices.deleteInvoiceLink", () => {
  it("posts serviceSourceId, channelId 1 and customerId", async () => {
    const { client, requests } = answering(DELETE_INVOICE_LINK, status(202));
    await client.invoices.deleteInvoiceLink({ shipmentPackageId: 777, customerId: 99 });
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.href).toBe(`${BASE}/sellers/12345/seller-invoice-links/delete`);
    expect(requests[0]?.body).toEqual({
      serviceSourceId: 777,
      channelId: 1,
      customerId: 99,
    });
    await rejectsLocally((c) =>
      c.invoices.deleteInvoiceLink({ shipmentPackageId: 777, customerId: 0 }),
    );
    await rejectsLocally((c) =>
      c.invoices.deleteInvoiceLink({ shipmentPackageId: 0, customerId: 1 }),
    );
  });
});

describe("invoices.uploadInvoiceFile", () => {
  const upload = (file: Blob | Uint8Array, extra: Record<string, unknown> = {}) => ({
    shipmentPackageId: 777,
    file,
    ...extra,
  });

  it("sends multipart with the package id and a file named by its detected type", async () => {
    const { client, requests } = answering(INVOICE_FILE, status(201));
    await client.invoices.uploadInvoiceFile(upload(PDF_BYTES));
    const request = requests[0];
    expect(request?.method).toBe("POST");
    expect(request?.url.href).toBe(`${BASE}/sellers/12345/seller-invoice-file`);
    expect(request?.headers["content-type"]).toBeUndefined();
    const form = request?.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get("shipmentPackageId")).toBe("777");
    const file = form.get("file") as File;
    expect(file.name).toBe("invoice.pdf");
    expect(file.type).toBe("application/pdf");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF_BYTES);
  });

  it("detects PNG and JPEG, accepts Blob input, and adds optional fields", async () => {
    const { client, requests } = answering(INVOICE_FILE, status(200));
    await client.invoices.uploadInvoiceFile(
      upload(new Blob([PNG_BYTES]), { invoiceNumber: "ABC2026000000001", invoiceDateTime: NOW }),
    );
    await client.invoices.uploadInvoiceFile(upload(JPEG_BYTES));
    const png = requests[0]?.body as FormData;
    expect((png.get("file") as File).name).toBe("invoice.png");
    expect(png.get("invoiceNumber")).toBe("ABC2026000000001");
    expect(png.get("invoiceDateTime")).toBe(String(NOW));
    const jpeg = requests[1]?.body as FormData;
    expect((jpeg.get("file") as File).type).toBe("image/jpeg");
  });

  it("ignores a declared MIME type and file name: only magic bytes count", async () => {
    const { client } = answering(INVOICE_FILE, status(201));
    const notPdf = new File([new TextEncoder().encode("MZ not a pdf")], "invoice.pdf", {
      type: "application/pdf",
    });
    await expect(client.invoices.uploadInvoiceFile(upload(notPdf))).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
  });

  it("rejects local paths, empty, oversized, unknown and future-dated input", async () => {
    const big = new Uint8Array(INVOICE_FILE_MAX_BYTES + 1);
    big.set(PDF_BYTES);
    const atLimit = new Uint8Array(INVOICE_FILE_MAX_BYTES);
    atLimit.set(PDF_BYTES);
    const bad: unknown[] = [
      upload("/tmp/invoice.pdf" as never),
      upload(new Uint8Array(0)),
      upload(big),
      upload(new Uint8Array([1, 2, 3, 4, 5, 6])),
      upload(new TextEncoder().encode("%PDF")),
      upload(PDF_BYTES, { invoiceDateTime: NOW + 60_000 }),
      upload(PDF_BYTES, { invoiceNumber: "nope" }),
      { shipmentPackageId: 0, file: PDF_BYTES },
      { shipmentPackageId: 777 },
      null,
    ];
    for (const input of bad) {
      await rejectsLocally((c) => c.invoices.uploadInvoiceFile(input as never));
    }
    const { client, requests } = answering(INVOICE_FILE, status(201));
    await client.invoices.uploadInvoiceFile(upload(atLimit));
    expect(requests).toHaveLength(1);
  });

  it("uploads only the bytes of a Uint8Array view, not its whole backing buffer", async () => {
    const pool = new Uint8Array(64).fill(0xaa);
    pool.set(PDF_BYTES, 20);
    const view = pool.subarray(20, 20 + PDF_BYTES.byteLength);
    const { client, requests } = answering(INVOICE_FILE, status(201));
    await client.invoices.uploadInvoiceFile({ shipmentPackageId: 777, file: view });
    const file = (requests[0]?.body as FormData | undefined)?.get("file") as File;
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF_BYTES);
    expect(file.size).toBe(PDF_BYTES.byteLength);
    const buffered = Buffer.from("%PDF-1.7 pooled");
    await client.invoices.uploadInvoiceFile({ shipmentPackageId: 777, file: buffered });
    const second = (requests[1]?.body as FormData | undefined)?.get("file") as File;
    expect(Buffer.from(await second.arrayBuffer()).toString()).toBe("%PDF-1.7 pooled");
  });
});
