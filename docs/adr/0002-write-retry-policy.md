# Writes retry only on 429

Only HTTP 429 is retried automatically on non-GET requests. 5xx, 504 and timeouts are never retried, because the server may already have applied the write and a retry could duplicate it. Errors caused by a timeout or network failure carry `outcomeUnknown: true` so callers know the write may have happened and can reconcile. A 5xx response does not set the flag, but it proves nothing either (stage answered 500 to validation failures, and a split can succeed behind a 5xx), so callers reconcile after any 5xx too. Every write method accepts `{ retry: false }` to disable even the 429 retry (and `{ signal }` to abort).

## Consequences

Reads keep their existing retry behaviour (a 429 is retried, nothing else). Callers own reconciliation after `outcomeUnknown`, usually by reading the resource back.

Amended 2026-12-07 (#45): the flag follows the endpoint's declared kind (`read` or `write`), not the HTTP verb. `getBuyboxInformation` (POST) and `getCommonLabel` (GET) are the two exceptions to the old verb rule. A response refused as too large now also sets `outcomeUnknown` on a write: the status is unknown at that point, and a 200 write may already have happened. A malformed 2xx write body does not set it, because the response was received. The raw `client.get/post/...` front door keeps the verb rule.
