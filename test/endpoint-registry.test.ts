// The endpoint registry's own invariants (ADR-0010): it takes every declaring module, merges without
// duplicates, and joins each declaration with its library method and verification state (ADR-0008).
// The docs tables are checked in endpoint-registry.docs.test.ts, the JSDoc tags in
// endpoint-registry.jsdoc.test.ts.

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type AnyEndpoint,
  ENDPOINTS,
  MODULE_ENDPOINTS,
  mergeEndpoints,
  OPERATIONS,
  operationsOf,
} from "../src/endpoint-registry.ts";
import { PACING_GROUPS } from "../src/rate-limit.ts";
import { API_CLASSES } from "./fixtures/jsdoc.ts";

const keys = Object.keys(ENDPOINTS);

/**
 * The domain names of the `src/*.ts` files that call `defineEndpoint(`: the basename, with an `-endpoints`
 * suffix dropped (`stage-endpoints.ts` declares the `stage` domain's endpoints).
 */
const declaringModules = readdirSync(new URL("../src/", import.meta.url))
  .filter((name) => name.endsWith(".ts"))
  .filter((name) =>
    /\bdefineEndpoint\(/.test(readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8")),
  )
  .map((name) => name.slice(0, -".ts".length).replace(/-endpoints$/, ""));

describe("the endpoint registry", () => {
  it("takes the keyed declarations of every module that declares an endpoint", () => {
    expect(declaringModules).toContain("orders");
    expect(declaringModules).toContain("stage");
    expect(Object.keys(MODULE_ENDPOINTS).sort()).toEqual([...declaringModules].sort());
  });

  it("holds every module declaration under the same key", () => {
    for (const [module, declarations] of Object.entries(MODULE_ENDPOINTS)) {
      for (const [op, endpoint] of Object.entries(declarations)) {
        expect(ENDPOINTS[op], `${module}.${op}`).toBe(endpoint);
      }
    }
  });

  it("uses every pacing group", () => {
    const used = new Set(Object.values(ENDPOINTS).map((endpoint) => endpoint.pacing));
    for (const group of Object.keys(PACING_GROUPS)) expect(used, group).toContain(group);
  });

  it("refuses an operation declared twice", () => {
    const endpoint = ENDPOINTS.getClaims as AnyEndpoint;
    expect(() => mergeEndpoints({ getClaims: endpoint }, { getClaims: endpoint })).toThrow(
      /getClaims/,
    );
  });

  it("is frozen", () => {
    expect(Object.isFrozen(ENDPOINTS)).toBe(true);
  });

  it("lets two operations share one declaration", () => {
    expect(ENDPOINTS.processAlternativeDeliveryDigital).toBe(ENDPOINTS.processAlternativeDelivery);
  });

  it("holds the stage declarations", () => {
    expect(ENDPOINTS.createTestOrder?.path).toBe("test/order/orders/core");
  });
});

describe("the operation entries", () => {
  it("name a library method for every operation", () => {
    for (const [op, entry] of Object.entries(OPERATIONS)) {
      expect(Object.keys(API_CLASSES), op).toContain(entry.library.api);
      expect(entry.library.method, op).toMatch(/^[a-z][A-Za-z]*$/);
      expect(entry.endpoint, op).toBe(ENDPOINTS[op]);
    }
    expect(Object.keys(OPERATIONS).sort()).toEqual([...keys].sort());
    expect(OPERATIONS.createWebhook?.library).toEqual({ api: "webhooks", method: "create" });
    expect(OPERATIONS.updateTestClaimToWaitingInAction?.library).toEqual({
      api: "StageApi",
      method: "moveTestClaimToWaitingInAction",
    });
  });

  it("give every experimental operation a reason", () => {
    for (const [op, { experimental }] of Object.entries(OPERATIONS)) {
      if (experimental) expect(experimental.reason.trim(), op).not.toBe("");
    }
    expect(OPERATIONS.processAlternativeDeliveryDigital?.experimental?.issue).toBe(38);
    expect(OPERATIONS.processAlternativeDelivery?.experimental).toBeUndefined();
  });

  it("refuse a state with no declaration, and a declaration with no state", () => {
    const endpoint = ENDPOINTS.getClaims as AnyEndpoint;
    const library = { api: "claims", method: "getClaims" } as const;
    const state = { library };
    expect(() => operationsOf({ getClaims: endpoint }, {})).toThrow(/getClaims/);
    expect(() =>
      operationsOf({ getClaims: endpoint }, { getClaims: state, extraOp: state }),
    ).toThrow(/extraOp/);
    expect(operationsOf({ getClaims: endpoint }, { getClaims: state })).toEqual({
      getClaims: { endpoint, library },
    });
  });

  it("is frozen", () => {
    expect(Object.isFrozen(OPERATIONS)).toBe(true);
  });
});
