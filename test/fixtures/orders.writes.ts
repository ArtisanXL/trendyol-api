// Hand-built fixtures for the order, invoice and common label writes: field names follow Trendyol's
// reference pages (docs/endpoints.md); every value is fabricated.

/** Documented `getCommonLabel` answer: ZPL strings, several for a multi-parcel shipment. */
export const commonLabelResponse = {
  data: [
    { label: "^XA^FO50,50^FDPARCEL-1^FS^XZ", format: "ZPL" },
    { label: "^XA^FO50,50^FDPARCEL-2^FS^XZ", format: "ZPL" },
  ],
};

/** The documented common label error shape. */
export const commonLabelError = {
  error: { status: 404, errors: [{ code: 1001, type: "NOT_FOUND", title: "Label not found" }] },
};

/** Documented order endpoint error shape. */
export const orderError = { error: "BadRequest", message: "Invalid status transition" };

export const PDF_BYTES = new TextEncoder().encode("%PDF-1.7\n%fake\n");
export const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
export const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
