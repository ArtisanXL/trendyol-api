# Writes retry only on 429

Only HTTP 429 is retried automatically on non-GET requests. 5xx, 504 and timeouts are never retried, because the server may already have applied the write and a retry could duplicate it. Errors caused by a timeout or network failure carry `outcomeUnknown: true` so callers know the write may have happened and can reconcile. Every call accepts `retry: false` to disable even the 429 retry.

## Consequences

Reads keep their existing retry behaviour. Callers own reconciliation after `outcomeUnknown`, usually by reading the resource back.
