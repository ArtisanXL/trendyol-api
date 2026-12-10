# @artisanxl/trendyol-api

[![npm](https://img.shields.io/npm/v/@artisanxl/trendyol-api)](https://www.npmjs.com/package/@artisanxl/trendyol-api)
[![CI](https://github.com/ArtisanXL/trendyol-api/actions/workflows/ci.yml/badge.svg)](https://github.com/ArtisanXL/trendyol-api/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Typed TypeScript client for the [Trendyol marketplace seller API](https://developers.trendyol.com).
Built on the platform `fetch` with [`zod`](https://zod.dev) (`zod/mini`) as its only runtime
dependency, ESM only.

> **Status: pre-1.0.** The core client (authentication, retries, pacing, errors, timeouts) and validated
> reads of products, order packages, claims, finance records, customer questions, catalog and seller
> reference data are in place. Write methods for products, orders, invoices, claims, questions and
> webhooks exist. They were written from Trendyol's docs and run against stage (2026-12-03 and 2026-12-07);
> some are still experimental (see "Writing data"). Stage-only test-order endpoints live in a separate `/stage` entry. Anything else can be
> called with `client.request()`. Minor versions may contain breaking changes before 1.0.

## Install

```bash
pnpm add @artisanxl/trendyol-api
```

Requires Node.js 22 or newer.

Three entry points: `@artisanxl/trendyol-api` (the client), `@artisanxl/trendyol-api/stage` (test-order
endpoints, see "Stage test orders") and `@artisanxl/trendyol-api/testing` (a fake Trendyol, a virtual clock and
sanitized captures for your own tests, see "Testing").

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

| Option                   | Default                          | Description                                                                |
| ------------------------ | -------------------------------- | -------------------------------------------------------------------------- |
| `sellerId`               | required                         | Your numeric Trendyol seller (supplier) ID, 1 to 12 digits.                |
| `apiKey`                 | required                         | API key from the Trendyol seller panel.                                    |
| `apiSecret`              | required                         | API secret from the Trendyol seller panel.                                 |
| `integratorName`         | `SelfIntegration`                | Integrator name used in the `User-Agent`.                                  |
| `baseUrl`                | `DEFAULT_BASE_URL` (production)  | Absolute `http(s)` URL; see "Environments" below.                          |
| `timeoutMs`              | `30000`                          | Per-attempt timeout, including reading the body.                           |
| `maxRetries`             | `4`                              | How often a `429` is retried.                                              |
| `maxResponseBytes`       | `20000000`                       | Larger responses are refused.                                              |
| `rateLimit`              | `{ limit: 50, windowMs: 10000 }` | Per-endpoint pacing; `false` disables all pacing, group pacing included.   |
| `pacing`                 | `{ tier: "50k" }`                | Service-group pacing: `tier`, `groups` (see "Rate limits and retries").    |
| `maxLookbackDays`        | `85`                             | How far back `startDate` may reach in stream, claim and finance windows.   |
| `onForgivenField`        | none                             | Called per forgiven value; see "Observing forgiven values".                |
| `headers`                | none                             | Default headers; cannot set `Authorization`, `User-Agent`, `Content-Type`. |
| `fetch`                  | `globalThis.fetch`               | Custom `fetch` implementation.                                             |
| `clock`                  | real clock                       | Time, sleeps, timeouts; `createVirtualClock()` from `./testing`.           |
| `sleep`, `random`, `now` | real timers                      | Injectable for deterministic tests. `clock` excludes `sleep` and `now`.    |

Redirects are never followed, so credentials cannot be sent to another host.

### Environments

`DEFAULT_BASE_URL` (`https://apigw.trendyol.com/integration`, production) is the default; `STAGE_BASE_URL`
(`https://stageapigw.trendyol.com/integration`) points at Trendyol's stage environment. Any other absolute
`http:` or `https:` URL works too, such as a forwarder or `http://localhost:8080`. The constructor throws
`TrendyolConfigError` for a `baseUrl` that is not one, or that contains credentials, a query string or a
fragment (ADR-0001).

```ts
import { DEFAULT_BASE_URL, STAGE_BASE_URL, TrendyolClient } from "@artisanxl/trendyol-api";

const baseUrl = process.env.TRENDYOL_STAGE === "1" ? STAGE_BASE_URL : DEFAULT_BASE_URL;
const client = new TrendyolClient({ sellerId, apiKey, apiSecret, baseUrl });
```

### Public surface

Each entry exports only what you need to build a valid request or read a response: the client, its errors,
the input limits it enforces (`*_MAX_LENGTH`, `*_MAX_SIZE`, `*_MAX_ITEMS`, ...), the window limits, the
documented code lists, the base URLs, `ENDPOINT_PACING`, `orderDateToUtc` and `writeOutcome`, plus the types of their
signatures. Everything else, such as option defaults, the pacing tables and the `*Api` classes as values, is
internal and may change in a minor release. Reach the API groups through `client.orders`, `client.products`
and the rest; their classes are exported as types only. `CallOptions` is the per-call options type
(`signal`, `retry`). `WriteOptions`, `WriteCallOptions` and `ProductWriteOptions` are deprecated aliases of it
and will be removed in 0.7.0. The rule is in [ADR-0012](docs/adr/0012-deliberate-public-surface.md);
`test/index.exports.test.ts` holds the full list.

### Rate limits and retries

Pacing. A call with no service group is paced to 50 requests per 10 seconds per endpoint (the order stream
additionally waits 5 seconds between calls); the client marks those calls with `pacing: ENDPOINT_PACING`, so
the choice is visible in the code. A call that belongs to one of Trendyol's service groups (the product,
order, claim and Q&A writes with a documented limit, plus batch results, update audits and the Q&A reads) is
paced per group instead, in requests per minute, using the 50k listing tier unless you pass
`pacing: { tier }` or `pacing: { groups: { "product-write": { limit: 100 } } }` (`false` turns one group
off). The `windowMs` of an override defaults to the group's own window: one minute, or 10 seconds for
`webhooks`. The six webhook methods share a group of our own, `webhooks`, at 50 per 10 seconds. Group names
are typed (`PacingGroup`); an unknown name throws `TrendyolConfigError`, in `pacing.groups` at construction
and in a call's `pacing` at request time, even with `rateLimit: false`. The group table is in
`docs/endpoints.md` (ADR-0007). `rateLimit: false` disables all pacing.

Behaviour change (#46): a `webhooks` override without `windowMs` now uses 10 seconds, where it used to fall
back to one minute. Pass `windowMs: 60_000` to keep the old window.

Retries. A `429` is retried up to `maxRetries` times, waiting `Retry-After` seconds when it is a whole
number and using exponential backoff with jitter otherwise. Either wait is capped at 30 seconds. When
retries run out, `TrendyolRateLimitError` is thrown. Nothing else is retried.

Writes (anything but `GET`, the buybox `POST` included) follow ADR-0002: `{ retry: false }` on a call turns
off even the `429` retry. A timeout or network failure on a write sets `outcomeUnknown: true` on the error,
because the server may already have applied it. A 5xx does not set the flag, but it proves nothing either
(stage answers 500 to some validation failures, and a split can succeed behind a 5xx). After either, read the
resource back before sending again; creates and splits are not safe to repeat blindly. A write Trendyol
answered with a 2xx is an accepted write: when its answer cannot be read, the error carries
`writeAccepted: true` and the write must never be sent again (see "Accepted writes"). `writeOutcome(error)`
folds these rules into one answer (see "Errors").

### Errors

Every error extends `TrendyolError` and carries a stable `code`.

| Class                            | `code`               | When                                                                                               |
| -------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------- |
| `TrendyolConfigError`            | `invalid_config`     | Unusable client options.                                                                           |
| `TrendyolRequestError`           | `invalid_request`    | Bad paging or date-window input, rejected before any request.                                      |
| `TrendyolApiError`               | `http_error`         | Any other non-2xx status. Exposes `status`, `method`, `body` and `url` (query values masked).      |
| `TrendyolUnauthorizedError`      | `unauthorized`       | HTTP 401: wrong API key or secret.                                                                 |
| `TrendyolForbiddenError`         | `forbidden`          | HTTP 403: IP or `User-Agent` rejected, or no access.                                               |
| `TrendyolRateLimitError`         | `rate_limited`       | HTTP 429 after all retries.                                                                        |
| `TrendyolTimeoutError`           | `timeout`            | The attempt exceeded `timeoutMs`. `outcomeUnknown` is `true` for a write.                          |
| `TrendyolNetworkError`           | `network`            | No complete response; the original error is in `cause`. `outcomeUnknown` is `true` for a write.    |
| `TrendyolRedirectError`          | `redirect`           | A 3xx response.                                                                                    |
| `TrendyolResponseTooLargeError`  | `response_too_large` | A 2xx body passed `maxResponseBytes`. `writeAccepted` and `outcomeUnknown` are `true` for a write. |
| `TrendyolMalformedResponseError` | `malformed_response` | A 2xx body that failed validation. `writeAccepted` is `true` for a write.                          |

The 401, 403 and 429 classes extend `TrendyolApiError`. Over `maxResponseBytes`, a non-2xx body is dropped:
the status's class still surfaces, with `body: undefined`. Aborting through your own `AbortSignal`
rejects with the signal's reason unchanged.

`writeAccepted` is always present on these two classes and `false` for reads, a `POST` that only reads
(`getBuyboxInformation`) included. The raw `client.post/put/patch/delete` front door sets it by verb. On an
oversized write answer both flags are `true` for now (#109 drops `outcomeUnknown` there); `writeAccepted`
takes precedence.

After a failed write, branch on `writeOutcome(error)` instead of combining the flags yourself:

```ts
import { writeOutcome } from "@artisanxl/trendyol-api";

try {
  await client.products.updatePriceAndInventory(items);
} catch (error) {
  switch (writeOutcome(error)) {
    case "accepted":
      // Took effect: never send it again. Read it back, allowing for lag.
      break;
    case "unknown":
      // Timeout, network failure, 5xx, redirect, abort or a foreign error: read it back before sending again.
      break;
    case "rejected":
      // A 4xx (a 429 after its retries included), or never sent: fix the input, then send it again.
      break;
  }
}
```

The rules are checked in that order, so `writeAccepted` decides over `outcomeUnknown`. Only this package's own
error classes are classified: anything else, an error from another installed copy included, is `"unknown"`.
An abort through your own `signal` is always `"unknown"`, even when it happened before the request was sent,
because the abort reason does not say where it happened. The result means nothing for a read.

### Accepted writes

Trendyol answered the write with a 2xx, so it took effect (a batch request was queued) even though the client
could not read the answer: an identity field was broken, the body was empty, not JSON, or over
`maxResponseBytes`. The error says so with `writeAccepted: true`, and its message never contains an id, a
path value or the body (ADR-0005). Never send the write again; read it back instead, and allow for it not
being visible yet.

```ts
try {
  await client.products.updatePriceAndInventory(items);
} catch (error) {
  const accepted =
    (error instanceof TrendyolMalformedResponseError ||
      error instanceof TrendyolResponseTooLargeError) &&
    error.writeAccepted;
  if (accepted) {
    // Accepted: read back, do not resend.
  }
}
```

- Your own retry wrapper must not retry when `writeAccepted` is `true`, whatever else the error says.
- Batch writes (`updatePriceAndInventory`, `createProducts`, `updateContentBulk`, `deleteProducts`, ...): the
  `batchRequestId` is lost, so the batch cannot be polled and its item failures stay invisible. Read the
  products back by barcode (`getApproved`, `getUnapproved`, `getApprovedInventoryAndPrice`, `getBase`) until
  they show the change. Resending is not a fallback: Trendyol documents that it rejects an identical
  stock/price request repeated within 15 minutes (documented, not exercised on stage as of 2026-12-07), and
  stage refuses a delete for a barcode set already sent (400
  `batchRequest.recurring.product.delete.not.allowed`, stage observation 2026-12-07).
- `createBrand`: find the brand with `catalog.getBrandsByName`. The brand list lagged behind a creation on
  stage, so retry the lookup after a delay (stage observation 2026-12-07); a resend with the same name answers
  400 `brandAlreadyExists` (stage observation 2026-12-07).
- `webhooks.create`: call `webhooks.list()` and look for ids your store does not know yet, matching on
  `subscribedStatuses`, `authenticationType` and the newest `createdDate`. If more than one matches, decide
  which to keep.
- `claims.createClaim`: read `getClaims` for a window around now and match on `orderNumber`.
- `createTestOrder` (stage): find the order in the order stream.

Split writes are the exception: their answer is not the record of the write, so an odd body resolves as
`newPackageIds: []` instead of throwing, and the order stream tells the outcome.

## Reading data

Every read is validated against one leniency rule, the same for every answer. Unknown fields are dropped.

- **Ids and paging fields are checked.** A record's own key (a package's `shipmentPackageId`, a line's `lineId`, a
  variant's `barcode`, a claim's `claimId`, ...) and the fields the iterators read to find the next page (`content`,
  `totalPages`, `size`, `nextPageToken`, and the order stream's `hasMore` and `nextCursor`) must have the right type.
  A wrong type in one throws `TrendyolMalformedResponseError`; a paging field may still be absent or `null`.
- **Everything else is forgiving.** Absent, `null` or a value of the wrong type reads as `undefined`, a list as `[]`,
  and a nested object (a variant's `price`, a question's `answer`) that is not an object as `undefined`. A forgiving
  field is never filled with a placeholder such as `""` or `0`, so `undefined` always means "not usable".
- **Numeric strings become numbers.** A plain decimal such as `"12.5"` in a numeric field reads as `12.5`; `"0x10"`,
  `"1e3"` and `" 12 "` read as `undefined`. Keys that point at other records (a finance row's `orderNumber`, a
  line's `barcode`) read as strings, and an empty one reads as `undefined`.
- **A bad value never fails the page or drops a record.** Only a broken id or paging field does, so a page that
  parses holds every record Trendyol sent. The one exception is `getApprovedInventoryAndPrice`, which drops a variant
  without a usable barcode and counts it in `skippedVariants`.

Statuses and other open sets stay plain strings, and booleans are never read from strings.

### Observing forgiven values

A forgiving field turns a value it cannot read into `undefined`, so by default you cannot tell "Trendyol left
it out" from "Trendyol sent something unusable". Pass `onForgivenField` to find out where that happens. It is
called once per field path and reason in each parsed answer, with a count, and never with the value itself
or any id:

```ts
import { type ForgivenField, TrendyolClient } from "@artisanxl/trendyol-api";

// Any metrics counter works; this one is an OpenTelemetry counter from your own `meter`.
const forgivenValues = meter.createCounter("trendyol.forgiven_values");
// `path` is a diagnostic label that may change in a minor release; add it only while you investigate.
const withPaths = process.env.TRENDYOL_FORGIVEN_PATHS === "1";

const client = new TrendyolClient({
  sellerId,
  apiKey,
  apiSecret,
  onForgivenField: ({ operation, path, reason, count }: ForgivenField) => {
    // operation: "GET product/sellers/{sellerId}/products/approved", never a seller or record id
    // path: "content[].variants[].price", Trendyol's wire key names, [] for list items, no index
    forgivenValues.add(count, { operation, reason, ...(withPaths && { path }) });
  },
});
```

`reason` is `"wrong-type"` (a value the client could not read, passed on as `undefined` or `[]`),
`"dropped-object"` (a nested object passed on as `undefined`; nothing inside it is reported) or
`"dropped-entry"` (entries left out of a list, such as the inventory read's variants without a usable barcode;
`count` is the number dropped). Absent and `null` values, numeric strings such as `"12.5"`, `""` in an id field
and opaque values are not reported.

Each page of a paged walk or stream reports on its own, `waitForBatch` reports on every poll, and an answer
that throws `TrendyolMalformedResponseError` reports nothing. Raw `client.request` calls, writes that read no
body and the split writes never report. The callback runs synchronously and its return value is ignored;
anything it throws is swallowed, so catch inside it if you care. Without a callback, no extra work is done.

Use `operation` and `reason` as metric attributes. The keys, their types and the `operation` and `path`
formats are stable; a single `path` string may change in a minor release when a schema changes or Trendyol
renames a key (with a changelog note), so keep it as an optional diagnostic label. See
[ADR-0013](docs/adr/0013-reporting-forgiven-values.md).

### Product reads

`client.products` reads the V2 product listings.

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

Every paged `get*` takes `{ signal, retry }` as its last argument, and every `iterate*` (the order stream
included) accepts them next to `size`, `maxPages` and `start`. Both reach every page fetch: aborting the
signal rejects with its reason before the next page (and cancels a fetch, pacing wait or 429 backoff in
flight), and `retry: false` throws `TrendyolRateLimitError` on the first 429 of any page. Pages already
yielded stay valid, so resume from the last `nextCursor`.

Every other read takes `{ signal, retry }` too: as an optional last argument (`getBase(barcode, { signal })`),
or inside the options object it already has (`getCategoryTree({ name, storefrontCode, retry: false })`,
`seller.getAddresses`, `getUpdateAudits`). Only `signal` and `retry` reach the request; storefront and paging
fields keep their meaning.

```ts
const controller = new AbortController();
for await (const { page, nextCursor } of client.products.iterateApproved({
  signal: controller.signal,
  retry: false,
})) {
  await saveCheckpoint(nextCursor);
}
```

A `nextPageToken` is only accepted by the reads that use page tokens (`getApproved`, `getUnapproved` and
`getApprovedInventoryAndPrice`); any other paged read refuses one with `TrendyolRequestError`.

### Orders, claims and finance

Every read below is a `GET`, validated, and drops customer personal data (names, e-mail, phone,
addresses, identity and tax numbers) because those fields are not part of the returned types.
Statuses are plain strings: Trendyol sends statuses its documentation does not list.

```ts
// Order packages by last modification. Window of at most 14 days, no older than 85 days by default
// (see `maxLookbackDays` below).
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

// Payments: paid payment orders (10 per page), then the rows of one payment order without any window.
// `paymentDate` ("yyyy-MM-dd", Istanbul) filters by payout/due date instead of transaction date.
for await (const { page } of client.finance.iteratePaymentOrders()) {
  for (const order of page.content) {
    client.finance.iterateSettlements({ transactionType: "Sale", paymentOrderId: order.id });
  }
}
client.finance.iterateOtherFinancials({
  transactionType: "DeductionInvoices",
  paymentDate: "2026-02-27",
});

// Cargo invoice lines: no window. The invoice id is the `id` of the "Kargo Fatura" row
// of DeductionInvoices. Items arrive a few days after the shipment, so re-read recent invoices.
client.finance.iterateCargoInvoiceItems(invoiceId);
```

Order packages carry the shipping fields Trendyol documents, so a consumer can estimate shipping. They follow the
leniency rule above like every other field.

- `whoPays` (`number`): `1` means the seller ships on their own carrier contract. Trendyol sends nothing when its
  own contract applies, so `undefined` is a real answer and is not the same as `1`.
- `deci` (`number`): the desi the seller declared. `cargoDeci` is the desi Trendyol uses and may change later.
- `fastDelivery` (`boolean`) and `fastDeliveryType` (`string`; documented values `TodayDelivery`, `SameDayShipping`
  and `FastDelivery`, and `""` when none): the package's fast-delivery label.

Lines carry `fastDelivery`, `fastDeliveryType` and `fastDeliveryOptions` (`string[]`, empty when absent) too, because
Trendyol's OpenAPI puts them there while the guide sample puts the first two on the package; read both.

Stage data does not show these fields (stage sends `deci` as 0 and no `whoPays`), so nothing here is stage-verified;
the types follow Trendyol's documented samples. The client only passes the values on; it does not price or round.
Claims keep `cargoTrackingLink` and `cargoSenderNumber` next to `cargoProviderName` and `cargoTrackingNumber`.

| Method                                        | Endpoint                                   | Window  | Page size |
| --------------------------------------------- | ------------------------------------------ | ------- | --------- |
| `orders.getPackagesStream` / `iterate...`     | `order/.../orders/stream` (cursor)         | 14 days | 1 to 200  |
| `claims.getClaims` / `iterateClaims`          | `order/.../claims`                         | none    | 1 to 200  |
| `finance.getSettlements` / `iterate...`       | `finance/che/.../settlements`              | 15 days | 500, 1000 |
| `finance.getOtherFinancials` / `iterate...`   | `finance/che/.../otherfinancials`          | 15 days | 500, 1000 |
| `finance.getPaymentOrders` / `iterate...`     | `finance/che/.../payment-order`            | none    | 1 to 10   |
| `finance.getCargoInvoiceItems` / `iterate...` | `finance/che/.../cargo-invoice/{id}/items` | none    | 1 to 1000 |

Settlements and other financials need `startDate` + `endDate`, or `paymentDate`, or `paymentOrderId`; a
window sent alongside must still obey the 15-day limit and the lookback limit, and the filters combine as AND.
`transactionSubType: "PlatformServiceFee"` is only accepted with `DeductionInvoices` (Trendyol currently
returns all deduction rows regardless).

Windows are rejected before any request when `startDate` reaches back further than `maxLookbackDays`
(default 85) or when they break the window-length rules. Live checks show Trendyol itself still answers
older windows, so the limit is a conservative client default, not a server rule. Raise it for a
one-off historical backfill:

```ts
const client = new TrendyolClient({ sellerId, apiKey, apiSecret, maxLookbackDays: 400 });
```

It applies to the order stream, claims and the date-windowed finance reads, is set per client (create a
second client for a backfill), and must be a positive number. A stored stream `nextCursor` only resumes
with the same query.

Trendyol quirks worth knowing: `orderDate` is Istanbul wall-clock time encoded as UTC, three hours
ahead of the real instant (`orderDateToUtc` corrects it), while `packageHistories[].createdDate` is
true UTC. Money fields on a line are per unit. A package returned after delivery stays `Delivered`;
only claims show the return.

### Claim extras

```ts
// Status history of one claim item (the `id` of an entry in a claim's `claimItems`).
// Who made each change is not returned: Trendyol puts names and e-mail addresses there.
const audits = await client.claims.getClaimItemAudits(claimItemId);

// Reasons a seller can give when disputing a claim.
const reasons = await client.claims.getClaimIssueReasons();

// Trendyol Express compensation tickets. Dates are optional but must come as a pair.
for await (const { page } of client.claims.iterateCompensationTickets({ startDate, endDate })) {
  for (const ticket of page.content) {
    // ticket.currentState, ticket.totalItemsAmount, ticket.itemDetails[]
  }
}
```

| Method                                         | Endpoint                            | Page size |
| ---------------------------------------------- | ----------------------------------- | --------- |
| `claims.getClaimItemAudits`                    | `order/.../claims/items/{id}/audit` | none      |
| `claims.getClaimIssueReasons`                  | `order/claim-issue-reasons`         | none      |
| `claims.getCompensationTickets` / `iterate...` | `tex/compensation/.../tickets`      | 1 to 200  |

The compensation endpoint answers `{ data, totalCount }`, exposed here as `content` and
`totalElements`. Trendyol's docs say both 100 and 200 for the page size and give no window limit; the
test account has no tickets, so these limits could not be verified live and the client only rejects
reversed or non-integer dates.

### Seller account and address reference

```ts
const { supplierAddresses, defaultShipmentAddress } = await client.seller.getAddresses();
const webhooks = await client.webhooks.list();

const cities = await client.location.getTurkeyCities();
const districts = await client.location.getTurkeyDistricts(cities[0].id);
const neighborhoods = await client.location.getTurkeyNeighborhoods(cities[0].id, districts[0].id);
```

| Method                                                                             | Endpoint                                                          |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `seller.getAddresses({ storefrontCode? })`                                         | `sellers/{id}/addresses` (`storeFrontCode` header, default `TR`)  |
| `webhooks.list()` (`seller.getWebhooks()` is a deprecated alias, removed in 0.5.0) | `webhook/sellers/{id}/webhooks`                                   |
| `location.getCountries()`                                                          | `member/countries`                                                |
| `location.getTurkeyCities()`                                                       | `member/countries/domestic/TR/cities`                             |
| `location.getTurkeyDistricts(cityCode)`                                            | `.../TR/cities/{cityCode}/districts`                              |
| `location.getTurkeyNeighborhoods(cityCode, districtCode)`                          | `.../TR/cities/{cityCode}/districts/{districtCode}/neighborhoods` |
| `location.getCitiesByCountry(countryCode)`                                         | `member/countries/{CC}/cities` (GULF and CEE)                     |
| `location.getDistrictsByCity(countryCode, cityId)`                                 | `member/countries/{CC}/cities/{cityId}/districts`                 |
| `location.getAzerbaijanCities()` / `getAzerbaijanDistricts(cityCode)`              | `member/countries/domestic/AZ/cities[/{cityCode}/districts]`      |

`getAddresses` returns only address ids and type flags; address lines, city, district, postal code,
contact and tax details are dropped. `webhooks.list` returns id, dates, status, authentication type and
subscribed statuses; the callback URL and every credential are dropped. The `cityCode` and
`districtCode` arguments are the `id` values from the previous level, not the `code` field. Codes are
validated before any request. The country-level city lists can be large (several MB for some
countries), so the default 20 MB response limit applies.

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

## Writing data

Each write method was written from Trendyol's docs and run against stage on 2026-12-03 and 2026-12-07
(`docs/endpoints.md`). A method carries `@experimental` while an operation it sends has not been seen to succeed on
stage with every documented parameter set, or its effect was never observed (ADR-0008). The
[verification state table](docs/endpoints.md#verification-state) is the live list: every operation, its library
method, its state and, for an experimental one, the reason and the issue that tracks it.

Input is validated before anything is sent, errors name the field or index and never a value, and every write takes
`{ signal, retry }`. The retry and `outcomeUnknown` rules are in "Rate limits and retries".

### Stock and price updates, batch results, buybox

These methods ran against stage on 2026-12-03 (`docs/endpoints.md`).
Input is validated before anything is sent: the documented limits, plus one local rule of ours, `quantity` must be
a whole number. Prices are sent as given; Trendyol states no order between `listPrice` and `salePrice`.

```ts
// Trendyol takes up to 1000 items per batch; send only the fields you change.
const { batchRequestId } = await client.products.updatePriceAndInventory([
  { barcode: "ABC-1", quantity: 12, listPrice: 120, salePrice: 99.9 },
]);

// Polls until the batch is COMPLETED and lists every item (a few unchanged polls end the wait if items stay
// missing). Stage stock/price batches carry no `status`: those count as done once every item is listed and
// none is IN_PROGRESS. Failed items are data, never thrown.
const result = await client.products.waitForBatch(batchRequestId, {
  intervalMs: 2000,
  timeoutMs: 60_000,
});
const failed = result.items.filter((item) => item.status === "FAILED");

// One-off read, e.g. from your own poller. Trendyol keeps results for 4 hours.
await client.products.getBatchRequestResult(batchRequestId);

// Up to 10 barcodes.
const buybox = await client.products.getBuyboxInformation(["ABC-1"]);
```

A write is never retried after a 5xx or a network error (see "Rate limits and retries"): read the product
back before sending again, and never resend after `writeAccepted` (see "Accepted writes"). Trendyol rejects an identical stock/price request repeated within
15 minutes and caps price changes at 30 per minute per barcode (reported as item failures).

### Product create and update

Five asynchronous writes and one read, all validated before sending (1000 items per request, `barcode` <= 40,
`title` <= 100, at most 8 `images`, and the other documented length caps; an error names the item index, never
a value). Each item has a typed core plus an `extra` object merged into the item for fields this client does
not model (typed fields win on a clash, and the limits are checked on the merged item). Input objects are not
strict: unknown keys outside `extra` are dropped. A write is never retried after a 5xx or a network error (see
`outcomeUnknown`); every write accepts `{ retry: false }` to turn off even the 429 retry. `getUpdateAudits`
takes `contentId` as a number and returns it as a string; stage counts its pages from 1.

```ts
const { batchRequestId } = await client.products.createProducts([
  {
    barcode: "ABC-1",
    title: "Shirt",
    productMainId: "SHIRT",
    brandId: 1,
    categoryId: 2,
    quantity: 5,
    description: "<p>Cotton</p>",
    listPrice: 120,
    salePrice: 99.9,
    vatRate: 20,
    images: [{ url: "https://example.com/1.jpg" }],
    attributes: [{ attributeId: 47, attributeValueIds: [5] }],
    extra: { origin: "TR" },
  },
]);
const result = await client.products.waitForBatch(batchRequestId);

await client.products.updateUnapprovedProducts([
  { barcode: "ABC-1", /* send the full product */ lotNumber: null },
]); // null deletes
await client.products.updateContentBulk([
  { contentId: 1, title: "Shirt", images: [{ url: "..." }] },
]);
await client.products.updateVariantBulk([{ barcode: "ABC-1", stockCode: "SC-1", vatRate: 20 }]);
await client.products.updateDeliveryInfoBulk([
  { barcode: "ABC-1", deliveryOptions: { deliveryDuration: 2 } },
]);
await client.products.getUpdateAudits(1, {
  page: 1,
  size: 10,
  status: "FAIL",
  acceptLanguage: "tr",
});
```

Stage showed that `updateUnapprovedProducts` behaves like a full replace: send `title`, `productMainId`,
`categoryId`, `vatRate`, `description` and `attributes` (an empty array is fine) or Trendyol answers 400, or 500 for a
missing `attributes`; an item without `description` fails in the batch result. `createProducts` also needs `attributes`. Item failures are data in the batch result. See
`docs/endpoints.md` for everything stage did and did not confirm.

### Product housekeeping writes

`deleteProducts`, `archiveProducts` and `unlockProducts` take `items` of barcodes (`archiveProducts` also
needs a boolean `archived` per item) and answer a batch id like the other product writes; `createBrand` is
multipart and answers synchronously. Input is validated before sending and errors name the item or image
index, never a value. The caps are 100 items for delete and 1000 for unlock (the docs state none, both are our
own choice) and 1000 for archive (documented). Same retry rules as the other product writes: no retry after a
5xx or network error (`outcomeUnknown`), `{ retry: false }` turns off the 429 retry. Unlike the create and update writes, items
keep only their documented keys: unknown keys, including `extra`, are dropped on purpose. Stage answers 400
`batchRequest.recurring.product.delete.not.allowed` for a barcode set that was already sent in an earlier
delete request (2026-12-07: an exact-set repeat, not a timing rule). `createBrand` accepts only PNG, JPEG, GIF and WebP (recognised by their bytes,
not by a declared type), refuses empty files, and checks no size limit (the docs state none; stage accepted images up to 11 MB on 2026-12-07 and a 31 MB upload timed out).

```ts
await client.products.archiveProducts([{ barcode: "ABC-1", archived: true }]);
await client.products.deleteProducts([{ barcode: "ABC-1" }]); // destructive
await client.products.unlockProducts([{ barcode: "ABC-1" }]);
const { brandId } = await client.products.createBrand(
  { name: "My brand", images: [pngBytes] }, // 1 to 3 Blob or Uint8Array
  { storefrontCode: "TR" },
);
```

What stage showed (details in `docs/endpoints.md`): archive and delete worked and were read back; an approved
product is deleted only after it was archived (2026-12-07; on 2026-12-03 a 150 s wait was not enough);
`unlockProducts` still has no verified success path (2026-12-07: the unlock batch of a real locked product
stays `IN_PROGRESS`).
`createBrand` needs an image part with an image content type and a file extension, which the client sets from
the bytes. Read-backs of archive state lag by seconds.

### Order fulfilment writes, invoices and common label

Stage-checked on 2026-12-03 and 2026-12-07 (see `docs/endpoints.md`). `updateLaborCosts` only ever saw refusals
(#38). Input is validated before anything is sent. Every write resolves with nothing on success and is never retried
after a 5xx or a network error (see "Rate limits and retries"), only after a 429.

```ts
const lines = [{ lineId: 123, quantity: 1 }];
// Stage refuses a status change without `lines`.
await client.orders.updatePackageStatus(packageId, { status: "Picking", lines });
await client.orders.updatePackageStatus(packageId, {
  status: "Invoiced",
  lines,
  invoiceNumber: "INV-1",
});
await client.orders.cancelOrderPackageItem(packageId, { lines, reasonId: 500 }); // unable to supply
await client.orders.updateBoxInfo(packageId, { deci: 30, boxQuantity: 1 });
await client.orders.changeCargoProvider(packageId, "ARASMP"); // one change per package per 5 minutes on stage
await client.orders.updateWarehouse(packageId, warehouseId);
await client.orders.updateLaborCosts(packageId, [{ orderLineId: 123, laborCostPerItem: 1.5 }]);

// Invoices: links must be https; files are a Blob or Uint8Array (PDF, JPEG or PNG, at most 10 MB,
// detected by magic bytes). No local path is ever read.
await client.invoices.sendInvoiceLink({
  shipmentPackageId: packageId,
  invoiceLink: "https://example.com/inv/1.pdf",
});
await client.invoices.uploadInvoiceFile({
  shipmentPackageId: packageId,
  file: new Uint8Array(pdfBytes),
});
await client.invoices.deleteInvoiceLink({ shipmentPackageId: packageId, customerId });

// Common label. There is no documented "not ready" answer: getCommonLabel is a plain read that
// resolves with [] when `data` is empty and throws TrendyolApiError on 400/404, so poll it yourself.
await client.orders.createCommonLabel(cargoTrackingNumber); // format defaults to "ZPL"
const labels = await client.orders.getCommonLabel(cargoTrackingNumber); // [{ label, format }]; label is a ZPL string, format "ZPL" (stage, 2026-12-07)
```

`invoiceNumber` and `invoiceDateTime` are only documented for micro export, but stage demanded them for
a non-Turkish order. On the invoice endpoints `invoiceNumber` must match
`^[A-Za-z0-9]{3}(20[2-9][0-9])\d{9}$`; `updatePackageStatus` takes any non-empty string. The https check on
`invoiceLink` is syntactic: `https://localhost` and `https://127.0.0.1` pass it (whether Trendyol can
fetch a link is Trendyol's concern). `changeCargoProvider` and `cancelOrderPackageItem` accept codes beyond
the documented lists (`CARGO_PROVIDER_CODES`, `UNSUPPLIED_REASON_IDS` are suggestions only).

### Package splits and alternative delivery

Stage-checked on 2026-12-03 and 2026-12-07 (see `docs/endpoints.md`). The digital-goods path of
`processAlternativeDelivery` needs a package of the "Digital Goods" business unit that stage cannot make. Input is validated before anything is sent; these methods also accept `retry: false`.

```ts
// Splits create NEW packages on every call: never repeat one blindly. Only a 429 is retried. After ANY
// 5xx (502 and 504 too; stage even answered 500 to validation failures) or an `outcomeUnknown` error,
// read the order stream (`originPackageIds`) before resending.
await client.orders.splitPackageByLines(packageId, [[lineId1]]); // /split
await client.orders.splitPackageByLines(packageId, [[lineId1], [lineId2, lineId3]]); // /multi-split
await client.orders.splitPackageByQuantity(packageId, {
  packages: [{ lines: [{ lineId, quantity: 1 }] }], // /split-packages
});
await client.orders.splitPackageByQuantity(packageId, {
  lineQuantities: [{ lineId, quantities: [1, 1] }], // /quantity-split
});
// Stage answers 200 with an empty body, so `newPackageIds` is [] there.

await client.orders.deliveredByService(packageId);
await client.orders.processAlternativeDelivery(packageId, {
  isPhoneNumber: true,
  trackingInfo: "5550000000", // or a link with isPhoneNumber: false
  digitalCode: "ABC123", // digital goods only
});
await client.orders.manualDeliverByPackageId(packageId);
await client.orders.manualDeliverByTrackingNumber(cargoTrackingNumber);
await client.orders.manualReturnByPackageId(packageId);
await client.orders.manualReturnByTrackingNumber(cargoTrackingNumber);
```

The four split endpoints are two methods (lines, quantities); the two `processAlternativeDelivery`
variants are one method. The reference paths `alternative-delivery-digital` and `manual-invoice-delivery*`
answered an empty 401 on stage, the same as an invented path (no such route), so the guide's paths are used; they are proven on stage only, production behaviour
of either path family is unchecked. Pass cargo tracking numbers as strings (digits only).

### Claim writes and customer questions

Written from Trendyol's docs and checked against stage on 2026-12-03 and 2026-12-07 (details in
`docs/endpoints.md`). `createClaimIssue` was never accepted with reason 1651. Question and claim text is customer content: the client never puts
your request text into an error message or URL, and drops `userName` / `customerId` of a question.
`error.body` is Trendyol's raw response and may echo your input, so do not log it as is. Every write
method takes `{ signal, retry }`; `retry: false` throws on the first 429 instead of resending.

```ts
// Create a return claim for a package that has no return code. Stage refused it without a
// shipmentCompanyId although the docs call it optional; the list of valid ids is undocumented.
const { claimId, claimItemIds } = await client.claims.createClaim({
  orderNumber: "123",
  claimItems: [{ barcode: "ABC-1", quantity: 1, reasonId: 401 }],
  shipmentCompanyId: 4,
});

// 5 requests per minute each. Both answer 200 with no body.
// Approve the items you accept ...
await client.claims.approveClaimLineItems(claimId, claimItemIds);

// ... or dispute the ones you reject (an alternative to approving them, not a follow-up).
await client.claims.createClaimIssue(claimId, {
  claimIssueReasonId: 1651, // see claims.getClaimIssueReasons()
  claimItemIds,
  description: "At most 500 characters",
  files: [new File([bytes], "proof.pdf")], // optional File or Blob, at most 5 MB each
});

// Questions. `status` is passed through: stage sends WAITING_FOR_ANSWER for new questions and
// UNANSWERED for old ones, and rejects values it does not know with a 400.
for await (const { page } of client.questions.iterateQuestions({ status: "WAITING_FOR_ANSWER" })) {
  for (const q of page.content)
    await client.questions.answerQuestion(q.id, "10 to 2000 characters");
}
const one = await client.questions.getQuestionById(questionId);
```

A write is never retried after a 5xx or a network error; on `outcomeUnknown` read the claim or question
back first. A dispute needs the claim in `WaitingInAction` (409 otherwise) and, for reasons such as 401,
an attachment (400 without). Stage accepted the attachment as the multipart part `files`, not `files[]`.
Lengths (the 500-character description, the 10 to 2000 character answer) are counted in
UTF-16 units. A question can only be answered once and only for a limited time after it arrives (stage
answers 400 afterwards); the answer is reviewed before it is published.

| Method                                        | Endpoint                                       | Page size | Limit      |
| --------------------------------------------- | ---------------------------------------------- | --------- | ---------- |
| `claims.createClaim`                          | `POST order/.../claims/create`                 | none      | not listed |
| `claims.approveClaimLineItems`                | `PUT order/.../claims/{id}/items/approve`      | none      | 5 / minute |
| `claims.createClaimIssue`                     | `POST order/.../claims/{id}/issue` (multipart) | none      | 5 / minute |
| `questions.getQuestions` / `iterateQuestions` | `GET qna/.../questions/filter`                 | 1 to 200  | 1000 / min |
| `questions.getQuestionById`                   | `GET qna/.../questions/{id}`                   | none      | 1000 / min |
| `questions.answerQuestion`                    | `POST qna/.../questions/{id}/answers`          | none      | 500 / min  |

### Webhooks

`client.webhooks` lists, creates, updates, deletes, activates and deactivates webhooks. All six ran against
stage on 2026-12-03. The effects of `list`, `create` and `update` were seen; `delete`,
`activate` and `deactivate` answered 200, but their effect was never observed. The URL must be `https`: a syntactic
convenience check (no whitespace or control characters, a host after `https://`), not a security boundary,
and a `user:pass@` part passes it, so put credentials in the credential fields. Credentials are secrets:
the client never puts them in its own error messages, and `list()` drops the callback URL and every
credential. `error.body` is Trendyol's parsed response and is passed through unredacted: for webhook calls
stage answered only with error keys and messages (no echoed values), so redacting would hide the `key`
callers match on. Do not log `error.body` blindly if you need a stricter guarantee.

```ts
// Read secrets from your own config; fail loudly instead of sending `undefined`.
const password = process.env.HOOK_PASSWORD;
if (!password) throw new Error("HOOK_PASSWORD is not set");

const { id } = await client.webhooks.create({
  url: "https://example.com/trendyol-hook",
  authenticationType: "BASIC_AUTHENTICATION", // needs username + password; "API_KEY" needs apiKey
  username: "hook-user",
  password,
  subscribedStatuses: ["CREATED", "SHIPPED"], // omit or [] for every status, including future ones
});

await client.webhooks.deactivate(id);
await client.webhooks.activate(id);
// A full replacement. subscribedStatuses is required: Trendyol resets an omitted one to ALL statuses,
// which would widen the subscription, so pass [] only when you mean "all".
await client.webhooks.update(id, {
  url: "https://example.com/v2",
  authenticationType: "BASIC_AUTHENTICATION",
  username: "hook-user",
  password,
  subscribedStatuses: ["CREATED"],
});
await client.webhooks.delete(id);
const webhooks = await client.webhooks.list();
```

On update, credentials may be left out: stage kept the stored `username`; whether a stored password or
`apiKey` is kept is unverified (they cannot be read back), so resend them when in doubt. Statuses outside
the documented list type-check but stage rejects them with a 400. Stage allows 15 webhooks per seller (400
`max.webhook.count.exceed` beyond that) and answers 404 for an unknown id. All six methods share one pacing
group, `webhooks` (default 50 per 10 seconds, override with `pacing: { groups: { webhooks: ... } }`). The
write methods take `{ signal, retry }`; `retry: false` disables the 429 retry. A create is not retried after
a 5xx or network error: if the error has `outcomeUnknown`, `list()` before creating again.
`seller.getWebhooks()` is deprecated: it is an alias of `webhooks.list()` and is removed in 0.5.0.

## Stage test orders (`/stage`)

`@artisanxl/trendyol-api/stage` holds the endpoints that only exist on Trendyol's stage environment. They
are not part of the main entry, and `new StageApi(client)` throws `TrendyolConfigError` when the client's
`baseUrl` points at Trendyol production: any `trendyol.com` host except `stageapigw.trendyol.com`, with trailing dots ignored (a plain hostname check on `baseUrl`; a forwarder host is accepted). The check cannot see a custom `fetch`, client `headers` or a forwarder that sends traffic to production, so do not combine those with production credentials (ADR-0009).

```ts
import { STAGE_BASE_URL, TrendyolClient } from "@artisanxl/trendyol-api";
import { StageApi } from "@artisanxl/trendyol-api/stage";

const client = new TrendyolClient({ sellerId, apiKey, apiSecret, baseUrl: STAGE_BASE_URL });
const stage = new StageApi(client);

const { orderNumber } = await stage.createTestOrder({
  customer: { customerFirstName: "Test", customerLastName: "Buyer" },
  invoiceAddress: {
    /* addressText, city, district, invoiceFirstName, invoiceLastName, phone, email */
  },
  shippingAddress: {
    /* addressText, city, district, phone, shippingFirstName, shippingLastName, email */
  },
  lines: [{ barcode: "ABC-1", quantity: 1 }],
});
// Find the package in the order stream, then change its status (Trendyol documents forward-only moves; stage also accepted skipped, repeated and backward ones).
await stage.updateTestOrderStatus(shipmentPackageId, {
  status: "Shipped", // Shipped, AtCollectionPoint, Delivered, UnDelivered, Returned
  lines: [{ lineId, quantity: 1 }],
});
// A claim in `Created` (e.g. from createClaim on a Delivered package) -> WaitingInAction. Use the claim's
// `orderShipmentPackageId` from getClaims, which differs from the package's own shipmentPackageId.
await stage.moveTestClaimToWaitingInAction(claim.orderShipmentPackageId);
```

Checked against stage on 2026-12-03: all three calls work with the `sellerID` header (the status and
waiting-in-action calls need it too), and test orders made this way were the fixtures of every later probe. The claim a `Returned` status opens is accepted by stage within
seconds and cannot be moved; make the claim with `createClaim` on a `Delivered` package instead.

`createTestOrder` is not retried after a 5xx or a network error (a retry would create a second order).
`scripts/stage-write-smoke.mjs` runs the whole flow by hand against stage; it is never run by tests or CI.

## Testing (`/testing`)

`@artisanxl/trendyol-api/testing` holds test doubles for code that uses the client. The main entry never
imports it, so none of it reaches production bundles.

### Fake Trendyol

`createFakeTrendyol(options?)` is an in-memory Trendyol that the client talks to through its `fetch` option.
It routes by method and path template, serves the captures below for the reads they cover, plays scripted
replies, logs every request and runs on a virtual clock, so retries, pacing and timeouts take no real time.

```ts
import { TrendyolClient, TrendyolTimeoutError } from "@artisanxl/trendyol-api";
import {
  createFakeTrendyol,
  hang,
  jsonResponse,
  rateLimited,
  stageError,
} from "@artisanxl/trendyol-api/testing";
import { expect, it } from "vitest";

const BOX_INFO = "PUT /order/sellers/{sellerId}/shipment-packages/{packageId}/box-info";

it("retries a 429 after Retry-After, then times out on a hanging request", async () => {
  const fake = createFakeTrendyol();
  const client = new TrendyolClient({ ...fake.clientOptions(), timeoutMs: 5_000 });

  // One-shot replies, served in order before the route's default answer (200 `{}` for writes).
  fake.script(BOX_INFO, rateLimited({ retryAfter: 7 }), jsonResponse({}));
  const start = fake.clock.now();
  await client.orders.updateBoxInfo(7, { deci: 3 });

  // Retried after 7 seconds of virtual time.
  expect(fake.requests.map((request) => request.at)).toEqual([start, start + 7_000]);
  expect(fake.requests[1]?.body).toEqual({ deci: 3 });

  fake.script(BOX_INFO, hang());
  await expect(client.orders.updateBoxInfo(7, { deci: 3 })).rejects.toThrow(TrendyolTimeoutError);

  // A stage-style error body with the status stage answered.
  fake.script(BOX_INFO, stageError({ errors: [{ key: "x", message: "y" }] }, { status: 400 }));
  await expect(client.orders.updateBoxInfo(7, { deci: 3 })).rejects.toMatchObject({ status: 400 });

  fake.assertDone();
});
```

The fake returns:

- `fetch`: pass it as the client's `fetch`.
- `clock`: its virtual clock (see below). A hanging reply tells the clock, so the client's timeout fires.
- `clientOptions()`: `{ sellerId, apiKey, apiSecret, baseUrl, fetch, clock, random: () => 0 }`, to spread
  into `new TrendyolClient({...})` or the stage client. Add `rateLimit: false` when pacing is not the point.
- `route("METHOD /path/{template}", answer)`: replaces the route's default answer (or adds a route the fake
  does not know). `answer` is a handler `(request) => Reply | Response | Promise<...>`, or an array of replies
  served in order; once the array is empty, further requests are unmatched.
- `script("METHOD /path/{template}", ...steps)`: one-shot steps served in order before the route's answer. A
  step is a reply, a raw `Response`, or a `(request) => Reply` function (for example to echo an id).
- `requests`: one entry per request: `method`, `url` (a `URL`), `route` (the matched `"METHOD /template"`, or
  `undefined`), `params`, `query`, `headers` (lower-cased), `body` (parsed JSON, `FormData` or `undefined`),
  `redirect` (the init's redirect mode; the client always sends `"manual"`), `at` (virtual time) and `outcome`
  (`"answered"`, `"aborted"`, `"unmatched"`, or `"pending"` while in flight).
- `assertDone()`: throws if any request was unmatched, any scripted step was never used, or a `route(key, [...])`
  array still holds replies. Call it at the end of a test: the client wraps whatever `fetch` throws in
  `TrendyolNetworkError`, so an unmatched request can otherwise go unnoticed.

Options: `sellerId` (default `1111`, the captures' seller), `baseUrl` (default production), `strictHost`
(by default routes match under any host, with or without `/integration`, so stage clients work too; `true`
matches only under `baseUrl`) and `clock` (virtual clock options such as `start`).

Default answers: a read route that has captures serves them, matched by path parameters, query (a request
may only add `page`, `size` or `nextCursor`) and the headers a capture was taken with (the category tree
captured with `storefrontcode: AE` answers only requests that send it), and paged by `page` or `nextCursor`; a
request no capture covers is unmatched. Batch results answer successive polls with successive captured pages. Every other known route
answers 200 `{}`. An unknown method and path is unmatched (`no route for POST /...`).

The route table is the fake's own, written from Trendyol's API documentation. It does not import the client's
endpoint declarations, so it can catch a wrong method or path.

### Reply helpers

All replies are plain data, so one reply can be served any number of times.

| Helper                                      | Answer                                                             |
| ------------------------------------------- | ------------------------------------------------------------------ |
| `jsonResponse(body, { status?, headers? })` | JSON `body`, 200 by default.                                       |
| `status(code, body?)`                       | `code`, with a JSON body when given, else an empty body.           |
| `rateLimited({ retryAfter? })`              | 429, with `Retry-After` in seconds when given.                     |
| `stageError(body, { status? })`             | A stage error body (for example a stage capture), 400 by default.  |
| `networkError()`                            | `fetch` rejects with a `TypeError`.                                |
| `hang()`                                    | Never answers; `fetch` rejects once the request signal aborts.     |
| `hangBody({ status?, headers? })`           | Sends status and headers, then a body that never ends until abort. |
| `delay(ms, reply)`                          | Answers with `reply` after `ms` of virtual time.                   |

Like a real `fetch`, the fake rejects with the signal's reason as soon as the request signal aborts, also while
a handler or `delay` is still running. `hang()` and `hangBody()` end only through the request signal, so on a
request without one (the client always sends one) the fake refuses them as unmatched instead of hanging.

For anything else (an opaque redirect, `status: 0`, an oversized or malformed body), return a raw `Response`
from a handler or a script step.

### Virtual clock

`createVirtualClock({ start?, auto? })` is a clock for the client's `clock` option: `now`, sleeps (retry
backoff, pacing, `waitForBatch` polls) and the per-attempt timeout. Time starts at 2026-01-01T00:00:00Z unless
`start` says otherwise. Whenever a sleep is pending, the clock moves toward the earliest sleep deadline by
itself, firing each timer due on the way, so concurrent callers wake in deadline order. A negative or NaN
duration counts as 0, like real timers. `auto: false` leaves time still until `advance(ms)` is called.
`hang(signal?)` tells it a request is hanging, which lets pending timeouts fire. The fake Trendyol creates
and wires one for you; use it directly when a test only needs time.

### Captures

`@artisanxl/trendyol-api/testing` exports the sanitized captures of real responses (order stream, claims,
finance by transaction type, finance by payment order, cargo invoices, payment orders, claim item audits),
so you can check real shapes and values without copying files. **For tests only: shapes and values may
change whenever the captures are refreshed.** The main entry never imports them, so they stay out of
production bundles.

```ts
import { TrendyolClient } from "@artisanxl/trendyol-api";
import { financeCaptures } from "@artisanxl/trendyol-api/testing";

// Raw wire pages: replay them through a client with a fake `fetch` to get the parsed types.
const [window] = financeCaptures.Stoppage ?? [];
const client = new TrendyolClient({
  sellerId: 1111,
  apiKey: "key",
  apiSecret: "secret",
  rateLimit: false,
  fetch: async () => new Response(JSON.stringify(window?.pages[0])),
});
```

Exports: `financeCaptures`, `financeByPaymentOrderCaptures`, `orderStreamCaptures`, `claimCaptures`,
`cargoInvoiceCaptures`, `paymentOrderCaptures`, `claimItemAuditCaptures`, `batchResultCaptures`,
`buyboxCaptures`, `commonLabelCaptures`, `stageTestOrderCaptures`. Ids are pseudonymized per capture file and
are not guaranteed to join across files. The batch, buybox, common label and test-order captures come from
stage and were taken by hand (they follow real writes), not by the read-only script in "Development".

`createRecordingFetch(respond?)` returns `{ fetch, requests }`: a fake `fetch` for write tests that records
every request (method, URL, lower-cased headers, body) and answers 200 `{}` unless `respond` says otherwise.

## Development

```bash
pnpm install
pnpm verify   # typecheck, lint, test, build
```

Sanitized captures under `src/testing/captures` are of real responses. To refresh the read-only ones
(`GET`s, run by hand, never in CI):

```bash
node scripts/capture-fixtures.mjs --out src/testing/captures --keys-file /path/to/keys
pnpm format
```

The script writes plain modules; restore each file's typed export (the `Wire<typeof Schema>`
binding at its end) before committing a refresh, so the captures keep failing typecheck when they
stop matching their schemas.

The keys file holds `SUPPLIER_ID`, `API_KEY` and `API_SECRET` lines (or use the `TRENDYOL_*`
environment variables). Credentials are never printed.

See [CONTRIBUTING.md](CONTRIBUTING.md). Release notes live in [CHANGELOG.md](CHANGELOG.md) and
GitHub Releases, both generated automatically from Conventional Commits.

## License

[MIT](LICENSE)

This is an unofficial community project and is not affiliated with Trendyol.
