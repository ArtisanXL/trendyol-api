# Writes retry only on 429

Only HTTP 429 is retried automatically on non-GET requests. 5xx, 504 and timeouts are never retried, because the server may already have applied the write and a retry could duplicate it. Errors caused by a timeout or network failure carry `outcomeUnknown: true` so callers know the write may have happened and can reconcile. A 5xx response does not set the flag, but it proves nothing either (stage answered 500 to validation failures, and a split can succeed behind a 5xx), so callers reconcile after any 5xx too. Every write method accepts `{ retry: false }` to disable even the 429 retry (and `{ signal }` to abort).

## Consequences

Reads keep their existing retry behaviour (a 429 is retried, nothing else). Callers own reconciliation after `outcomeUnknown`, usually by reading the resource back.

Amended 2026-12-07 (#45): the flag follows the endpoint's declared kind (`read` or `write`), not the HTTP verb. `getBuyboxInformation` (POST) and `getCommonLabel` (GET) are the two exceptions to the old verb rule. A response refused as too large now also sets `outcomeUnknown` on a write, but only when its status is 2xx (a write that may already have happened). An oversized 429 or 4xx body on a write leaves it `false` and the `TrendyolRateLimitError` or API error surfaces as usual, because a refused write did not apply. Clarified 2026-12-10 (#80): this holds for any non-2xx status, on reads and writes alike. The oversized body is dropped and the status error surfaces with `body: undefined`, so the size cap never hides a 401, 403 or 429 from the caller. A malformed 2xx write body does not set it, because the response was received. The raw `client.get/post/...` front door keeps the verb rule: an oversized 2xx `POST` through it sets the flag too.
