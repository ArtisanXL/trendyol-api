import { afterEach, describe, expect, it } from "vitest";
import { TrendyolClient, TrendyolMalformedResponseError } from "../src/index.ts";
import { StageApi } from "../src/stage.ts";
import {
  createFakeTrendyol,
  type FakeTrendyol,
  jsonResponse,
  type Reply,
  status,
} from "../src/testing.ts";
import { createTestOrderInput } from "./fixtures/stage.ts";

// An accepted write (GLOSSARY, ADR-0002 amended for #101): a 2xx write answer that cannot be read rejects with
// `writeAccepted: true`, so the caller reads it back instead of sending it again.

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const SECRET = "SECRET-ID-123";

const fakes: FakeTrendyol[] = [];
afterEach(() => {
  for (const fake of fakes.splice(0)) fake.assertDone();
});

function make(baseUrl?: string) {
  const fake = createFakeTrendyol({ sellerId: 12345, ...(baseUrl && { baseUrl }) });
  fakes.push(fake);
  return { fake, client: new TrendyolClient(fake.clientOptions()) };
}

interface TypedWrite {
  name: string;
  route: string;
  identity: string;
  stage?: true;
  call: (client: TrendyolClient) => Promise<unknown>;
}

const TYPED_WRITES: TypedWrite[] = [
  {
    name: "products.updatePriceAndInventory (a batch write)",
    route: "POST /inventory/sellers/{sellerId}/products/price-and-inventory",
    identity: "batchRequestId",
    call: (c) => c.products.updatePriceAndInventory([{ barcode: "A", quantity: 1 }]),
  },
  {
    name: "products.createBrand",
    route: "POST /product/sellers/{sellerId}/brands",
    identity: "brandId",
    call: (c) => c.products.createBrand({ name: "X", images: [PNG] }),
  },
  {
    name: "webhooks.create",
    route: "POST /webhook/sellers/{sellerId}/webhooks",
    identity: "id",
    call: (c) =>
      c.webhooks.create({
        url: "https://hooks.example.invalid/trendyol",
        authenticationType: "API_KEY",
        apiKey: "fake-api-key-0001",
      }),
  },
  {
    name: "claims.createClaim",
    route: "POST /order/sellers/{sellerId}/claims/create",
    identity: "claimId",
    call: (c) =>
      c.claims.createClaim({
        orderNumber: "ORD-1",
        claimItems: [{ barcode: "A-1", quantity: 1, reasonId: 401 }],
      }),
  },
  {
    name: "stage createTestOrder",
    route: "POST /test/order/orders/core",
    identity: "orderNumber",
    stage: true,
    call: (c) => new StageApi(c).createTestOrder(createTestOrderInput() as never),
  },
];

/** The unreadable 2xx answers every typed write answer must report as accepted. */
const UNREADABLE: [string, (identity: string) => Reply | Response][] = [
  ["a broken identity field", (identity) => jsonResponse({ [identity]: { id: SECRET } })],
  ["an empty object", () => jsonResponse({})],
  ["an empty body", () => status(200)],
  ["a plain-text body", () => new Response(`accepted ${SECRET}`)],
];

describe("an unreadable 2xx answer to a typed write is an accepted write", () => {
  describe.each(TYPED_WRITES)("$name", (write) => {
    it.each(UNREADABLE)("given %s", async (_label, reply) => {
      const { fake, client } = make(
        write.stage ? "https://stage.example.test/integration" : undefined,
      );
      fake.route(write.route, () => reply(write.identity));

      const error = await write.call(client).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TrendyolMalformedResponseError);
      expect(error).toHaveProperty("code", "malformed_response");
      expect(error).toHaveProperty("writeAccepted", true);
      expect(error).not.toHaveProperty("outcomeUnknown");
      const message = (error as Error).message;
      expect(message).toContain("do not send it again");
      expect(message).not.toContain(SECRET);
      expect(message).not.toContain("12345");
      expect((error as Error).cause).toBeUndefined();
      expect(fake.requests).toHaveLength(1);
    });
  });
});

describe("a malformed answer to a read is not an accepted write", () => {
  it("a paged read", async () => {
    const { fake, client } = make();
    fake.route("GET /product/sellers/{sellerId}/products/approved", () =>
      jsonResponse({ content: "not a list" }),
    );
    const error = await client.products.getApproved({ page: 0, size: 10 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolMalformedResponseError);
    expect(error).toHaveProperty("writeAccepted", false);
  });

  it("getBuyboxInformation, a POST that only reads", async () => {
    const { fake, client } = make();
    fake.route("POST /product/sellers/{sellerId}/products/buybox-information", () =>
      jsonResponse({ buyboxInfo: [{ barcode: {} }] }),
    );
    const error = await client.products.getBuyboxInformation(["A"]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TrendyolMalformedResponseError);
    expect(error).toHaveProperty("writeAccepted", false);
  });
});
