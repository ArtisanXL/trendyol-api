# Write methods are `@experimental` until verified on stage

The write-endpoint docs have gaps and contradictions (see `docs/endpoints.md`), so a test built from the docs only proves the code matches the docs. Each write method stays `@experimental` until run against stage. Live stage checks are manual scripts only, never vitest and never CI, because stage credentials do not belong in CI.
