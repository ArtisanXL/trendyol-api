// Read-only capture of live Trendyol responses into sanitized test fixtures.
//
// What it does: sends GET requests only (nothing is written to Trendyol), keeps raw responses in
// memory, pseudonymizes every id consistently across all sources, blanks personal and store fields, shifts
// timestamps by 104 weeks, refuses to write if an original id or the supplier id survives, and writes one
// TypeScript fixture module per source. //
// Run by a human, never in CI:
//   node scripts/capture-fixtures.mjs --out test/fixtures/live \
//     [--keys-file /path/to/keys] [--days 85] [--only orders,claims,finance,cargoInvoices]
//   pnpm format
//
// Credentials: TRENDYOL_SUPPLIER_ID / TRENDYOL_API_KEY / TRENDYOL_API_SECRET from the environment, or a
// --keys-file of KEY=VALUE lines (SUPPLIER_ID, APP_KEY / API_KEY, APP_SECRET / API_SECRET). They are never
// printed. Any store's keys work; the fixture files are then that store's sanitized data.
//
// Adding an endpoint: append an entry to SOURCES. `paging` is "cursor" (hasMore/nextCursor) or "page"
// (page/totalPages); `windowDays` splits the capture period into windows and `params(start, end)` builds the
// query for one window; `variants` repeats a source per value (e.g. transactionType); `childrenOf` fetches one
// sub-resource per parent row instead of windows. New id-like fields must be added to ID_KEYS, and new personal
// fields must match PERSONAL_KEY, or the leak check below stops the write.
// Reference data and single reads: `static: true` captures one query (per variant) without date windows, stored
// as a one-element array of { params, pages } like a windowed source; `paging: "none"` makes exactly one request
// per query; `maxPages` caps the pages kept per query (reference lists can be huge). `childrenOf` parents are
// captured automatically but only written when named in --only, so a child run never overwrites the parent file.
// `childrenOf.withParent: true` passes the parent's capture entry as a third argument to `select` and `parentId`,
// and `parentId` may return an object of path variables (e.g. { cityId, parentId }) for two-level resources.
// `reference: true` marks public reference data (e.g. country, city and district lists): location-name keys are
// not blanked and ids are kept verbatim for that source only; address, phone and e-mail style keys still are.
// `--shape` prints only key paths, value types and counts (never values) for the selected sources and writes nothing;
// use it to see which keys a new endpoint returns before deciding what to blank.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DAY = 86400000;

/** Each source becomes `<file>` exporting `<exportName>`. */
const SOURCES = [
  {
    name: "orders",
    file: "orders-stream.ts",
    exportName: "orderStreamWindows",
    path: "/integration/order/sellers/{sid}/orders/stream",
    paging: "cursor",
    windowDays: 14,
    paceMs: 5000,
    params: (start, end) => ({ lastModifiedStartDate: start, lastModifiedEndDate: end, size: 200 }),
  },
  {
    name: "claims",
    file: "claims.ts",
    exportName: "claimWindows",
    path: "/integration/order/sellers/{sid}/claims",
    paging: "page",
    windowDays: 14,
    paceMs: 1500,
    params: (start, end) => ({ startDate: start, endDate: end, size: 200 }),
  },
  {
    name: "finance",
    file: "finance.ts",
    exportName: "financeWindows",
    path: "/integration/finance/che/sellers/{sid}/{variantPath}",
    paging: "page",
    windowDays: 15,
    paceMs: 1200,
    variants: [
      { key: "Sale", variantPath: "settlements" },
      { key: "Return", variantPath: "settlements" },
      { key: "DeductionInvoices", variantPath: "otherfinancials" },
      { key: "Stoppage", variantPath: "otherfinancials" },
      { key: "PaymentOrder", variantPath: "otherfinancials" },
    ],
    params: (start, end, variant) => ({
      transactionType: variant.key,
      startDate: start,
      endDate: end,
      size: 500,
    }),
  },
  {
    name: "cargoInvoices",
    file: "cargo-invoices.ts",
    exportName: "cargoInvoiceItemPages",
    path: "/integration/finance/che/sellers/{sid}/cargo-invoice/{parentId}/items",
    paging: "page",
    paceMs: 1200,
    childrenOf: {
      source: "finance",
      variant: "DeductionInvoices",
      select: (row) => row.transactionType === "Kargo Fatura",
      parentId: (row) => row.id,
    },
    params: () => ({ size: 500 }),
  },
  {
    name: "paymentOrders",
    file: "payment-orders.ts",
    exportName: "paymentOrderPages",
    path: "/integration/finance/che/sellers/{sid}/payment-order",
    static: true,
    paging: "page",
    maxPages: 5,
    paceMs: 1500,
    params: () => ({ size: 10 }),
  },
  {
    name: "financeByPaymentOrder",
    file: "finance-by-payment-order.ts",
    exportName: "financeByPaymentOrderPages",
    path: "/integration/finance/che/sellers/{sid}/{variantPath}",
    paging: "page",
    maxPages: 3,
    paceMs: 1200,
    childrenOf: {
      source: "paymentOrders",
      select: (_row, i) => i < 3,
      parentId: (row) => row.id,
      variants: [
        { key: "Sale", variantPath: "settlements" },
        { key: "DeductionInvoices", variantPath: "otherfinancials" },
        { key: "PlatformServiceFee", variantPath: "otherfinancials" },
      ],
    },
    params: (_start, _end, variant, parentId) => ({
      ...(variant.key === "PlatformServiceFee"
        ? { transactionType: "DeductionInvoices", transactionSubType: variant.key }
        : { transactionType: variant.key }),
      paymentOrderId: parentId,
      size: 500,
    }),
  },
  {
    name: "claimIssueReasons",
    file: "claim-issue-reasons.ts",
    exportName: "claimIssueReasonCaptures",
    path: "/integration/order/claim-issue-reasons",
    paging: "none",
    static: true,
    plain: true,
    paceMs: 1200,
    params: () => ({}),
  },
  {
    name: "claimItemAudits",
    file: "claim-item-audits.ts",
    exportName: "claimItemAuditCaptures",
    path: "/integration/order/sellers/{sid}/claims/items/{parentId}/audit",
    paging: "none",
    paceMs: 1200,
    childrenOf: {
      source: "claims",
      select: (row) => (row.items ?? []).some((l) => (l.claimItems ?? []).length > 0),
      parentId: (row) => row.items.flatMap((l) => l.claimItems)[0].id,
      limit: 10,
    },
    params: () => ({}),
  },
  {
    name: "compensationTickets",
    file: "compensation-tickets.ts",
    exportName: "compensationTicketWindows",
    path: "/integration/tex/compensation/sellers/{sid}/tickets",
    paging: "page",
    windowDays: 14,
    paceMs: 1200,
    params: (start, end) => ({ startDate: start, endDate: end, size: 200 }),
  },
  {
    name: "sellerAddresses",
    file: "seller-addresses.ts",
    exportName: "sellerAddressCaptures",
    path: "/integration/sellers/{sid}/addresses",
    static: true,
    paging: "none",
    paceMs: 1200,
    params: () => ({}),
  },
  {
    name: "webhooks",
    file: "seller-webhooks.ts",
    exportName: "webhookCaptures",
    path: "/integration/webhook/sellers/{sid}/webhooks",
    static: true,
    paging: "none",
    paceMs: 1200,
    params: () => ({}),
  },
  {
    name: "countries",
    file: "location-countries.ts",
    exportName: "countryCaptures",
    path: "/integration/member/countries",
    static: true,
    reference: true,
    paging: "none",
    paceMs: 1200,
    params: () => ({}),
  },
  {
    name: "trCities",
    file: "location-tr-cities.ts",
    exportName: "turkeyCityCaptures",
    path: "/integration/member/countries/domestic/TR/cities",
    static: true,
    reference: true,
    paging: "none",
    paceMs: 1200,
    params: () => ({}),
  },
  {
    name: "trDistricts",
    file: "location-tr-districts.ts",
    exportName: "turkeyDistrictCaptures",
    path: "/integration/member/countries/domestic/TR/cities/{parentId}/districts",
    reference: true,
    paging: "none",
    paceMs: 1200,
    childrenOf: { source: "trCities", select: (_row, i) => i === 0, parentId: (row) => row.id },
    params: () => ({}),
  },
  {
    name: "trNeighborhoods",
    file: "location-tr-neighborhoods.ts",
    exportName: "turkeyNeighborhoodCaptures",
    path: "/integration/member/countries/domestic/TR/cities/{cityId}/districts/{parentId}/neighborhoods",
    reference: true,
    paging: "none",
    paceMs: 1200,
    childrenOf: {
      source: "trDistricts",
      withParent: true,
      select: (_row, i) => i === 0,
      parentId: (row, _i, entry) => ({ cityId: entry.parentId, parentId: row.id }),
    },
    params: () => ({}),
  },
  {
    name: "azCities",
    file: "location-az-cities.ts",
    exportName: "azerbaijanCityCaptures",
    path: "/integration/member/countries/domestic/AZ/cities",
    static: true,
    reference: true,
    paging: "none",
    paceMs: 1200,
    params: () => ({}),
  },
  {
    name: "countryCities",
    file: "location-country-cities.ts",
    exportName: "countryCityCaptures",
    path: "/integration/member/countries/{code}/cities",
    static: true,
    reference: true,
    paging: "none",
    paceMs: 1200,
    variants: [{ key: "AE", code: "AE" }],
    params: () => ({}),
  },
  {
    name: "countryDistricts",
    file: "location-country-districts.ts",
    exportName: "countryDistrictCaptures",
    path: "/integration/member/countries/AE/cities/{parentId}/districts",
    reference: true,
    paging: "none",
    paceMs: 1200,
    childrenOf: {
      source: "countryCities",
      variant: "AE",
      select: (_row, i) => i === 0,
      parentId: (row) => row.id,
    },
    params: () => ({}),
  },
  {
    name: "azDistricts",
    file: "location-az-districts.ts",
    exportName: "azerbaijanDistrictCaptures",
    path: "/integration/member/countries/domestic/AZ/cities/{parentId}/districts",
    reference: true,
    paging: "none",
    paceMs: 1200,
    childrenOf: { source: "azCities", select: (_row, i) => i === 0, parentId: (row) => row.id },
    params: () => ({}),
  },
];

// ---- arguments and credentials ----
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(" ")
    .split("--")
    .filter(Boolean)
    .map((a) => {
      const [k, ...v] = a.trim().split(/\s+/);
      return [k, v.join(" ")];
    }),
);
if (!args.out) throw new Error("--out <fixtures dir> is required");
const days = Number(args.days ?? 85);
const requested = args.only ? new Set(args.only.split(",")) : null;
const only = requested && new Set(requested);
// A child source needs its parent captured in the same run, so parents join the run automatically.
for (let grown = true; only && grown; ) {
  grown = false;
  for (const source of SOURCES) {
    const parent = source.childrenOf?.source;
    if (only.has(source.name) && parent && !only.has(parent)) {
      only.add(parent);
      grown = true;
    }
  }
}

const fileKeys = {};
if (args["keys-file"]) {
  for (const line of readFileSync(args["keys-file"], "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m) fileKeys[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const env = process.env;
const sid = env.TRENDYOL_SUPPLIER_ID ?? fileKeys.SUPPLIER_ID;
const apiKey = env.TRENDYOL_API_KEY ?? fileKeys.API_KEY ?? fileKeys.APP_KEY;
const apiSecret = env.TRENDYOL_API_SECRET ?? fileKeys.API_SECRET ?? fileKeys.APP_SECRET;
if (!sid || !apiKey || !apiSecret)
  throw new Error("missing Trendyol credentials (env or --keys-file)");

const BASE = "https://apigw.trendyol.com";
const headers = {
  Authorization: `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString("base64")}`,
  "User-Agent": `${sid} - SelfIntegration`,
  Accept: "application/json",
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const redact = (s) => s.replaceAll(sid, "<sid>");

async function get(path, params, paceMs) {
  await sleep(paceMs);
  const res = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`, { headers });
  if (res.status !== 200) throw new Error(`${res.status} ${redact(path)}`);
  return res.json();
}

/** All pages of one query; the cursor or page number is added to the params. */
async function fetchPages(source, path, params) {
  const pages = [];
  const limit = source.maxPages ?? 50;
  for (let i = 0; i < limit; i++) {
    let query = params;
    if (source.paging === "cursor" && i > 0)
      query = { ...params, nextCursor: pages[i - 1].nextCursor };
    if (source.paging === "page") query = { ...params, page: i };
    const body = await get(path, query, source.paceMs);
    pages.push(body);
    if (source.paging === "none") return pages;
    const more =
      source.paging === "cursor"
        ? body.hasMore && body.nextCursor
        : i + 1 < (body.totalPages ?? 0) && (body.content?.length ?? 0) > 0;
    if (!more) return pages;
  }
  if (source.maxPages) return pages;
  throw new Error(`more than 50 pages for ${redact(path)}`);
}

// ---- capture (raw, in memory) ----
const end = Date.now();
const raw = {};
for (const source of SOURCES) {
  if (only && !only.has(source.name)) continue;
  const fill = (template, extra = {}) =>
    Object.entries({ sid, ...extra }).reduce((p, [k, v]) => p.replaceAll(`{${k}}`, v), template);

  if (source.childrenOf) {
    const parent = raw[source.childrenOf.source];
    if (!parent)
      throw new Error(`${source.name} needs ${source.childrenOf.source} in the same run`);
    const windows = source.childrenOf.variant ? parent[source.childrenOf.variant] : parent;
    raw[source.name] = [];
    if (source.childrenOf.withParent) {
      const pairs = windows.flatMap((w) =>
        w.pages.flatMap((p) => (Array.isArray(p) ? p : (p.content ?? [])).map((row) => [row, w])),
      );
      for (const [i, [row, entry]] of pairs.entries()) {
        if (!source.childrenOf.select(row, i, entry)) continue;
        const vars = source.childrenOf.parentId(row, i, entry);
        const pages = await fetchPages(source, fill(source.path, vars), source.params());
        raw[source.name].push({ ...vars, pages });
      }
      continue;
    }
    const rows = windows.flatMap((w) =>
      w.pages.flatMap((p) => (Array.isArray(p) ? p : (p.content ?? []))),
    );
    for (const row of rows.filter(source.childrenOf.select).slice(0, source.childrenOf.limit)) {
      const parentId = source.childrenOf.parentId(row);
      // `childrenOf.variants` fetches the child once per variant; `params(…, variant, parentId)` builds the query.
      for (const variant of source.childrenOf.variants ?? [undefined]) {
        const params = source.params(undefined, undefined, variant, parentId);
        const pages = await fetchPages(source, fill(source.path, { parentId, ...variant }), params);
        raw[source.name].push({ parentId, ...(variant && { variant: variant.key }), pages });
      }
    }
    continue;
  }

  const captureWindows = async (variant) => {
    if (source.static) {
      const params = source.params(undefined, undefined, variant);
      return [{ params, pages: await fetchPages(source, fill(source.path, variant), params) }];
    }
    const windows = [];
    const count = Math.ceil(days / source.windowDays);
    for (let i = 0, wEnd = end; i < count; i++, wEnd -= source.windowDays * DAY) {
      const params = source.params(wEnd - source.windowDays * DAY + 1, wEnd, variant);
      windows.push({ params, pages: await fetchPages(source, fill(source.path, variant), params) });
    }
    return windows;
  };
  if (source.variants) {
    raw[source.name] = {};
    for (const variant of source.variants)
      raw[source.name][variant.key] = await captureWindows(variant);
  } else {
    raw[source.name] = await captureWindows();
  }
  console.error(`captured ${source.name}`);
}

// ---- shape (no values) ----
if (args.shape !== undefined) {
  const paths = new Map();
  const walk = (v, path) => {
    if (Array.isArray(v)) {
      for (const x of v) walk(x, `${path}[]`);
    } else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    } else {
      const entry = paths.get(path) ?? new Set();
      entry.add(v === null ? "null" : typeof v);
      paths.set(path, entry);
    }
  };
  for (const [name, data] of Object.entries(raw)) {
    walk(data, name);
    console.error(`${name}: ${JSON.stringify(data).length} bytes`);
  }
  for (const [path, types] of paths) console.error(`${path}: ${[...types].join("|")}`);
  process.exit(0);
}

// ---- sanitize ----
const SUPPLIER_KEYS = new Set(["supplierId", "merchantId", "sellerId", "storeId"]);
const ID_KEYS = new Set([
  "orderNumber",
  "shipmentPackageId",
  "id",
  "lineId",
  "lineItemId",
  "orderLineItemId",
  "claimId",
  "orderShipmentPackageId",
  "orderOutboundPackageId",
  "cargoTrackingNumber",
  "parcelUniqueId",
  "paymentOrderId",
  "shipmentNumber",
  "contentId",
  "productCode",
  "cargoSenderNumber",
  "invoiceNumber",
  "sellerOtpCode",
  "sellerOtp",
  "warehouseId",
  "barcode",
  "stockCode",
  "merchantSku",
  "sku",
  "commissionInvoiceSerialNumber",
  "receiptId",
  "originPackageIds",
  "customerId",
  "parentId",
  "timeSlotId",
  "claimItemId",
  "deliveryNumber",
  "itemCode",
]);
const NAME_KEYS = new Set(["productName", "itemName"]);
const LINK_KEYS = new Set(["cargoTrackingLink", "invoiceLink"]);
const PERSONAL_KEY =
  /customer|firstName|lastName|fullName|email|phone|gsm|address|identity|tckn|taxNumber|taxOffice|district|city|neighborhood|postalCode|^note$|acceptDetail|storeName|storeAddress|companyName|sellerCollectionPointDetails|iban|bank|account|executor|requestedBy/i;
// Seller-private extras: address parts the base pattern misses, and webhook callback URLs and credentials.
const PRIVATE_KEY =
  /^(postCode|zipCode|zip|stateCountyProvince|buildingNumber|shortAddress|contact\w*|authorizedPerson\w*|responsiblePerson\w*|managerName|title|url|callbackUrl|webhookUrl|username|password|apiKey|apiSecret|secret|token|accessToken|authToken|authorization|authenticationKey|credentials?)$/i;
// Keys that match PERSONAL_KEY only by name: the containers hold the ids and type flags worth keeping, whose
// private children (address lines, city, postal code) are still blanked on their own keys.
const SAFE_ADDRESS_KEY =
  /^(supplierAddresses|default(Shipment|Invoice|Returning)Address|addressType)$/;
// Reference sources keep public location names and codes; address, phone and e-mail style keys are still blanked.
const REFERENCE_PERSONAL_KEY = new RegExp(
  PERSONAL_KEY.source.replace("|district|city|neighborhood", ""),
  "i",
);
const SHIFT = 728 * DAY; // 104 weeks: keeps weekday, hour and the +3h orderDate encoding

const fakes = new Map();
const counters = { num: 0, str: 0, name: 0 };
function fakeId(v) {
  if (v === "" || v === null) return v;
  // Keyed by the string form so a number id and its string twin (lineItemId vs orderLineItemId) stay joined.
  const s = String(v);
  if (!fakes.has(s)) {
    const n = String(/^\d+$/.test(s) ? ++counters.num : ++counters.str);
    fakes.set(
      s,
      /^\d+$/.test(s)
        ? s.length > n.length + 1
          ? `9${n.padStart(s.length - 1, "0")}`
          : `9${n}`
        : `REF-${n.padStart(4, "0")}`,
    );
  }
  return typeof v === "number" ? Number(fakes.get(s)) : fakes.get(s);
}
const names = new Map();
function fakeName(v) {
  if (!names.has(v)) names.set(v, `Sample Product ${++counters.name}`);
  return names.get(v);
}
function blank(v) {
  if (v === null || v === undefined || typeof v === "boolean") return v;
  if (Array.isArray(v)) return v.map(blank);
  if (typeof v === "object")
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blank(x)]));
  return typeof v === "number" ? 0 : "X";
}
function scrubText(s) {
  let out = s.replaceAll(sid, "1111");
  for (const token of s.match(/\d{6,}/g) ?? []) {
    out = out.replaceAll(token, fakes.has(token) ? fakes.get(token) : "0".repeat(token.length));
  }
  return out;
}
function sanitize(v, key, reference = false) {
  if (v === null || v === undefined) return v;
  if (SUPPLIER_KEYS.has(key)) return typeof v === "number" ? 1111 : "1111";
  if (reference) {
    if (REFERENCE_PERSONAL_KEY.test(key ?? "")) return blank(v);
    if (Array.isArray(v)) return v.map((x) => sanitize(x, undefined, true));
    if (typeof v === "object")
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sanitize(x, k, true)]));
    return typeof v === "string" ? scrubText(v) : v;
  }
  if (
    !SAFE_ADDRESS_KEY.test(key ?? "") &&
    (PERSONAL_KEY.test(key ?? "") || PRIVATE_KEY.test(key ?? ""))
  )
    return blank(v);
  if (LINK_KEYS.has(key)) return v ? "https://example.invalid/redacted" : v;
  if (NAME_KEYS.has(key)) return fakeName(v);
  if (ID_KEYS.has(key)) return Array.isArray(v) ? v.map((x) => fakeId(x)) : fakeId(v);
  if (Array.isArray(v)) return v.map((x) => sanitize(x));
  if (typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sanitize(x, k)]));
  }
  if (typeof v === "number" && /date$/i.test(key ?? "") && v > 1e12) return v - SHIFT;
  if (typeof v === "string") return scrubText(v);
  return v;
}

// Two passes: the first registers every id, so free text in the second can reuse the same pseudonyms.
// `plain: true` sources are reference data (reason codes and the like): kept verbatim, only the supplier id is scrubbed.
// Source names are not field keys: sanitizing per source keeps names like "trDistricts" from matching PERSONAL_KEY.
const plainNames = new Set(SOURCES.filter((x) => x.plain).map((x) => x.name));
const referenceSources = new Set(SOURCES.filter((x) => x.reference).map((x) => x.name));
const sanitizeAll = (all) =>
  Object.fromEntries(
    Object.entries(all).map(([name, v]) => [
      name,
      plainNames.has(name)
        ? JSON.parse(JSON.stringify(v).replaceAll(sid, "1111"))
        : sanitize(v, undefined, referenceSources.has(name)),
    ]),
  );
sanitizeAll(raw);
const clean = sanitizeAll(raw);

// Leak check before anything is written.
const all = JSON.stringify(clean);
const leaks = [sid, ...[...fakes.keys()].filter((k) => k.length > 5)].filter((x) =>
  all.includes(`${x}`),
);
if (leaks.length) throw new Error(`sanitizer leak: ${leaks.length} original values remain`);
if (/@[a-z0-9-]+\.[a-z]/i.test(all)) throw new Error("sanitizer leak: e-mail-like value remains");

const header = `// Sanitized capture of live Trendyol responses (read-only GETs, captured ${new Date(end).toISOString().slice(0, 10)})
// by scripts/capture-fixtures.mjs. Kept exactly: response shape, field names, amounts, rates, VAT rates,
// desi, statuses, reason codes, the +3h encoding of orderDate, and every cross-reference between sources.
// Changed: ids, barcodes, stock codes and product names are pseudonymized consistently across files; the
// supplier id is 1111; personal and store fields are "X"/0; links are redacted; all timestamps are shifted back
// by exactly 104 weeks. Category names and amounts are real; no customer or store is identifiable.
`;
for (const source of SOURCES) {
  if (!(source.name in clean) || (requested && !requested.has(source.name))) continue;
  writeFileSync(
    join(args.out, source.file),
    `${header}export const ${source.exportName} = ${JSON.stringify(clean[source.name], null, 2)};\n`,
  );
  console.error(`wrote ${source.file}`);
}
