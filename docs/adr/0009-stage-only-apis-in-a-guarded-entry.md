# Stage-only APIs live in a separate entry that refuses the production host

The test-order endpoints are exposed from `@artisanxl/trendyol-api/stage` as `StageApi`, never from the main export or `TrendyolClient`. `new StageApi(client)` throws `TrendyolConfigError` when the client's `baseUrl` hostname is a production host, so no request can be built. The check is on the hostname only: a forwarder host passes, because the library knows nothing about forwarders (ADR-0001). The manual stage smoke script `scripts/stage-write-smoke.mjs` is never run by vitest or CI (ADR-0008).
