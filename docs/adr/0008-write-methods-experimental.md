# Write methods are `@experimental` until verified on stage

The write-endpoint docs have gaps and contradictions (see `docs/endpoints.md`), so a test built from the docs only proves the code matches the docs. Each write method is `@experimental` until it has been run against stage and its gaps are closed. All write methods have now been run on stage (2026-12-03) and keep the tag for now: the success paths stage could not show are tracked in issues #37, #38 and #39. Live stage checks are manual scripts only, never vitest and never CI, because stage credentials do not belong in CI.
