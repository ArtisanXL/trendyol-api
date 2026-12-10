# Contributing

Thanks for taking the time to contribute to `@artisanxl/trendyol-api`. By taking part you agree to
follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to contribute

- **Report a bug** with the [bug report form](https://github.com/ArtisanXL/trendyol-api/issues/new?template=bug_report.yml).
- **Propose a feature or an endpoint** with the [feature request form](https://github.com/ArtisanXL/trendyol-api/issues/new?template=feature_request.yml).
  For larger changes, open an issue first so we can agree on the approach.
- **Improve the docs.**

Security vulnerabilities must **not** be reported in public issues; see [SECURITY.md](SECURITY.md).
For questions, see [SUPPORT.md](SUPPORT.md).

## Development setup

Requirements: Node >= 22 (CI runs 22, 24 and 26; `.nvmrc` pins 24), pnpm 12 and git.

```bash
pnpm install
pnpm typecheck
pnpm lint          # Biome; `pnpm format` fixes what it can
pnpm test          # Vitest
pnpm build         # tsdown -> dist/
pnpm verify        # all of the above
```

Layout: `src/` is the library, `test/` the Vitest tests. `src/testing/` holds the fake Trendyol, its reply
helpers, the virtual clock and the live captures, all published through the `./testing` entry. Tests never
call the real Trendyol API and never wait on the wall clock: build the client from `createFakeTrendyol()`
(spread its `clientOptions()`, which bring the fake `fetch` and its virtual clock), script replies on it and
call `assertDone()` at the end (see "Testing" in the README and ADR-0011).

## Commits and pull requests

The changelog and version numbers are generated from commit messages, so this project uses
[Conventional Commits](https://www.conventionalcommits.org/). Pull requests are squash-merged, so
**the PR title is what counts** (CI checks it).

| Type                                       | Effect on the release        | Changelog section                  |
| ------------------------------------------ | ---------------------------- | ---------------------------------- |
| `feat`                                     | patch bump (while below 1.0) | Features                           |
| `fix`                                      | patch bump                   | Bug Fixes                          |
| `perf`, `revert`, `deps`                   | patch bump                   | Performance, Reverts, Dependencies |
| `docs`                                     | no bump                      | Documentation                      |
| `refactor`, `test`, `build`, `ci`, `chore` | no bump                      | hidden                             |

Mark breaking changes with `!` (`feat!: ...`) or a `BREAKING CHANGE:` footer. While below 1.0, a breaking
change is a minor bump and nothing else is, so a `^0.x.0` range picks up every non-breaking release.

Before opening a PR, run `pnpm verify` and add or update tests for changed behaviour.

## Releases

Releases are automated with [release-please](https://github.com/googleapis/release-please). Do not
bump the version or edit `CHANGELOG.md` by hand.

1. Merging Conventional Commits to `main` keeps a "release PR" up to date. It holds the next
   version and the changelog entry.
2. Merging that PR creates the git tag and the GitHub release, then publishes to npm with
   provenance (`.github/workflows/release.yml`).
