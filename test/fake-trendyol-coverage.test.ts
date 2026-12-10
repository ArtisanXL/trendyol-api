import { describe, expect, it, vi } from "vitest";
import { createFakeTrendyol } from "../src/testing.ts";

// Every endpoint declaration (`defineEndpoint`, ADR-0010) must have a route in the fake Trendyol. The fake's
// route table is written by hand (ADR-0011), so this is where a new endpoint without a fake route, or a
// declaration whose method or path drifted from Trendyol's, shows up. The declarations are collected by
// wrapping `defineEndpoint` and loading both entry points, which declare every endpoint at module load.

const declared = vi.hoisted(() => [] as { method: string; path: string }[]);

vi.mock("../src/endpoint.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/endpoint.ts")>();
  return {
    ...original,
    defineEndpoint: ((spec) => {
      declared.push({ method: spec.method, path: spec.path });
      return original.defineEndpoint(spec);
    }) satisfies typeof original.defineEndpoint,
  };
});

await import("../src/index.ts");
await import("../src/stage.ts");

describe("fake Trendyol route coverage", () => {
  it("collects the endpoint declarations", () => {
    expect(declared.length).toBeGreaterThan(50);
  });

  it.each(declared.map(({ method, path }) => [`${method} /${path}`, method, path] as const))(
    "has a route for %s",
    async (route, method, path) => {
      const fake = createFakeTrendyol();
      const url = `https://apigw.trendyol.com/integration/${path.replace(/\{[^}]+\}/g, "1")}`;
      await fake.fetch(url, { method }).catch(() => undefined);
      expect(fake.requests[0]?.route).toBe(route);
    },
  );
});
