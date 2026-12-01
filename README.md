# @artisanxl/trendyol-api

[![npm](https://img.shields.io/npm/v/@artisanxl/trendyol-api)](https://www.npmjs.com/package/@artisanxl/trendyol-api)
[![CI](https://github.com/ArtisanXL/trendyol-api/actions/workflows/ci.yml/badge.svg)](https://github.com/ArtisanXL/trendyol-api/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Typed TypeScript client for the [Trendyol marketplace seller API](https://developers.trendyol.com).
Built on the platform `fetch` with [`zod`](https://zod.dev) (`zod/mini`) as its only runtime
dependency, ESM only.

> **Status: pre-1.0.** The core client (authentication, retries, pacing, errors, timeouts) and
> validated read-only access to products, order packages, claims and finance records are in place.
> Anything else can be called with `client.request()`. Minor versions may contain breaking changes
> before 1.0.

## Install

```bash
pnpm add @artisanxl/trendyol-api
```

Requires Node.js 22 or newer.

## Usage

```ts
import { TrendyolClient } from "@artisanxl/trendyol-api";

const client = new TrendyolClient({
  sellerId: process.env.TRENDYOL_SELLER_ID!,
  apiKey: process.env.TRENDYOL_API_KEY!,
  apiSecret: process.env.TRENDYOL_API_SECRET!,
  integratorName: "MyCompany", // sent as `User-Agent: {sellerId} - MyCompany`
});

const products = await client.get(`/product/sellers/${client.sellerId}/products`, {
  query: { page: 0, size: 50 },
});
```

### Product reads

`client.products` reads the V2 product listings. Responses are validated, unknown fields are
dropped, and a body that does not match the expected shape throws `TrendyolMalformedResponseError`.

```ts
const page = await client.products.getApproved({ page: 0, size: 100 });

// Walk the whole catalogue. Past 10,000 items Trendyol requires `nextPageToken`;
// the iterator handles that and reports a cursor you can store to resume later.
for await (const { page, nextCursor } of client.products.iterateApproved()) {
  for (const content of page.content) {
    // content.variants[].barcode, .price.salePrice, ...
  }
  await saveCheckpoint(nextCursor);
}

// Resume later from a stored cursor.
client.products.iterateApproved({ start: savedCursor });
```

| Method                                                              | Endpoint                                |
| ------------------------------------------------------------------- | --------------------------------------- |
| `getApproved` / `iterateApproved`                                   | `products/approved`                     |
| `getUnapproved` / `iterateUnapproved`                               | `products/unapproved`                   |
| `getApprovedInventoryAndPrice` / `iterateApprovedInventoryAndPrice` | `products/approved/inventory-and-price` |
| `getBase(barcode)`                                                  | `product/{barcode}`                     |

The maximum page size is 100. Iterators fail rather than silently lose data when Trendyol returns
an empty page that `totalPages` contradicts, a smaller page size than requested, a missing or
repeated page token, or more than `maxPages` (default 5000) pages.

### Orders, claims and finance

Every read below is a `GET`, validated, and drops customer personal data (names, e-mail, phone,
addresses, identity and tax numbers) because those fields are not part of the returned types.
Statuses are plain strings: Trendyol sends statuses its documentation does not list.

```ts
// Order packages by last modification. Window of at most 14 days, no older than 85 days.
// Calls are spaced 5 seconds apart. The paged v2 order endpoint (10,000 record cap) is not offered.
for await (const { page, nextCursor } of client.orders.iteratePackagesStream({
  lastModifiedStartDate: from,
  lastModifiedEndDate: to,
  packageItemStatuses: ["Created", "Shipped"], // optional; without it cancelled packages are included too
})) {
  for (const pkg of page.content) {
    // pkg.lines[].discountDetails lists every unit with its own lineItemId
  }
}

// Claims. Trendyol's docs disagree on whether the dates mean creation or modification,
// so also scan by claimItemStatus.
client.claims.iterateClaims({ startDate, endDate });
client.claims.iterateClaims({ claimItemStatus: "WaitingInAction" });

// Accounting. Window of at most 15 days.
client.finance.iterateSettlements({ transactionType: "Sale", startDate, endDate });
client.finance.iterateOtherFinancials({ transactionType: "DeductionInvoices", startDate, endDate });

// Cargo invoice lines: no window. The invoice id is the `id` of the "Kargo Fatura" row
// of DeductionInvoices. Items arrive a few days after the shipment, so re-read recent invoices.
client.finance.iterateCargoInvoiceItems(invoiceId);
```

| Method                                        | Endpoint                                   | Window  | Page size |
| --------------------------------------------- | ------------------------------------------ | ------- | --------- |
| `orders.getPackagesStream` / `iterate...`     | `order/.../orders/stream` (cursor)         | 14 days | 1 to 200  |
| `claims.getClaims` / `iterateClaims`          | `order/.../claims`                         | none    | 1 to 200  |
| `finance.getSettlements` / `iterate...`       | `finance/che/.../settlements`              | 15 days | 500, 1000 |
| `finance.getOtherFinancials` / `iterate...`   | `finance/che/.../otherfinancials`          | 15 days | 500, 1000 |
| `finance.getCargoInvoiceItems` / `iterate...` | `finance/che/.../cargo-invoice/{id}/items` | none    | 1 to 1000 |

Windows are rejected before any request when they reach back more than 85 days, the furthest
Trendyol serves. A stored stream `nextCursor` only resumes with the same query.

Trendyol quirks worth knowing: `orderDate` is Istanbul wall-clock time encoded as UTC, three hours
ahead of the real instant (`orderDateToUtc` corrects it), while `packageHistories[].createdDate` is
true UTC. Money fields on a line are per unit. A package returned after delivery stays `Delivered`;
only claims show the return.

### Catalog reference data

`client.catalog` reads the reference data needed to create products: brands, categories, category
attributes and cargo providers. All are `GET`s and public data.

| Method                                            | Endpoint                                         | Notes                                        |
| ------------------------------------------------- | ------------------------------------------------ | -------------------------------------------- |
| `getBrands` / `iterateBrands`                     | `product/brands`                                 | `size` 1 to 2000, no total, short page = end |
| `getBrandsByName(name)`                           | `product/brands/by-name`                         | at most 20 matches                           |
| `getCategoryTree({ name })`                       | `product/product-categories`                     | recursive `subCategories`, about 275 KB      |
| `getCategoryAttributes(categoryId, { required })` | `product/categories/{id}/attributes`             |                                              |
| `getCategoryAttributeValues` / `iterate...`       | `product/categories/{id}/attributes/{id}/values` | `size` 1 to 1000, `totalPages` given         |
| `getCargoProviders()`                             | `product/lookup/cargo-providers`                 |                                              |

The `storefrontCode` and `acceptLanguage` options (headers `storefrontcode` and `Accept-Language`)
select another storefront and language; the Turkish storefront always answers in Turkish.

```ts
const providers = await client.catalog.getCargoProviders();
const tree = await client.catalog.getCategoryTree({ name: "Saat" });
for await (const { page } of client.catalog.iterateCategoryAttributeValues(387, 15)) {
  console.log(page.content);
}
```

The brand list is alphabetical and holds well over a million brands, so `iterateBrands` is bounded by
`maxPages` (default 5000); raise it, or search with `getBrandsByName`, for a deliberate full walk.
Trendyol ignores brand sizes below 1000 and answers `brands: null` past the end.

### Rate limits

Every endpoint is paced to Trendyol's 50 requests per 10 seconds (the order stream additionally waits 5 seconds between calls). A `429` is retried up to
`maxRetries` times, waiting for `Retry-After` when present and using exponential backoff with
jitter otherwise (capped at 30 seconds). When retries run out, `TrendyolRateLimitError` is thrown.

### Options

| Option                   | Default                                  | Description                                                 |
| ------------------------ | ---------------------------------------- | ----------------------------------------------------------- |
| `sellerId`               | required                                 | Your numeric Trendyol seller (supplier) ID, 1 to 12 digits. |
| `apiKey`                 | required                                 | API key from the Trendyol seller panel.                     |
| `apiSecret`              | required                                 | API secret from the Trendyol seller panel.                  |
| `integratorName`         | `SelfIntegration`                        | Integrator name used in the `User-Agent`.                   |
| `baseUrl`                | `https://apigw.trendyol.com/integration` | Override for proxies or test environments.                  |
| `timeoutMs`              | `30000`                                  | Per-attempt timeout, including reading the body.            |
| `maxRetries`             | `4`                                      | How often a `429` is retried.                               |
| `maxResponseBytes`       | `20000000`                               | Larger responses are refused.                               |
| `rateLimit`              | `{ limit: 50, windowMs: 10000 }`         | Per-endpoint pacing; `false` disables it.                   |
| `fetch`                  | `globalThis.fetch`                       | Custom `fetch` implementation.                              |
| `sleep`, `random`, `now` | real timers                              | Injectable for deterministic tests.                         |

Redirects are never followed, so credentials cannot be sent to another host.

### Errors

Every error extends `TrendyolError` and carries a stable `code`.

| Class                            | `code`               | When                                                                 |
| -------------------------------- | -------------------- | -------------------------------------------------------------------- |
| `TrendyolConfigError`            | `invalid_config`     | Unusable client options.                                             |
| `TrendyolRequestError`           | `invalid_request`    | Bad paging or date-window input, rejected before any request.        |
| `TrendyolApiError`               | `http_error`         | Any other non-2xx status. Exposes `status`, `method`, `url`, `body`. |
| `TrendyolUnauthorizedError`      | `unauthorized`       | HTTP 401: wrong API key or secret.                                   |
| `TrendyolForbiddenError`         | `forbidden`          | HTTP 403: IP or `User-Agent` rejected, or no access.                 |
| `TrendyolRateLimitError`         | `rate_limited`       | HTTP 429 after all retries.                                          |
| `TrendyolTimeoutError`           | `timeout`            | The attempt exceeded `timeoutMs`.                                    |
| `TrendyolNetworkError`           | `network`            | No complete response; the original error is in `cause`.              |
| `TrendyolRedirectError`          | `redirect`           | A 3xx response.                                                      |
| `TrendyolResponseTooLargeError`  | `response_too_large` | The body passed `maxResponseBytes`.                                  |
| `TrendyolMalformedResponseError` | `malformed_response` | A 2xx body that failed validation.                                   |

The 401, 403 and 429 classes extend `TrendyolApiError`. Aborting through your own `AbortSignal`
rejects with the signal's reason unchanged.

## Development

```bash
pnpm install
pnpm verify   # typecheck, lint, test, build
```

Test fixtures under `test/fixtures/live` are sanitized captures of real responses. To refresh them
(read-only `GET`s, run by hand, never in CI):

```bash
node scripts/capture-fixtures.mjs --out test/fixtures/live --keys-file /path/to/keys
pnpm format
```

The keys file holds `SUPPLIER_ID`, `API_KEY` and `API_SECRET` lines (or use the `TRENDYOL_*`
environment variables). Credentials are never printed.

See [CONTRIBUTING.md](CONTRIBUTING.md). Release notes live in [CHANGELOG.md](CHANGELOG.md) and
GitHub Releases, both generated automatically from Conventional Commits.

## License

[MIT](LICENSE)

This is an unofficial community project and is not affiliated with Trendyol.
