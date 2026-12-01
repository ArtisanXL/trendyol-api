import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { TrendyolMalformedResponseError, TrendyolRequestError } from "../src/index.ts";
import { iterateStream, type PageRequest, pagedListing } from "../src/pagination.ts";
import { pagedOf } from "../src/schemas.ts";

const schema = pagedOf(z.object({ id: z.int() }));

type Envelope = { totalPages?: number; size?: number; nextPageToken?: string };

function items(count: number, from = 0) {
  return Array.from({ length: count }, (_, i) => ({ id: from + i }));
}

function setup(pages: unknown[]) {
  const queue = [...pages];
  const requests: PageRequest[] = [];
  const listing = pagedListing(async (request) => {
    requests.push(request);
    if (queue.length === 0) throw new Error("load ran out of scripted pages");
    return queue.shift();
  }, schema);
  return { listing, requests };
}

async function collect<T>(generator: AsyncGenerator<T>): Promise<T[]> {
  const results: T[] = [];
  for await (const result of generator) results.push(result);
  return results;
}

describe("pagedListing.get", () => {
  it("validates, loads and parses one page", async () => {
    const { listing, requests } = setup([{ content: items(2), extra: "dropped" }]);

    const page = await listing.get({ page: 3, size: 20 });

    expect(requests).toEqual([{ page: 3, size: 20 }]);
    expect(page).toEqual({ content: [{ id: 0 }, { id: 1 }] });
  });

  it("rejects an invalid request before loading", async () => {
    const { listing, requests } = setup([]);

    await expect(listing.get({ page: 0, size: 101 })).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(0);
  });

  it("throws a malformed-response error when the payload does not match the schema", async () => {
    const { listing } = setup([{ content: [{ id: "x" }] }]);

    await expect(listing.get({ page: 0, size: 2 })).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });

  it("does not apply the cross-page checks that iterate applies", async () => {
    const { listing } = setup([{ content: [], totalPages: 5, size: 1 }]);

    await expect(listing.get({ page: 0, size: 2 })).resolves.toMatchObject({ content: [] });
  });
});

describe("pagedListing.iterate", () => {
  const page = (count: number, envelope: Envelope = {}) => ({ content: items(count), ...envelope });

  it("follows totalPages and reports cursors", async () => {
    const { listing, requests } = setup([
      page(2, { totalPages: 3 }),
      page(2, { totalPages: 3 }),
      page(1, { totalPages: 3 }),
    ]);

    const results = await collect(listing.iterate({ size: 2 }));

    expect(requests.map((r) => r.page)).toEqual([0, 1, 2]);
    expect(results.map((r) => r.nextCursor)).toEqual([{ page: 1 }, { page: 2 }, undefined]);
  });

  it("stops on a short page without totalPages, and on an empty page", async () => {
    expect(await collect(setup([page(2), page(1)]).listing.iterate({ size: 2 }))).toHaveLength(2);
    expect(await collect(setup([page(2), page(0)]).listing.iterate({ size: 2 }))).toHaveLength(2);
  });

  it("fails on an empty page while totalPages promises more", async () => {
    const { listing } = setup([page(0, { totalPages: 5 })]);

    await expect(collect(listing.iterate({ size: 2 }))).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });

  it("fails when the page size shrinks below the requested size", async () => {
    const { listing } = setup([page(1, { size: 10, totalPages: 2 })]);

    await expect(collect(listing.iterate({ size: 50 }))).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });

  it("carries the page token across the 10,000 threshold and sends it", async () => {
    const { listing, requests } = setup([
      page(100, { totalPages: 101, size: 100, nextPageToken: "tok-100" }),
      page(1, { totalPages: 101, size: 100 }),
    ]);

    const results = await collect(listing.iterate({ size: 100, start: { page: 99 } }));

    expect(requests[0]).toEqual({ page: 99, size: 100 });
    expect(requests[1]).toEqual({ page: 100, size: 100, nextPageToken: "tok-100" });
    expect(results[0]?.nextCursor).toEqual({ page: 100, nextPageToken: "tok-100" });
  });

  it("fails when the page token is missing past the threshold", async () => {
    const { listing } = setup([page(100, { totalPages: 120, size: 100 })]);

    await expect(
      collect(listing.iterate({ size: 100, start: { page: 99 } })),
    ).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
  });

  it("rejects a start cursor past the threshold without a token before loading", async () => {
    const { listing, requests } = setup([]);

    await expect(
      collect(listing.iterate({ size: 100, start: { page: 100 } })),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
    expect(requests).toHaveLength(0);
  });

  it("throws when the same page token comes back", async () => {
    const { listing } = setup([page(100, { totalPages: 500, size: 100, nextPageToken: "same" })]);

    await expect(
      collect(listing.iterate({ size: 100, start: { page: 99, nextPageToken: "same" } })),
    ).rejects.toBeInstanceOf(TrendyolMalformedResponseError);
  });

  it("stops after maxPages instead of paging forever", async () => {
    const { listing, requests } = setup([1, 2, 3, 4].map(() => page(2, { totalPages: 99 })));

    await expect(collect(listing.iterate({ size: 2, maxPages: 3 }))).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
    expect(requests).toHaveLength(3);
  });
});

describe("pagedListing paging rules", () => {
  const rules = { maxSize: 1000, allowedSizes: [500, 1000], pageTokens: false, defaultSize: 500 };

  it("accepts only the allowed sizes", async () => {
    const listing = pagedListing(async () => ({ content: [] }), schema, rules);

    await expect(listing.get({ page: 0, size: 250 })).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(listing.get({ page: 0, size: 2000 })).rejects.toBeInstanceOf(TrendyolRequestError);
    await expect(listing.get({ page: 0, size: 1000 })).resolves.toEqual({ content: [] });
  });

  it("needs no page token however deep the page is", async () => {
    const listing = pagedListing(async () => ({ content: [] }), schema, rules);

    await expect(listing.get({ page: 50, size: 500 })).resolves.toEqual({ content: [] });
  });

  it("does not compare the response size when it is not an echo", async () => {
    const listing = pagedListing(
      async () => ({ content: items(1), size: 1, totalPages: 1 }),
      schema,
      { ...rules, echoesSize: false },
    );

    await expect(collect(listing.iterate())).resolves.toHaveLength(1);
  });

  it("iterates with the default size and no tokens", async () => {
    const requests: PageRequest[] = [];
    const listing = pagedListing(
      async (request) => {
        requests.push(request);
        return { content: items(1), totalPages: 2 };
      },
      schema,
      rules,
    );

    await collect(listing.iterate());

    expect(requests).toEqual([
      { page: 0, size: 500 },
      { page: 1, size: 500 },
    ]);
  });
});

describe("iterateStream", () => {
  function stream(pages: unknown[]) {
    const queue = [...pages] as { content: unknown[]; hasMore?: boolean; nextCursor?: string }[];
    const cursors: (string | undefined)[] = [];
    const fetchPage = async (cursor: string | undefined) => {
      cursors.push(cursor);
      const next = queue.shift();
      if (!next) throw new Error("ran out of scripted pages");
      return next;
    };
    return { fetchPage, cursors };
  }

  it("follows nextCursor until hasMore is false", async () => {
    const { fetchPage, cursors } = stream([
      { content: [1], hasMore: true, nextCursor: "a" },
      { content: [2], hasMore: true, nextCursor: "b" },
      { content: [3], hasMore: false, nextCursor: "" },
    ]);

    const results = await collect(iterateStream(fetchPage));

    expect(cursors).toEqual([undefined, "a", "b"]);
    expect(results.map((r) => r.nextCursor)).toEqual(["a", "b", undefined]);
  });

  it("resumes from a stored cursor", async () => {
    const { fetchPage, cursors } = stream([{ content: [], hasMore: false }]);

    await collect(iterateStream(fetchPage, { start: "a" }));

    expect(cursors).toEqual(["a"]);
  });

  it("fails on a missing, repeated or empty cursor", async () => {
    for (const pages of [
      [{ content: [], hasMore: true }],
      [
        { content: [], hasMore: true, nextCursor: "a" },
        { content: [], hasMore: true, nextCursor: "a" },
      ],
    ]) {
      await expect(collect(iterateStream(stream(pages).fetchPage))).rejects.toBeInstanceOf(
        TrendyolMalformedResponseError,
      );
    }
    await expect(
      collect(iterateStream(stream([]).fetchPage, { start: "" })),
    ).rejects.toBeInstanceOf(TrendyolRequestError);
  });

  it("stops after maxPages", async () => {
    const { fetchPage } = stream([
      { content: [], hasMore: true, nextCursor: "a" },
      { content: [], hasMore: true, nextCursor: "b" },
    ]);

    await expect(collect(iterateStream(fetchPage, { maxPages: 2 }))).rejects.toBeInstanceOf(
      TrendyolMalformedResponseError,
    );
  });
});
