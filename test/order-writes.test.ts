import { afterEach, describe, expect, it } from "vitest";
import {
  INVOICE_FILE_MAX_BYTES,
  TrendyolApiError,
  TrendyolClient,
  TrendyolNetworkError,
  TrendyolRateLimitError,
  TrendyolRequestError,
  TrendyolTimeoutError,
} from "../src/index.ts";
import {
  orderWriteOutcomes,
  type WriteOutcome,
} from "../src/testing/captures/order-write-outcomes.ts";
import {
  commonLabelCaptures,
  createFakeTrendyol,
  type FakeTrendyol,
  hang,
  jsonResponse,
  networkError,
  type Reply,
  rateLimited,
  status,
} from "../src/testing.ts";
import {
  commonLabelError,
  commonLabelResponse,
  JPEG_BYTES,
  orderError,
  PDF_BYTES,
  PNG_BYTES,
} from "./fixtures/order-writes.ts";

const BASE = "https://apigw.trendyol.com/integration";
const PKG = `${BASE}/order/sellers/12345/shipment-packages/777`;
const NOW = 1_800_000_000_000;

const PACKAGE = "/order/sellers/{sellerId}/shipment-packages/{packageId}";
const PACKAGE_STATUS = `PUT ${PACKAGE}`;
const UNSUPPLIED = `PUT ${PACKAGE}/items/unsupplied`;
const BOX_INFO = `PUT ${PACKAGE}/box-info`;
const CARGO_PROVIDER = `PUT ${PACKAGE}/cargo-providers`;
const WAREHOUSE = `PUT ${PACKAGE}/warehouse`;
const LABOR_COSTS = `PUT ${PACKAGE}/labor-costs`;
const CREATE_LABEL = "POST /sellers/{sellerId}/common-label/{cargoTrackingNumber}";
const GET_LABEL = "GET /sellers/{sellerId}/common-label/{cargoTrackingNumber}";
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

/** Virtual send times, relative to the first request. */
const sendTimes = (fake: FakeTrendyol) =>
  fake.requests.map((request) => request.at - (fake.requests[0]?.at ?? 0));

/** The captured stage answer as a reply: its status, and its body when it had one. */
const replay = (outcome: WriteOutcome) => status(outcome.status, outcome.body);

const rejectsLocally = async (call: (c: TrendyolClient) => Promise<unknown>) => {
  const { client, requests } = make();
  await expect(call(client)).rejects.toBeInstanceOf(TrendyolRequestError);
  expect(requests).toEqual([]);
};

const LINES = [{ lineId: 11, quantity: 2 }];

describe("orders.updatePackageStatus", () => {
  it("puts status, lines and empty params for Picking", async () => {
    const { client, requests } = answering(PACKAGE_STATUS, status(200));
    await expect(
      client.orders.updatePackageStatus(777, { status: "Picking", lines: LINES }),
    ).resolves.toBeUndefined();
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.url.href).toBe(PKG);
    expect(requests[0]?.body).toEqual({
      status: "Picking",
      lines: LINES,
      params: {},
    });
  });

  it("sends the invoice number in params for Invoiced", async () => {
    const { client, requests } = answering(PACKAGE_STATUS, status(200));
    await client.orders.updatePackageStatus("777", {
      status: "Invoiced",
      lines: LINES,
      invoiceNumber: "INV-1",
    });
    expect((requests[0]?.body as { params: unknown } | undefined)?.params).toEqual({
      invoiceNumber: "INV-1",
    });
  });

  it("rejects invalid input before sending anything", async () => {
    const bad: [unknown, unknown][] = [
      [777, { status: "Shipped", lines: LINES }],
      [777, { status: "Picking" }],
      [777, { status: "Picking", lines: [] }],
      [777, { status: "Picking", lines: [{ lineId: 0, quantity: 1 }] }],
      [777, { status: "Picking", lines: [{ lineId: 1, quantity: 1.5 }] }],
      [777, { status: "Picking", lines: LINES, invoiceNumber: "X" }],
      [777, { status: "Invoiced", lines: LINES, invoiceNumber: " " }],
      ["../777", { status: "Picking", lines: LINES }],
      ["7/8", { status: "Picking", lines: LINES }],
      [null, { status: "Picking", lines: LINES }],
      [777, null],
    ];
    for (const [id, input] of bad) {
      await rejectsLocally((c) => c.orders.updatePackageStatus(id as number, input as never));
    }
  });

  it("surfaces a documented 400 as TrendyolApiError with the body", async () => {
    const { client } = answering(PACKAGE_STATUS, status(400, orderError));
    await expect(
      client.orders.updatePackageStatus(777, { status: "Picking", lines: LINES }),
    ).rejects.toMatchObject({ status: 400, body: orderError });
  });
});

describe("orders.cancelOrderPackageItem", () => {
  it("puts lines and reasonId to /items/unsupplied", async () => {
    const { client, requests } = answering(UNSUPPLIED, status(200));
    await client.orders.cancelOrderPackageItem(777, { lines: LINES, reasonId: 500 });
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.url.href).toBe(`${PKG}/items/unsupplied`);
    expect(requests[0]?.body).toEqual({ lines: LINES, reasonId: 500 });
  });

  it("accepts the documented reasons and any other positive whole number", async () => {
    for (const reasonId of [500, 501, 502, 504, 505, 506, 507] as const) {
      const { client } = answering(UNSUPPLIED, status(200));
      await expect(
        client.orders.cancelOrderPackageItem(777, { lines: LINES, reasonId }),
      ).resolves.toBeUndefined();
    }
    for (const reasonId of [0, -1, 1.5, "500", undefined, Number.NaN]) {
      await rejectsLocally((c) =>
        c.orders.cancelOrderPackageItem(777, { lines: LINES, reasonId } as never),
      );
    }
    await rejectsLocally((c) => c.orders.cancelOrderPackageItem(777, { lines: [], reasonId: 500 }));
  });
});

describe("orders.updateBoxInfo", () => {
  it("puts deci and boxQuantity", async () => {
    const { client, requests } = answering(BOX_INFO, status(200));
    await client.orders.updateBoxInfo(777, { deci: 2.5, boxQuantity: 3 });
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.url.href).toBe(`${PKG}/box-info`);
    expect(JSON.stringify(requests[0]?.body)).toBe('{"deci":2.5,"boxQuantity":3}');
  });

  it("omits fields that are not set and validates the rest", async () => {
    const { client, requests } = answering(BOX_INFO, status(200));
    await client.orders.updateBoxInfo(777, { deci: 30 });
    expect(JSON.stringify(requests[0]?.body)).toBe('{"deci":30}');
    await client.orders.updateBoxInfo(777, { boxQuantity: 2 });
    expect(JSON.stringify(requests[1]?.body)).toBe('{"boxQuantity":2}');
    await rejectsLocally((c) => c.orders.updateBoxInfo(777, {}));
    await rejectsLocally((c) => c.orders.updateBoxInfo(777, { deci: undefined } as never));
    await rejectsLocally((c) => c.orders.updateBoxInfo(777, { deci: 0 }));
    await rejectsLocally((c) => c.orders.updateBoxInfo(777, { deci: -1 }));
    await rejectsLocally((c) => c.orders.updateBoxInfo(777, { deci: Number.NaN }));
    await rejectsLocally((c) => c.orders.updateBoxInfo(777, { boxQuantity: 0 }));
    await rejectsLocally((c) => c.orders.updateBoxInfo(777, { boxQuantity: 1.5 }));
  });
});

describe("orders.changeCargoProvider", () => {
  it("puts the provider code to /cargo-providers", async () => {
    const { client, requests } = answering(CARGO_PROVIDER, status(200));
    await client.orders.changeCargoProvider(777, "ARASMP");
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.url.href).toBe(`${PKG}/cargo-providers`);
    expect(JSON.stringify(requests[0]?.body)).toBe('{"cargoProvider":"ARASMP"}');
  });

  it("sends any upper-case provider code, including ones stage accepts beyond the docs", async () => {
    const { client, requests } = answering(CARGO_PROVIDER, status(200));
    for (const code of [
      "UPSMP",
      "MARSMP",
      "OCTOMP",
      "STARLINKSHB",
      "FLOWPL",
      "BIRGUNDEMP",
      "FEDEX",
    ]) {
      await client.orders.changeCargoProvider(777, code);
    }
    expect(requests.map((r) => JSON.stringify(r.body))).toContain('{"cargoProvider":"UPSMP"}');
    expect(requests).toHaveLength(7);
  });

  it("rejects malformed provider codes", async () => {
    for (const code of [
      "",
      "a",
      "aras",
      "ARAS MP",
      "ARAS/MP",
      "A".repeat(33),
      "../X",
      5,
      undefined,
    ]) {
      await rejectsLocally((c) => c.orders.changeCargoProvider(777, code as never));
    }
  });
});

describe("orders.updateWarehouse", () => {
  it("puts the warehouse id", async () => {
    const { client, requests } = answering(WAREHOUSE, status(200));
    await client.orders.updateWarehouse(777, 42);
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.url.href).toBe(`${PKG}/warehouse`);
    expect(JSON.stringify(requests[0]?.body)).toBe('{"warehouseId":42}');
    await rejectsLocally((c) => c.orders.updateWarehouse(777, 0));
    await rejectsLocally((c) => c.orders.updateWarehouse(777, 1.5));
    await rejectsLocally((c) => c.orders.updateWarehouse(777, "5" as never));
  });
});

describe("orders.updateLaborCosts", () => {
  it("puts a top-level array", async () => {
    const { client, requests } = answering(LABOR_COSTS, status(200));
    await client.orders.updateLaborCosts(777, [{ orderLineId: 5, laborCostPerItem: 1.25 }]);
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.url.href).toBe(`${PKG}/labor-costs`);
    expect(JSON.stringify(requests[0]?.body)).toBe('[{"orderLineId":5,"laborCostPerItem":1.25}]');
  });

  it("rejects bad costs", async () => {
    await rejectsLocally((c) => c.orders.updateLaborCosts(777, []));
    await rejectsLocally((c) => c.orders.updateLaborCosts(777, "x" as never));
    await rejectsLocally((c) =>
      c.orders.updateLaborCosts(777, [{ orderLineId: 5, laborCostPerItem: -1 }]),
    );
    await rejectsLocally((c) =>
      c.orders.updateLaborCosts(777, [{ orderLineId: 0, laborCostPerItem: 1 }]),
    );
    await rejectsLocally((c) => c.orders.updateLaborCosts(777, [{ orderLineId: 5 } as never]));
  });
});

describe("common label", () => {
  it("createCommonLabel posts ZPL by default, with optional fields", async () => {
    const { client, requests } = answering(CREATE_LABEL, status(200));
    await client.orders.createCommonLabel("7260000000000001");
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url.href).toBe(`${BASE}/sellers/12345/common-label/7260000000000001`);
    expect(JSON.stringify(requests[0]?.body)).toBe('{"format":"ZPL"}');
    await client.orders.createCommonLabel(7260000000000001, {
      boxQuantity: 2,
      volumetricHeight: 10.5,
    });
    expect(JSON.stringify(requests[1]?.body)).toBe(
      '{"format":"ZPL","boxQuantity":2,"volumetricHeight":10.5}',
    );
  });

  it("rejects bad label input", async () => {
    await rejectsLocally((c) => c.orders.createCommonLabel("abc"));
    await rejectsLocally((c) => c.orders.createCommonLabel("../1"));
    await rejectsLocally((c) => c.orders.createCommonLabel(1, { format: "PDF" as never }));
    await rejectsLocally((c) => c.orders.createCommonLabel(1, { boxQuantity: 0 }));
    await rejectsLocally((c) => c.orders.createCommonLabel(1, { volumetricHeight: -1 }));
    await rejectsLocally((c) => c.orders.getCommonLabel("1/2"));
  });

  it("getCommonLabel returns every label", async () => {
    const { client, requests } = answering(GET_LABEL, jsonResponse(commonLabelResponse));
    const labels = await client.orders.getCommonLabel(7260000000000001);
    expect(requests[0]?.method).toBe("GET");
    expect(requests[0]?.url.href).toBe(`${BASE}/sellers/12345/common-label/7260000000000001`);
    expect(labels).toHaveLength(2);
    expect(labels[0]).toMatchObject({ format: "ZPL" });
  });

  it("getCommonLabel parses the captured stage answer (ZPL string, extra labelType)", async () => {
    // The fake serves the common label captures by tracking number.
    for (const { parentId } of commonLabelCaptures) {
      const { client } = make();
      const labels = await client.orders.getCommonLabel(parentId);
      expect(labels[0]).toEqual({
        label: "^XA^POI^FS^FO50,50^FDBARCODE^FS^XZ",
        format: "ZPL",
        labelType: "CARGO",
      });
    }
  });

  it("not ready: empty, null or missing data resolves with an empty list", async () => {
    for (const body of [{ data: [] }, { data: null }, {}]) {
      const { client } = answering(GET_LABEL, jsonResponse(body));
      await expect(client.orders.getCommonLabel(1)).resolves.toEqual([]);
    }
  });

  it("not ready: a 404 or 400 error status throws TrendyolApiError", async () => {
    for (const code of [400, 404]) {
      const { client } = answering(GET_LABEL, status(code, commonLabelError));
      await expect(client.orders.getCommonLabel(1)).rejects.toMatchObject({
        name: "TrendyolApiError",
        status: code,
        body: commonLabelError,
      });
    }
  });
});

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
});

describe("write behaviour", () => {
  it("never retries a 5xx or a network error, and marks the outcome unknown", async () => {
    const { client, requests } = answering(WAREHOUSE, status(503, {}));
    await expect(client.orders.updateWarehouse(777, 1)).rejects.toBeInstanceOf(TrendyolApiError);
    expect(requests).toHaveLength(1);

    const failing = answering([INVOICE_LINK, CREATE_LABEL], networkError());
    await expect(
      failing.client.invoices.sendInvoiceLink({
        shipmentPackageId: 777,
        invoiceLink: "https://example.com/a.pdf",
      }),
    ).rejects.toMatchObject({ outcomeUnknown: true });
    expect(failing.requests).toHaveLength(1);
    await expect(failing.client.orders.createCommonLabel(1)).rejects.toBeInstanceOf(
      TrendyolNetworkError,
    );
  });

  it("retries a 429, then throws TrendyolRateLimitError when retries are exhausted", async () => {
    const { fake, client, requests } = make();
    fake.script(WAREHOUSE, rateLimited({ retryAfter: 2 }), status(200));
    await client.orders.updateWarehouse(777, 1);
    expect(requests).toHaveLength(2);
    expect(sendTimes(fake)).toEqual([0, 2000]);

    const exhausted = answering(WAREHOUSE, rateLimited(), { maxRetries: 0 });
    await expect(exhausted.client.orders.updateWarehouse(777, 1)).rejects.toBeInstanceOf(
      TrendyolRateLimitError,
    );
  });

  it("paces package-status writes by their service group", async () => {
    const { fake, client } = answering([WAREHOUSE, PACKAGE_STATUS], status(200), {
      pacing: { groups: { "order-package-status": { limit: 1, windowMs: 5000 } } },
    });
    await client.orders.updateWarehouse(777, 1);
    await client.orders.updatePackageStatus(777, { status: "Picking", lines: LINES });
    expect(sendTimes(fake)).toEqual([0, 5000]);
  });

  it("parses every captured stage outcome: 2xx resolves, other statuses throw TrendyolApiError", async () => {
    for (const outcome of orderWriteOutcomes) {
      const { client } = answering(WAREHOUSE, replay(outcome));
      const call = client.orders.updateWarehouse(777, 1);
      if (outcome.status < 300) {
        await expect(call, outcome.call).resolves.toBeUndefined();
      } else {
        await expect(call, outcome.call).rejects.toMatchObject({
          name: "TrendyolApiError",
          status: outcome.status,
          body: outcome.body,
        });
      }
    }
  });
});

describe("review follow-ups", () => {
  const link = { shipmentPackageId: 777, invoiceLink: "https://example.com/a.pdf" };
  const calls: [
    string,
    string,
    (c: TrendyolClient, o?: { signal?: AbortSignal }) => Promise<unknown>,
  ][] = [
    [
      "updatePackageStatus",
      PACKAGE_STATUS,
      (c, o) => c.orders.updatePackageStatus(777, { status: "Picking", lines: LINES }, o),
    ],
    [
      "cancelOrderPackageItem",
      UNSUPPLIED,
      (c, o) => c.orders.cancelOrderPackageItem(777, { lines: LINES, reasonId: 500 }, o),
    ],
    ["updateBoxInfo", BOX_INFO, (c, o) => c.orders.updateBoxInfo(777, { deci: 30 }, o)],
    [
      "changeCargoProvider",
      CARGO_PROVIDER,
      (c, o) => c.orders.changeCargoProvider(777, "ARASMP", o),
    ],
    ["updateWarehouse", WAREHOUSE, (c, o) => c.orders.updateWarehouse(777, 1, o)],
    [
      "updateLaborCosts",
      LABOR_COSTS,
      (c, o) => c.orders.updateLaborCosts(777, [{ orderLineId: 1, laborCostPerItem: 1 }], o),
    ],
    ["createCommonLabel", CREATE_LABEL, (c, o) => c.orders.createCommonLabel(1, {}, o)],
    ["getCommonLabel", GET_LABEL, (c, o) => c.orders.getCommonLabel(1, o)],
    ["sendInvoiceLink", INVOICE_LINK, (c, o) => c.invoices.sendInvoiceLink(link, o)],
    [
      "deleteInvoiceLink",
      DELETE_INVOICE_LINK,
      (c, o) => c.invoices.deleteInvoiceLink({ shipmentPackageId: 777, customerId: 9 }, o),
    ],
    [
      "uploadInvoiceFile",
      INVOICE_FILE,
      (c, o) => c.invoices.uploadInvoiceFile({ shipmentPackageId: 777, file: PDF_BYTES }, o),
    ],
  ];

  it.each(calls)("%s: a 429 is retried once, then succeeds", async (_name, route, call) => {
    const { fake, client, requests } = make();
    fake.script(route, rateLimited({ retryAfter: 1 }), jsonResponse(commonLabelResponse));
    await call(client);
    expect(requests).toHaveLength(2);
    expect(sendTimes(fake)).toEqual([0, 1000]);
  });

  it.each(calls)("%s: an aborted signal stops the call", async (_name, _route, call) => {
    const { client, requests } = make();
    const controller = new AbortController();
    controller.abort(new Error("stop"));
    await expect(call(client, { signal: controller.signal })).rejects.toThrow("stop");
    expect(requests).toEqual([]);
  });

  it("resends the same multipart file after a 429", async () => {
    const { fake, client, requests } = make();
    fake.script(INVOICE_FILE, rateLimited(), status(201));
    await client.invoices.uploadInvoiceFile({ shipmentPackageId: 777, file: PNG_BYTES });
    expect(requests).toHaveLength(2);
    const bytes = await Promise.all(
      requests.map(
        async (r) => new Uint8Array(await ((r.body as FormData).get("file") as File).arrayBuffer()),
      ),
    );
    expect(bytes[0]).toEqual(PNG_BYTES);
    expect(bytes[1]).toEqual(PNG_BYTES);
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

  it("times out a slow upload with outcomeUnknown, and does not retry", async () => {
    const { client, requests } = answering(INVOICE_FILE, hang(), { timeoutMs: 20 });
    await expect(
      client.invoices.uploadInvoiceFile({ shipmentPackageId: 777, file: PDF_BYTES }),
    ).rejects.toMatchObject({ name: "TrendyolTimeoutError", outcomeUnknown: true });
    expect(requests).toHaveLength(1);
  });

  it("paces updateLaborCosts and the invoice endpoints by their default endpoint window", async () => {
    const options = { rateLimit: { limit: 1, windowMs: 5000 } };
    const labor = answering(LABOR_COSTS, status(200), options);
    await labor.client.orders.updateLaborCosts(777, [{ orderLineId: 1, laborCostPerItem: 1 }]);
    await labor.client.orders.updateLaborCosts(888, [{ orderLineId: 1, laborCostPerItem: 1 }]);
    expect(sendTimes(labor.fake)).toEqual([0, 5000]);

    const invoices = answering([INVOICE_LINK, DELETE_INVOICE_LINK], status(201), options);
    await invoices.client.invoices.sendInvoiceLink(link);
    await invoices.client.invoices.sendInvoiceLink({ ...link, shipmentPackageId: 778 });
    await invoices.client.invoices.deleteInvoiceLink({ shipmentPackageId: 777, customerId: 9 });
    expect(sendTimes(invoices.fake)).toEqual([0, 5000, 5000]);
  });

  it("getCommonLabel is a read: a lost response never claims an unknown outcome", async () => {
    const slow = answering(GET_LABEL, hang(), { timeoutMs: 10, maxRetries: 0 });
    const timedOut = await slow.client.orders.getCommonLabel(1).catch((error) => error);
    expect(timedOut).toBeInstanceOf(TrendyolTimeoutError);
    expect(timedOut).toHaveProperty("outcomeUnknown", false);

    const network = answering(GET_LABEL, networkError(), { maxRetries: 0 });
    const failed = await network.client.orders.getCommonLabel(1).catch((error) => error);
    expect(failed).toBeInstanceOf(TrendyolNetworkError);
    expect(failed).toHaveProperty("outcomeUnknown", false);

    // createCommonLabel, the write on the same path, does flag it.
    const write = answering(CREATE_LABEL, networkError(), { maxRetries: 0 });
    await expect(write.client.orders.createCommonLabel(1)).rejects.toHaveProperty(
      "outcomeUnknown",
      true,
    );
  });

  it("getCommonLabel still takes WriteOptions: retry false stops at the first 429, a signal aborts", async () => {
    const limited = answering(GET_LABEL, rateLimited({ retryAfter: 1 }));
    const start = limited.fake.clock.now();
    await expect(limited.client.orders.getCommonLabel(1, { retry: false })).rejects.toBeInstanceOf(
      TrendyolRateLimitError,
    );
    expect(limited.requests).toHaveLength(1);
    // No backoff slept.
    expect(limited.fake.clock.now()).toBe(start);

    const aborted = answering(GET_LABEL, jsonResponse(commonLabelResponse));
    const controller = new AbortController();
    controller.abort(new Error("stop"));
    await expect(
      aborted.client.orders.getCommonLabel(1, { signal: controller.signal }),
    ).rejects.toThrow("stop");
    expect(aborted.requests).toEqual([]);
  });

  it("routes captured invoice and common label errors through their own methods", async () => {
    const forCall: Record<string, [string, (c: TrendyolClient) => Promise<unknown>]> = {
      sendInvoiceLink: [INVOICE_LINK, (c) => c.invoices.sendInvoiceLink(link)],
      deleteInvoiceLink: [
        DELETE_INVOICE_LINK,
        (c) => c.invoices.deleteInvoiceLink({ shipmentPackageId: 777, customerId: 9 }),
      ],
      uploadInvoiceFile: [
        INVOICE_FILE,
        (c) => c.invoices.uploadInvoiceFile({ shipmentPackageId: 777, file: PDF_BYTES }),
      ],
      createCommonLabel: [CREATE_LABEL, (c) => c.orders.createCommonLabel(1)],
    };
    let routed = 0;
    for (const outcome of orderWriteOutcomes) {
      const entry = forCall[outcome.call.split(" ")[0] as string];
      if (!entry) continue;
      const [route, call] = entry;
      routed++;
      const { client } = answering(route, replay(outcome));
      if (outcome.status < 300) await expect(call(client), outcome.call).resolves.toBeUndefined();
      else {
        await expect(call(client), outcome.call).rejects.toMatchObject({
          name: "TrendyolApiError",
          status: outcome.status,
          body: outcome.body,
        });
      }
    }
    expect(routed).toBeGreaterThanOrEqual(8);
  });
});
