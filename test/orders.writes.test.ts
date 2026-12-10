import { afterEach, describe, expect, it } from "vitest";
import { TrendyolClient, TrendyolRequestError } from "../src/index.ts";
import {
  orderWriteOutcomes,
  type WriteOutcome,
} from "../src/testing/captures/order-write-outcomes.ts";
import {
  commonLabelCaptures,
  createFakeTrendyol,
  type FakeTrendyol,
  jsonResponse,
  type Reply,
  status,
} from "../src/testing.ts";
import {
  commonLabelError,
  commonLabelResponse,
  orderError,
  PDF_BYTES,
} from "./fixtures/orders.writes.ts";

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

describe("line ids as read", () => {
  const STREAM = "GET /order/sellers/{sellerId}/orders/stream";
  const SPLIT = `POST ${PACKAGE}/split`;
  const MULTI_SPLIT = `POST ${PACKAGE}/multi-split`;
  const SPLIT_PACKAGES = `POST ${PACKAGE}/split-packages`;
  const QUANTITY_SPLIT = `POST ${PACKAGE}/quantity-split`;

  it("passes the lines of a package read from the stream back to the order writes unchanged", async () => {
    const { fake, client, requests } = make({ rateLimit: false });
    fake.script(
      STREAM,
      jsonResponse({
        content: [
          {
            shipmentPackageId: 777,
            orderNumber: "10654411111",
            lines: [
              { lineId: 4765111111, quantity: 2 },
              { lineId: 4765111112, quantity: 1 },
            ],
          },
        ],
        hasMore: false,
      }),
    );
    for (const route of [PACKAGE_STATUS, SPLIT, MULTI_SPLIT, LABOR_COSTS]) {
      fake.route(route, () => status(200));
    }
    const page = await client.orders.getPackagesStream({
      lastModifiedStartDate: NOW - 1000,
      lastModifiedEndDate: NOW,
    });
    const lines = page.content[0]?.lines ?? [];
    expect(lines.map((line) => line.lineId)).toEqual(["4765111111", "4765111112"]);

    await client.orders.updatePackageStatus(777, {
      status: "Picking",
      lines: lines.map(({ lineId, quantity }) => ({ lineId, quantity: quantity ?? 1 })),
    });
    await client.orders.splitPackageByLines(777, [[lines[0]?.lineId ?? ""]]);
    await client.orders.splitPackageByLines(
      777,
      lines.map((line) => [line.lineId]),
    );
    await client.orders.updateLaborCosts(
      777,
      lines.map((line) => ({ orderLineId: line.lineId, laborCostPerItem: 1 })),
    );

    expect(requests.slice(1).map((r) => JSON.stringify(r.body))).toEqual([
      '{"status":"Picking","lines":[{"lineId":4765111111,"quantity":2},{"lineId":4765111112,"quantity":1}],"params":{}}',
      '{"orderLineIds":[4765111111]}',
      '{"splitGroups":[{"orderLineIds":[4765111111]},{"orderLineIds":[4765111112]}]}',
      '[{"orderLineId":4765111111,"laborCostPerItem":1},{"orderLineId":4765111112,"laborCostPerItem":1}]',
    ]);
  });

  it("accepts string line ids in the cancel and quantity-split bodies and sends them as numbers", async () => {
    const { client, requests } = answering(
      [UNSUPPLIED, SPLIT_PACKAGES, QUANTITY_SPLIT],
      status(200),
      { rateLimit: false },
    );
    await client.orders.cancelOrderPackageItem(777, {
      lines: [{ lineId: "11", quantity: 1 }],
      reasonId: 500,
    });
    await client.orders.splitPackageByQuantity(777, {
      packages: [{ lines: [{ lineId: "11", quantity: 1 }] }],
    });
    await client.orders.splitPackageByQuantity(777, {
      lineQuantities: [{ lineId: "9007199254740991", quantities: [1] }],
    });
    expect(requests.map((r) => JSON.stringify(r.body))).toEqual([
      '{"lines":[{"lineId":11,"quantity":1}],"reasonId":500}',
      '{"splitPackages":[{"packageDetails":[{"orderLineId":11,"quantities":1}]}]}',
      '{"quantitySplit":[{"orderLineId":9007199254740991,"quantities":[1]}]}',
    ]);
  });

  it.each([
    ["a non-numeric", "12a"],
    ["an empty", ""],
    ["a zero", "0"],
    ["a negative", "-1"],
    ["an above-the-safe-range", "9007199254740992"],
  ])("refuses %s line id string with its field path", async (_case, lineId) => {
    const { client, requests } = make();
    const expected = (path: string) =>
      `\`${path}\` must be a positive whole number or a digit string within the safe integer range`;
    const messageFrom = (call: Promise<unknown>) =>
      call.then(
        () => "resolved",
        (error: Error) => error.message,
      );
    expect(
      await messageFrom(
        client.orders.updatePackageStatus(777, {
          status: "Picking",
          lines: [{ lineId, quantity: 1 }],
        }),
      ),
    ).toBe(expected("input.lines[0].lineId"));
    expect(
      await messageFrom(
        client.orders.cancelOrderPackageItem(777, {
          lines: [{ lineId, quantity: 1 }],
          reasonId: 500,
        }),
      ),
    ).toBe(expected("input.lines[0].lineId"));
    expect(await messageFrom(client.orders.splitPackageByLines(777, [["1", lineId]]))).toBe(
      expected("groups[0][1]"),
    );
    expect(
      await messageFrom(
        client.orders.splitPackageByQuantity(777, {
          packages: [{ lines: [{ lineId, quantity: 1 }] }],
        }),
      ),
    ).toBe(expected("input.packages[0].lines[0].lineId"));
    expect(
      await messageFrom(
        client.orders.splitPackageByQuantity(777, {
          lineQuantities: [{ lineId, quantities: [1] }],
        }),
      ),
    ).toBe(expected("input.lineQuantities[0].lineId"));
    expect(
      await messageFrom(
        client.orders.updateLaborCosts(777, [{ orderLineId: lineId, laborCostPerItem: 1 }]),
      ),
    ).toBe(expected("costs[0].orderLineId"));
    expect(requests).toEqual([]);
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

  it("refuses a tracking number given as an unsafe-integer number and sends nothing", async () => {
    // 2^53 + 1 cannot be a number: it is already 2^53, a different tracking number.
    const unsafe = Number("9007199254740993");
    await rejectsLocally((c) => c.orders.createCommonLabel(unsafe));
    await rejectsLocally((c) => c.orders.getCommonLabel(unsafe));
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

describe("write behaviour", () => {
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

describe("orders and invoices writes together", () => {
  const link = { shipmentPackageId: 777, invoiceLink: "https://example.com/a.pdf" };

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
