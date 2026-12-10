# Test against a fake Trendyol at the `fetch` seam, on one injectable clock

Tests and library users share one test double: a fake Trendyol in `./testing` that the client talks to through its `fetch` option, the same seam the real HTTP adapter uses. The fake routes by method and path template, serves the live captures and scripts 429s, 5xx and stage-style errors. It runs on a virtual clock, also in `./testing`, that the client takes through a single `clock` option (`now`, `sleep(ms, signal?)`, `timeout(ms)`). No test waits on the wall clock.

## Why

Before, every test file built its own queue fake, fake clock and `json()` helper, and the client's per-attempt timeout came from the real `AbortSignal.timeout`, which no test could control. Timeout tests either waited on the wall clock or, like the old write-timeout infrastructure test, never reached the client's timeout path at all.

## Decisions

- **The fake sits at `fetch`, not inside the client.** It sees exactly what goes over the wire (method, URL, headers, body) and nothing internal, so tests stop spying on `client[EXECUTE]` and keep working when the client is refactored.
- **One `clock` option, not a timeout-only hook.** The timeout, the retry backoff, pacing and `client.wait` must all move on the same time line, or a test that fakes one of them sees the others run on real time. A separate `timeout` hook next to `now` and `sleep` would let them disagree. `clock` therefore owns all three, and combining it with the older `now` or `sleep` options throws `TrendyolConfigError`. `now` and `sleep` keep working on their own (non-breaking); `random` stays separate because it is not about time. The default is a real clock (`Date.now`, `setTimeout`, `AbortSignal.timeout`). `sleep` takes a signal, so `client.wait` rejects as soon as its signal aborts, even mid-sleep.
- **Only sleep timers drive auto-advance.** When a sleep is pending, the virtual clock yields one event-loop turn, jumps to the earliest due timer, fires only that one (equal deadlines in registration order) and yields again. A `timeout(ms)` timer fires when time passes its deadline, or when the clock is told a request is hanging (`hang`) and no sleep is pending. If timeouts drove time too, the timeout of a request that already finished would push `now` 30 seconds ahead after every call and corrupt pacing windows. The turn comes from `setImmediate` (or `setTimeout(fn, 0)`) captured when the module loads, so `vi.useFakeTimers()` cannot freeze the clock; the module has no Node-only imports, since `./testing` builds with `platform: "neutral"`. A manual mode (`auto: false` plus `advance(ms)`) lets a test stop part-way.
- **The fake's route table is its own.** It is written by hand from Trendyol's API documentation and must not import or derive from the endpoint declarations (`defineEndpoint`, ADR-0010). A route table generated from the declarations would agree with them by construction and could never catch a wrong method or path. A coverage test checks that every declaration has a route; an architecture test fails if the fake imports an endpoint module.
  The table lives in `src/testing/fake-routes.ts`. The coverage test (`test/fake-trendyol-coverage.test.ts`)
  wraps `defineEndpoint`, loads both entry points and sends one request per declaration through the fake.
- **Replies are plain data; anything else is a raw `Response`.** The helpers (`jsonResponse`, `status`,
  `rateLimited`, `stageError`, `networkError`, `hang`, `hangBody`, `delay`) describe an answer, and the fake
  builds a fresh `Response` each time, so one reply can back a whole route. Wire shapes the helpers cannot
  describe (opaque redirects, `status: 0`, oversized or malformed bodies) come from handlers or script steps
  returning a `Response`, without a helper per edge case.
- **A miss is loud twice.** An unknown route, an exhausted reply queue or a query no capture covers rejects
  `fetch` with a descriptive error and logs the request as `unmatched`. Because the client wraps anything
  `fetch` throws in `TrendyolNetworkError`, the rejection alone can be swallowed, so `assertDone()` fails on
  any unmatched request and on any scripted step that was never used.
- **Captures are the default answer of the reads they cover**, matched by path parameters and query (a
  request may only add `page`, `size` or `nextCursor`) and paged by `page` or `nextCursor`; other known routes
  answer 200 `{}`. The fake therefore ships every capture it serves, not only the exported ones, and
  `test/testing-entry.test.ts` scans them all for personal data.
- `createRecordingFetch` stays, not deprecated, for tests that only need to see requests.
