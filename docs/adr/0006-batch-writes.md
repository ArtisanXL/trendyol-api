# Batch writes return a `batchRequestId`; item failures are data

Asynchronous product writes return `{ batchRequestId }`; `getBatchRequestResult` reads the outcome and an opt-in `waitForBatch` polls until the batch finishes. The batch status enum has no failed value, so a batch with failed items is a successful call and per-item failures are returned as data, never thrown. Trendyol keeps results for 4 hours.
