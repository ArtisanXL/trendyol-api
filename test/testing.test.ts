import { describe, expect, it } from "vitest";
import { CAPTURE_SOURCES } from "../src/testing/fake-routes.ts";
import * as testing from "../src/testing.ts";

// Everything exported from `@artisanxl/trendyol-api/testing` ships in the published package, so it is
// scanned here for personal data. Keys that could carry buyer, store or seller details must hold only the
// sanitizer's placeholders; every string is also checked for e-mail, phone, IBAN and real-URL shapes.

const PERSONAL_KEY =
  /customer|firstName|lastName|fullName|email|phone|gsm|address|identity|tckn|taxNumber|taxOffice|district|city|neighborhood|postalCode|postCode|^note$|acceptDetail|storeName|company|iban|bank|account|executor|displayName|collectionPoint|^title$|^sector$/i;
// Keys whose name matches above but which are ids/flags/types, not personal text.
const NOT_PERSONAL_KEY = /^(customerId|\w*(Id|Type|Code)|addressType|deliveryAddressType)$/;
const PLACEHOLDER = new Set<unknown>(["X", 0, null, "", false, true]);

interface Finding {
  path: string;
  value: unknown;
}

function scan(value: unknown, path: string, out: Finding[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => {
      scan(item, `${path}[${i}]`, out);
    });
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      const here = `${path}.${key}`;
      const isLeaf = item === null || typeof item !== "object";
      if (
        isLeaf &&
        PERSONAL_KEY.test(key) &&
        !NOT_PERSONAL_KEY.test(key) &&
        !PLACEHOLDER.has(item)
      ) {
        out.push({ path: here, value: item });
      }
      scan(item, here, out);
    }
    return;
  }
  if (typeof value === "string") {
    const looksPersonal =
      /[^\s@]+@[^\s@]+\.[^\s@]+/.test(value) || // e-mail
      /\bTR\d{2}[\s\d]{20,}/i.test(value) || // IBAN
      /(?:\+90|\b0)\s?5\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b/.test(value) || // TR mobile
      (/^https?:\/\//.test(value) && !value.startsWith("https://example.invalid/"));
    if (looksPersonal) out.push({ path, value });
  }
}

describe("@artisanxl/trendyol-api/testing", () => {
  const {
    createRecordingFetch,
    createVirtualClock,
    createFakeTrendyol,
    jsonResponse,
    status,
    rateLimited,
    stageError,
    networkError,
    hang,
    hangBody,
    delay,
    ...captures
  } = testing;
  const exported = Object.entries(captures);

  it("exports the documented captures, all non-empty", () => {
    expect(typeof createRecordingFetch).toBe("function");
    expect(typeof createVirtualClock).toBe("function");
    for (const helper of [
      createFakeTrendyol,
      jsonResponse,
      status,
      rateLimited,
      stageError,
      networkError,
      hang,
      hangBody,
      delay,
    ]) {
      expect(typeof helper).toBe("function");
    }
    expect(Object.keys(captures).sort()).toEqual([
      "batchResultCaptures",
      "buyboxCaptures",
      "cargoInvoiceCaptures",
      "claimCaptures",
      "claimItemAuditCaptures",
      "commonLabelCaptures",
      "financeByPaymentOrderCaptures",
      "financeCaptures",
      "orderStreamCaptures",
      "paymentOrderCaptures",
      "stageTestOrderCaptures",
    ]);
    for (const [name, capture] of exported) {
      expect(Object.keys(capture as object).length, name).toBeGreaterThan(0);
    }
  });

  it.each(exported)("%s contains no buyer, store or seller personal data", (name, capture) => {
    const findings: Finding[] = [];
    scan(capture, name, findings);
    expect(findings).toEqual([]);
  });

  // The fake Trendyol serves (and so ships) every capture it routes, not only the exported ones. A
  // category's `displayName` is public catalogue text (for example "Saat"), not a person's name.
  it.each(Object.entries(CAPTURE_SOURCES))(
    "the fake's %s captures contain no personal data",
    (route, sources) => {
      const findings: Finding[] = [];
      scan(sources, route, findings);
      const isCategoryName = (f: Finding) =>
        route === "GET /product/categories/{categoryId}/attributes" &&
        /^[^.]*\[\d+\]\.pages\[\d+\]\.displayName$/.test(f.path.slice(route.length));
      expect(findings.filter((f) => !isCategoryName(f))).toEqual([]);
    },
  );

  it("the guard itself catches personal data", () => {
    const findings: Finding[] = [];
    scan({ customerFirstName: "Ayşe", note: "x", a: [{ phone: "0532 123 45 67" }] }, "t", findings);
    scan({ memo: "a@b.com", link: "https://shop.trendyol.com/x" }, "t", findings);
    expect(findings.map((f) => f.path)).toEqual([
      "t.customerFirstName",
      "t.note",
      "t.a[0].phone",
      "t.a[0].phone",
      "t.memo",
      "t.link",
    ]);
  });
});
