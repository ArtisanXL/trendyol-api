# Stage-only APIs live in a separate entry that refuses Trendyol production hosts

The test-order endpoints are exposed from `@artisanxl/trendyol-api/stage` as `StageApi`, never from the main export or `TrendyolClient`. `new StageApi(client)` throws `TrendyolConfigError` when the client's `baseUrl` points at Trendyol production, so no request can be built.

## The guard

- It is a denylist by hostname on the client's `baseUrl`: the hostname is lower-cased and trailing dots are removed (`apigw.trendyol.com.` and `apigw.trendyol.com%2e` both normalise to the production host), then any host equal to `trendyol.com` or ending in `.trendyol.com` is refused, except exactly `stageapigw.trendyol.com`. A forwarder host is not under `trendyol.com`, so it passes; the library knows nothing about forwarders (ADR-0001). `apigw.trendyol.com.evil.com` is not under `trendyol.com` and also passes: that host is the caller's own choice.
- It runs once, in the constructor. This is sound because `TrendyolClient` builds every URL from the private `#baseUrl`, which never changes. `client.baseUrl` is a read-only getter over that field, and the guard calls the prototype getter directly, so an own property defined on the instance cannot steer it. `StageApi` also refuses anything that is not a real `TrendyolClient`.
- Outcome of the review of the first version: the original exact-match list let a trailing-dot host through, and the guard read a public, assignable `baseUrl` copy. Both are fixed by the rules above.

## Residual risk (deliberate)

The guard looks at `baseUrl` only. A custom `fetch`, client-level `headers`, or a forwarder that redirects traffic to production is out of its scope: the issue asks for a pure string comparison without forwarder knowledge, and the library cannot see where a custom transport sends a request. Do not point a stage client at such a transport with production credentials.

The manual stage smoke script `scripts/stage-write-smoke.mjs` is never run by vitest or CI (ADR-0008).
