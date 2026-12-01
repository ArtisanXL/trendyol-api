# @artisanxl/trendyol-api

[![npm](https://img.shields.io/npm/v/@artisanxl/trendyol-api)](https://www.npmjs.com/package/@artisanxl/trendyol-api)
[![CI](https://github.com/ArtisanXL/trendyol-api/actions/workflows/ci.yml/badge.svg)](https://github.com/ArtisanXL/trendyol-api/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Typed TypeScript client for the [Trendyol marketplace seller API](https://developers.trendyol.com).
Zero runtime dependencies, built on the platform `fetch`, ESM only.

> **Status: pre-1.0.** The core client (authentication, requests, errors, timeouts) is in place.
> Typed resource helpers (products, orders, ...) are being added; until then, call any endpoint
> with `client.request()`. Minor versions may contain breaking changes before 1.0.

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

### Options

| Option           | Default                                  | Description                                |
| ---------------- | ---------------------------------------- | ------------------------------------------ |
| `sellerId`       | required                                 | Your Trendyol seller (supplier) ID.        |
| `apiKey`         | required                                 | API key from the Trendyol seller panel.    |
| `apiSecret`      | required                                 | API secret from the Trendyol seller panel. |
| `integratorName` | `SelfIntegration`                        | Integrator name used in the `User-Agent`.  |
| `baseUrl`        | `https://apigw.trendyol.com/integration` | Override for proxies or test environments. |
| `timeoutMs`      | `30000`                                  | Per-request timeout.                       |
| `fetch`          | `globalThis.fetch`                       | Custom `fetch` implementation.             |

### Errors

Every error extends `TrendyolError`.

- `TrendyolApiError`: the API answered with a non-2xx status. Exposes `status`, `method`, `url` and
  the parsed response `body`.
- `TrendyolTimeoutError`: the request exceeded `timeoutMs`.

Aborting through your own `AbortSignal` rejects with the signal's reason unchanged.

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
