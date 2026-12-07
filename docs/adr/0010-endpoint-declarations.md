# Declare each endpoint once, and call it through one executor

Each Trendyol endpoint is a frozen data object built by `defineEndpoint`: method, path template (`{name}` placeholders, typed params), `kind` (`read` or `write`), `pacing` and `response` (`json(schema)`, `noBody`, or the `raw(parse)` escape hatch). `callEndpoint(client, endpoint, input, options)` hands it to the client, which does everything else: path building (ADR-0004), pacing keyed by the template (ADR-0007), the kind policy for `outcomeUnknown` (ADR-0002), 429 retry, error mapping and the single `TrendyolMalformedResponseError` throw (ADR-0003).

## Why

Before, every `*Api` method re-assembled these facts around an untyped `request`, and the client guessed two of them wrong: kind from the HTTP verb, and the pacing key from the resolved path (one window per id, never evicted). `kind` and `pacing` are now required, so a declaration cannot silently fall back to either guess.

## Decisions

- The executor is symbol-keyed (`client[EXECUTE]`), so it is not public API and `TrendyolClient` gains no `call` method. `endpoint.ts` is not in `package.json` `exports`.
- The raw `client.get/post/...` front door stays with the verb rule and a resolved-path default key. `RequestOptions.pacingKey` and `minIntervalMs` are removed (breaking, 0.x): both now live on the declaration only. `pagedListing` takes already-parsed pages, and `write-input.ts` is gone.
- `CallOptions` (`signal`, `retry`) is the same for reads and writes and is exported as `WriteOptions`.
- Rejected: extra `RequestOptions` fields (the template is written twice), and a callable endpoint with a `SendPlan` (the same "pass the right key and kind" burden moves to an internal interface).
- `[EXECUTE]` is marked `@internal` and `tsconfig.json` sets `stripInternal`, so it does not appear in the built `.d.ts`; `tsc` and `pnpm build` both pass with it.
