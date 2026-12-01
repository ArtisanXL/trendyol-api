import { describe, expect, it, vi } from "vitest";
import {
  TrendyolApiError,
  TrendyolClient,
  TrendyolError,
  TrendyolTimeoutError,
} from "../src/index.ts";

const credentials = { sellerId: 12345, apiKey: "key", apiSecret: "secret" };

function headersOf(init: RequestInit | undefined): Record<string, string> {
  return { ...(init?.headers as Record<string, string> | undefined) };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe("TrendyolClient", () => {
  it("rejects missing credentials", () => {
    expect(() => new TrendyolClient({ ...credentials, apiKey: "" })).toThrow(TrendyolError);
    expect(() => new TrendyolClient({ ...credentials, apiSecret: "" })).toThrow(TrendyolError);
    expect(() => new TrendyolClient({ ...credentials, sellerId: " " })).toThrow(TrendyolError);
  });

  it("sends Basic auth, User-Agent and query parameters", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => jsonResponse({ ok: true }));
    const client = new TrendyolClient({ ...credentials, integratorName: "Acme", fetch });

    const result = await client.get("/product/sellers/12345/products", {
      query: { page: 0, size: 50, barcode: undefined, approved: true },
    });

    expect(result).toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(
      "https://apigw.trendyol.com/integration/product/sellers/12345/products?page=0&size=50&approved=true",
    );
    const headers = headersOf(init);
    expect(headers.Authorization).toBe(`Basic ${Buffer.from("key:secret").toString("base64")}`);
    expect(headers["User-Agent"]).toBe("12345 - Acme");
    expect(init?.method).toBe("GET");
  });

  it("strips any number of trailing slashes from baseUrl", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => jsonResponse({}));
    const client = new TrendyolClient({
      ...credentials,
      baseUrl: `https://example.test/integration${"/".repeat(50_000)}`,
      fetch,
    });

    await client.get("orders");

    expect(fetch.mock.calls[0]?.[0]).toBe("https://example.test/integration/orders");
  });

  it("serializes JSON bodies", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => jsonResponse({}));
    const client = new TrendyolClient({ ...credentials, fetch });

    await client.post("orders", { body: { a: 1 } });

    const [, init] = fetch.mock.calls[0] ?? [];
    expect(init?.body).toBe('{"a":1}');
    expect(headersOf(init)["Content-Type"]).toBe("application/json");
  });

  it("throws TrendyolApiError with the parsed body on non-2xx", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      jsonResponse({ message: "nope" }, 401),
    );
    const client = new TrendyolClient({ ...credentials, fetch });

    const error = await client.get("orders").catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TrendyolApiError);
    expect(error).toMatchObject({ status: 401, method: "GET", body: { message: "nope" } });
  });

  it("returns undefined for empty bodies and text for non-JSON bodies", async () => {
    const empty = new TrendyolClient({
      ...credentials,
      fetch: async () => new Response(null, { status: 204 }),
    });
    const text = new TrendyolClient({
      ...credentials,
      fetch: async () => new Response("plain", { status: 200 }),
    });

    expect(await empty.delete("x")).toBeUndefined();
    expect(await text.get("x")).toBe("plain");
  });

  it("throws TrendyolTimeoutError when the request times out", async () => {
    const fetch: typeof globalThis.fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    const client = new TrendyolClient({ ...credentials, timeoutMs: 10, fetch });

    await expect(client.get("slow")).rejects.toBeInstanceOf(TrendyolTimeoutError);
  });

  it("propagates caller aborts untouched", async () => {
    const controller = new AbortController();
    const fetch: typeof globalThis.fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    const client = new TrendyolClient({ ...credentials, fetch });

    const pending = client.get("x", { signal: controller.signal });
    controller.abort(new Error("stop"));

    await expect(pending).rejects.toThrow("stop");
  });
});
