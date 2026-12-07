import { describe, expect, it } from "vitest";
import {
  MAX_PAGE_SIZE,
  type PageResult,
  TrendyolClient,
  TrendyolMalformedResponseError,
  TrendyolRequestError,
} from "../src/index.ts";
import { approvedProductsPage, inventoryAndPricePage } from "./fixtures/products.ts";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function setup(steps: Response[]) {
  const queue = [...steps];
  const urls: URL[] = [];
  const client = new TrendyolClient({
    sellerId: 123456,
    apiKey: "key",
    apiSecret: "secret",
    rateLimit: false,
    fetch: async (input) => {
      urls.push(new URL(String(input)));
      const step = queue.shift();
      if (!step) throw new Error("fake fetch ran out of scripted responses");
      return step;
    },
  });
  return { client, urls };
}

const firstPage = { page: 0, size: 50 };

function page(content: unknown[], extra: Record<string, unknown> = {}) {
  return { content, ...extra };
}

const item = (n: number) => ({
  contentId: n,
  productMainId: `M${n}`,
  title: `T${n}`,
  brand: { name: "B" },
  category: { name: "C" },
  images: [],
  variants: [],
});

async function collect<T>(iterator: AsyncGenerator<PageResult<T>>): Promise<PageResult<T>[]> {
  const results: PageResult<T>[] = [];
  for await (const result of iterator) results.push(result);
  return results;
}

describe("products reads", () => {
  it("uses the fixed path for each read and sends page, size and token", async () => {
    const { client, urls } = setup([
      json(approvedProductsPage),
      json(approvedProductsPage),
      json(inventoryAndPricePage),
    ]);

    await client.products.getApproved(firstPage);
    await client.products.getUnapproved({ page: 3, size: 20 });
    await client.products.getApprovedInventoryAndPrice({
      page: 100,
      size: 100,
      nextPageToken: "tok",
    });

    expect(urls.map((u) => u.pathname)).toEqual([
      "/integration/product/sellers/123456/products/approved",
      "/integration/product/sellers/123456/products/unapproved",
      "/integration/product/sellers/123456/products/approved/inventory-and-price",
    ]);
    expect(urls[1]?.search).toBe("?page=3&size=20");
    expect(urls[2]?.search).toBe("?page=100&size=100&nextPageToken=tok");
  });

  it("rejects bad paging input before any request", async () => {
    const { client, urls } = setup([]);
    const bad = [
      { page: -1, size: 50 },
      { page: 0.5, size: 50 },
      { page: 0, size: 0 },
      { page: 0, size: MAX_PAGE_SIZE + 1 },
      { page: 0, size: 50, nextPageToken: "" },
      { page: 200, size: 50 },
    ];

    for (const request of bad) {
      await expect(client.products.getApproved(request)).rejects.toBeInstanceOf(
        TrendyolRequestError,
      );
    }
    expect(urls).toHaveLength(0);
  });

  it("requires the token once the window passes 10,000 even if size does not divide it", async () => {
    const { client } = setup([]);

    await expect(client.products.getApproved({ page: 142, size: 70 })).rejects.toBeInstanceOf(
      TrendyolRequestError,
    );
  });

  it("strips fields that are not allow-listed and normalizes nulls", async () => {
    const { client } = setup([json(approvedProductsPage)]);

    const result = await client.products.getApproved(firstPage);

    expect(result).not.toHaveProperty("someUnknownEnvelopeField");
    const [content] = result.content;
    expect(content).not.toHaveProperty("internalNote");
    expect(content?.brand).toEqual({ id: 11, name: "Sample Brand" });
    expect(content?.variants[0]).not.toHaveProperty("commission");
    expect(content?.variants[0]?.price).toEqual({ salePrice: 199.9, listPrice: 249.9 });
    expect(content?.variants[1]?.stockCode).toBeUndefined();
  });

  it("tolerates missing and null fields on unapproved contents but needs a barcode", async () => {
    const { client } = setup([
      json({
        content: [
          {
            contentId: null,
            title: "Draft",
            images: [{}],
            variants: [{ barcode: "B-1", price: { salePrice: null }, stock: null }],
          },
          { variants: null },
        ],
      }),
      json({ content: [{ variants: [{ stockCode: "no barcode" }] }] }),
    ]);

    const ok = await client.products.getUnapproved(firstPage);
    expect(ok.content[0]?.title).toBe("Draft");
    expect(ok.content[0]?.variants[0]).toMatchObject({ barcode: "B-1", stock: undefined });
    expect(ok.content[1]?.variants).toEqual([]);

    await expect(client.products.getUnapproved(firstPage)).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });

  it("accepts the empty page Trendyol returns when there is nothing to list", async () => {
    const { client } = setup([json({ content: [], totalPages: 0, totalElements: 0 })]);

    expect((await client.products.getApproved(firstPage)).content).toEqual([]);
  });

  it("parses inventory-and-price and drops malformed variants while counting them", async () => {
    const { client } = setup([
      json(inventoryAndPricePage),
      json({
        content: [
          {
            contentId: 1,
            productMainId: "M1",
            variants: [
              { barcode: "B1", quantity: 1, salePrice: 1, listPrice: 2 },
              { barcode: "", quantity: 1, salePrice: 1, listPrice: 2 },
              null,
            ],
          },
        ],
      }),
      json({ content: [{ contentId: 1, variants: [] }] }),
    ]);

    const first = await client.products.getApprovedInventoryAndPrice(firstPage);
    expect(first.content[0]).toEqual({
      contentId: 1000001,
      productMainId: "MAIN-001",
      variants: [
        {
          variantId: 5001,
          barcode: "BARCODE-001",
          stockCode: "STK-001",
          quantity: 7,
          salePrice: 199.9,
          listPrice: 249.9,
        },
      ],
      skippedVariants: 0,
    });

    const second = await client.products.getApprovedInventoryAndPrice(firstPage);
    expect(second.content[0]?.variants).toHaveLength(1);
    expect(second.content[0]?.skippedVariants).toBe(2);

    await expect(client.products.getApprovedInventoryAndPrice(firstPage)).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });

  it("fails loudly on malformed content", async () => {
    const { client } = setup([
      json({ content: [{ contentId: "nope" }] }),
      json({ content: "nope" }),
      json("plain text"),
    ]);

    for (let i = 0; i < 3; i++) {
      await expect(client.products.getApproved(firstPage)).rejects.toBeInstanceOf(
        TrendyolMalformedResponseError,
      );
    }
  });
});

describe("pagination", () => {
  it("follows totalPages across full pages and reports cursors", async () => {
    const full = Array.from({ length: 2 }, (_, i) => item(i));
    const { client, urls } = setup([
      json(page(full, { totalPages: 3, size: 2 })),
      json(page(full, { totalPages: 3, size: 2 })),
      json(page([item(9)], { totalPages: 3, size: 2 })),
    ]);

    const results = await collect(client.products.iterateApproved({ size: 2 }));

    expect(urls.map((u) => u.searchParams.get("page"))).toEqual(["0", "1", "2"]);
    expect(results.map((r) => r.nextCursor)).toEqual([{ page: 1 }, { page: 2 }, undefined]);
  });

  it("stops on a short page when totalPages is absent, and on an empty page", async () => {
    const full = [item(1), item(2)];
    const short = setup([json(page(full)), json(page([item(3)]))]);
    expect(await collect(short.client.products.iterateApproved({ size: 2 }))).toHaveLength(2);

    const empty = setup([json(page(full)), json(page([]))]);
    expect(await collect(empty.client.products.iterateApproved({ size: 2 }))).toHaveLength(2);
  });

  it("fails on an empty page while totalPages promise more", async () => {
    const { client } = setup([json(page([], { totalPages: 5 }))]);

    await expect(collect(client.products.iterateApproved({ size: 2 }))).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });

  it("fails when Trendyol returns a smaller page size than requested", async () => {
    const { client } = setup([json(page([item(1)], { size: 10, totalPages: 2 }))]);

    await expect(collect(client.products.iterateApproved({ size: 50 }))).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });

  it("switches to the page token once the window passes 10,000 and sends it", async () => {
    const full = Array.from({ length: 100 }, (_, i) => item(i));
    const { client, urls } = setup([
      json(page(full, { totalPages: 101, size: 100, nextPageToken: "tok-100" })),
      json(page([item(1)], { totalPages: 101, size: 100 })),
    ]);

    const results = await collect(
      client.products.iterateApproved({ size: 100, start: { page: 99 } }),
    );

    expect(urls[0]?.searchParams.get("nextPageToken")).toBeNull();
    expect(urls[1]?.searchParams.get("page")).toBe("100");
    expect(urls[1]?.searchParams.get("nextPageToken")).toBe("tok-100");
    expect(results[0]?.nextCursor).toEqual({ page: 100, nextPageToken: "tok-100" });
  });

  it("resumes from a stored cursor including its token", async () => {
    const { client, urls } = setup([json(page([item(1)], { totalPages: 102, size: 100 }))]);

    await collect(
      client.products.iterateApproved({ size: 100, start: { page: 101, nextPageToken: "stored" } }),
    );

    expect(urls[0]?.searchParams.get("page")).toBe("101");
    expect(urls[0]?.searchParams.get("nextPageToken")).toBe("stored");
  });

  it("fails when the page token is missing past the threshold", async () => {
    const full = Array.from({ length: 100 }, (_, i) => item(i));
    const { client } = setup([json(page(full, { totalPages: 120, size: 100 }))]);

    await expect(
      collect(client.products.iterateApproved({ size: 100, start: { page: 99 } })),
    ).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
  });

  it("rejects a start cursor past the threshold without a token before any request", async () => {
    const { client, urls } = setup([]);

    await expect(
      collect(client.products.iterateApproved({ size: 100, start: { page: 100 } })),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(urls).toHaveLength(0);
  });

  it("throws when the same page token comes back", async () => {
    const full = Array.from({ length: 100 }, (_, i) => item(i));
    const { client } = setup([
      json(page(full, { totalPages: 500, size: 100, nextPageToken: "same" })),
    ]);

    await expect(
      collect(
        client.products.iterateApproved({ size: 100, start: { page: 99, nextPageToken: "same" } }),
      ),
    ).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
  });

  it("stops after maxPages instead of paging forever", async () => {
    const full = [item(1), item(2)];
    const { client, urls } = setup([1, 2, 3, 4].map(() => json(page(full, { totalPages: 99 }))));

    await expect(
      collect(client.products.iterateApproved({ size: 2, maxPages: 3 })),
    ).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
    expect(urls).toHaveLength(3);
  });

  it("iterates inventory-and-price and unapproved pages", async () => {
    const inventory = setup([json(inventoryAndPricePage)]);
    const unapproved = setup([json({ content: [{ variants: [] }], totalPages: 1 })]);

    expect(
      await collect(inventory.client.products.iterateApprovedInventoryAndPrice({ size: 50 })),
    ).toHaveLength(1);
    expect(await collect(unapproved.client.products.iterateUnapproved({ size: 50 }))).toHaveLength(
      1,
    );
  });
});

describe("products getBase", () => {
  const base = {
    barcode: "B-1",
    approved: true,
    approvedDate: 1763622556000,
    archived: false,
    listingId: "a089a30e",
    contentId: 9511264,
    internalFlag: 1,
  };

  it("reads one product by barcode and drops unlisted fields", async () => {
    const { client, urls } = setup([json(base)]);

    const result = await client.products.getBase("B-1");

    expect(urls[0]?.pathname).toBe("/integration/product/sellers/123456/product/B-1");
    expect(urls[0]?.search).toBe("");
    expect(result).toEqual({
      barcode: "B-1",
      approved: true,
      approvedDate: 1763622556000,
      archived: false,
      listingId: "a089a30e",
      contentId: 9511264,
    });
  });

  it("URL-encodes the barcode as one path segment", async () => {
    const { client, urls } = setup([json({ barcode: "a/b c?#%" })]);

    await client.products.getBase("a/b c?#%");

    expect(urls[0]?.pathname).toBe(
      "/integration/product/sellers/123456/product/a%2Fb%20c%3F%23%25",
    );
    expect(urls[0]?.search).toBe("");
    expect(urls[0]?.hash).toBe("");
  });

  it("tolerates missing and null fields", async () => {
    const { client } = setup([
      json({ barcode: "B-2", approved: false, approvedDate: null, listingId: null }),
    ]);

    const result = await client.products.getBase("B-2");

    expect(result.approved).toBe(false);
    expect(result.approvedDate).toBeUndefined();
    expect(result.listingId).toBeUndefined();
    expect(result.contentId).toBeUndefined();
  });

  it("rejects an empty barcode before any request", async () => {
    const { client, urls } = setup([]);

    for (const barcode of ["", "   "]) {
      await expect(client.products.getBase(barcode)).rejects.toBeInstanceOf(TrendyolRequestError);
    }
    expect(urls).toHaveLength(0);
  });

  it("shares one pacer window across barcodes: the template keys it, not the resolved path", async () => {
    const sleeps: number[] = [];
    let clock = 0;
    const client = new TrendyolClient({
      sellerId: 123456,
      apiKey: "key",
      apiSecret: "secret",
      fetch: async () => json(base),
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      now: () => clock,
    });
    // The default window is 50 calls per 10 seconds: 50 distinct barcodes fit, the 51st has to wait.
    for (let n = 1; n <= 50; n++) await client.products.getBase(`B-${n}`);
    expect(sleeps).toEqual([]);
    await client.products.getBase("B-51");
    expect(sleeps).toHaveLength(1);
  });
});
