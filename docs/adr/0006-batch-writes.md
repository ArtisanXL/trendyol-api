# Batch writes return a `batchRequestId`; item failures are data

Asynchronous product writes return `{ batchRequestId }`; `getBatchRequestResult` reads the outcome and an opt-in `waitForBatch` polls until the batch finishes. The batch status enum has no failed value, so a batch with failed items is a successful call and per-item failures are returned as data, never thrown. Trendyol keeps results for 4 hours.

Stage can answer `COMPLETED` while `items` is still empty, and some stage batches (stock and price) carry no top-level `status` at all; such a batch counts as done once it lists `itemCount` items and none is still `IN_PROGRESS`. So `COMPLETED` alone does not end polling: `waitForBatch` waits until every item announced by `itemCount` is listed, and stops after 5 polls in a row with an unchanged item count (for example once Trendyol has expired the result) by returning the last result, which may list fewer items than `itemCount`.

Amended 2026-12-10 (#64): no change of decision; these completion rules and the polling loop now live in `src/batch-completion.ts`, apart from `waitForBatch`.
