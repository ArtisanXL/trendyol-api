# @artisanxl/trendyol-api

[![npm](https://img.shields.io/npm/v/@artisanxl/trendyol-api)](https://www.npmjs.com/package/@artisanxl/trendyol-api)
[![CI](https://github.com/ArtisanXL/trendyol-api/actions/workflows/ci.yml/badge.svg)](https://github.com/ArtisanXL/trendyol-api/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Typed TypeScript client for the [Trendyol marketplace seller API](https://developers.trendyol.com).
Built on the platform `fetch` with [`zod`](https://zod.dev) (`zod/mini`) as its only runtime
dependency, ESM only.

> **Status: pre-1.0.** The core client (authentication, retries, pacing, errors, timeouts) and
> validated product reads are in place. More typed resources (orders, ...) are being added; until
> then, call any endpoint with `client.request()`. Minor versions may contain breaking changes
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

The maximum page size is 100. Iterators fail rather than silently lose data when Trendyol returns
an empty page that `totalPages` contradicts, a smaller page size than requested, a missing or
repeated page token, or more than `maxPages` (default 5000) pages.

### Rate limits

Every endpoint is paced to Trendyol's 50 requests per 10 seconds. A `429` is retried up to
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
| `TrendyolRequestError`           | `invalid_request`    | Bad paging input, rejected before any request.                       |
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

See [CONTRIBUTING.md](CONTRIBUTING.md). Release notes live in [CHANGELOG.md](CHANGELOG.md) and
GitHub Releases, both generated automatically from Conventional Commits.

## License

[MIT](LICENSE)

This is an unofficial community project and is not affiliated with Trendyol.
