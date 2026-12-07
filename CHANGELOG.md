# Changelog

## [0.5.0](https://github.com/ArtisanXL/trendyol-api/compare/v0.4.1...v0.5.0) (2026-12-07)


### ⚠ BREAKING CHANGES

* RequestOptions no longer accepts pacingKey or minIntervalMs; declared endpoints key their pacing windows by path template. WriteCallOptions is now a type alias of WriteOptions (declaration merging no longer works) and WriteCallOptions and ProductWriteOptions are deprecated.
* PacingSpec lost its `limit` and `windowMs` fields and `group` is now the closed PacingGroup union instead of `string`; `pacing.groups` keys are typed the same way and unknown keys throw at construction. A `webhooks` override without `windowMs` changes from 1 min to 10 s.

### Features

* make the service-group table the only source of pacing group names ([#48](https://github.com/ArtisanXL/trendyol-api/issues/48)) ([6d18b41](https://github.com/ArtisanXL/trendyol-api/commit/6d18b410db041a485e54944ad91884d2a51a1e58))
* remove pacingKey and minIntervalMs from RequestOptions and finish endpoint declarations ([#54](https://github.com/ArtisanXL/trendyol-api/issues/54)) ([540d2fd](https://github.com/ArtisanXL/trendyol-api/commit/540d2fd94b3df856a0d0adc42ae4be38218c29f0))


### Documentation

* record stage verification findings and drop verified [@experimental](https://github.com/experimental) tags ([#55](https://github.com/ArtisanXL/trendyol-api/issues/55)) ([fb7b3f4](https://github.com/ArtisanXL/trendyol-api/commit/fb7b3f43f00abc3ed023d0bf982e67a5c1b69e30))

## [0.4.1](https://github.com/ArtisanXL/trendyol-api/compare/v0.4.0...v0.4.1) (2026-12-03)


### Documentation

* reconcile README and endpoint docs after 0.4.0 ([#42](https://github.com/ArtisanXL/trendyol-api/issues/42)) ([757b31c](https://github.com/ArtisanXL/trendyol-api/commit/757b31c0e997875497448886551d258a608daee3))

## [0.4.0](https://github.com/ArtisanXL/trendyol-api/compare/v0.3.0...v0.4.0) (2026-12-03)


### Features

* stock/price update, batch result polling and buybox ([#17](https://github.com/ArtisanXL/trendyol-api/issues/17)) ([#29](https://github.com/ArtisanXL/trendyol-api/issues/29)) ([71fad84](https://github.com/ArtisanXL/trendyol-api/commit/71fad84eece009bc4dd497a71edf9e489e72a3b6))
* order fulfilment writes, invoices and common label ([#18](https://github.com/ArtisanXL/trendyol-api/issues/18)) ([#32](https://github.com/ArtisanXL/trendyol-api/issues/32)) ([71fad84](https://github.com/ArtisanXL/trendyol-api/commit/71fad84eece009bc4dd497a71edf9e489e72a3b6))
* product create and update writes ([#19](https://github.com/ArtisanXL/trendyol-api/issues/19)) ([#31](https://github.com/ArtisanXL/trendyol-api/issues/31)) ([71fad84](https://github.com/ArtisanXL/trendyol-api/commit/71fad84eece009bc4dd497a71edf9e489e72a3b6))
* webhook CRUD in a webhooks group; `seller.getWebhooks` is deprecated in favour of `webhooks.list` and will be removed in 0.5.0 ([#22](https://github.com/ArtisanXL/trendyol-api/issues/22)) ([#34](https://github.com/ArtisanXL/trendyol-api/issues/34)) ([71fad84](https://github.com/ArtisanXL/trendyol-api/commit/71fad84eece009bc4dd497a71edf9e489e72a3b6))
* claim writes and customer questions ([#21](https://github.com/ArtisanXL/trendyol-api/issues/21)) ([#33](https://github.com/ArtisanXL/trendyol-api/issues/33)) ([71fad84](https://github.com/ArtisanXL/trendyol-api/commit/71fad84eece009bc4dd497a71edf9e489e72a3b6))
* package split and alternative delivery writes ([#23](https://github.com/ArtisanXL/trendyol-api/issues/23)) ([#35](https://github.com/ArtisanXL/trendyol-api/issues/35)) ([71fad84](https://github.com/ArtisanXL/trendyol-api/commit/71fad84eece009bc4dd497a71edf9e489e72a3b6))
* product housekeeping writes ([#20](https://github.com/ArtisanXL/trendyol-api/issues/20)) ([#36](https://github.com/ArtisanXL/trendyol-api/issues/36)) ([71fad84](https://github.com/ArtisanXL/trendyol-api/commit/71fad84eece009bc4dd497a71edf9e489e72a3b6))
* stage-only test-order APIs behind a guarded entry ([#24](https://github.com/ArtisanXL/trendyol-api/issues/24)) ([#30](https://github.com/ArtisanXL/trendyol-api/issues/30)) ([71fad84](https://github.com/ArtisanXL/trendyol-api/commit/71fad84eece009bc4dd497a71edf9e489e72a3b6))
* write-request infrastructure ([#16](https://github.com/ArtisanXL/trendyol-api/issues/16)) ([#28](https://github.com/ArtisanXL/trendyol-api/issues/28)) ([71fad84](https://github.com/ArtisanXL/trendyol-api/commit/71fad84eece009bc4dd497a71edf9e489e72a3b6))


### Documentation

* add write-endpoint ADRs, glossary and endpoint spec table ([#26](https://github.com/ArtisanXL/trendyol-api/issues/26)) ([3122d7f](https://github.com/ArtisanXL/trendyol-api/commit/3122d7f3aa78201e29d91fc7f6f8103e28d887ec))

## [0.3.0](https://github.com/ArtisanXL/trendyol-api/compare/v0.2.1...v0.3.0) (2026-12-03)


### Features

* add opt-in maxLookbackDays client option ([#13](https://github.com/ArtisanXL/trendyol-api/issues/13)) ([9323f06](https://github.com/ArtisanXL/trendyol-api/commit/9323f0616a8f088649bce22b3352acdbdf357d1d))

## [0.2.1](https://github.com/ArtisanXL/trendyol-api/compare/v0.2.0...v0.2.1) (2026-12-02)


### Bug Fixes

* expose sanitized live captures as ./testing ([#11](https://github.com/ArtisanXL/trendyol-api/issues/11)) ([25e3ec5](https://github.com/ArtisanXL/trendyol-api/commit/25e3ec520b44757bdcc9f84fc2cbb95c6409e8e7))

## [0.2.0](https://github.com/ArtisanXL/trendyol-api/compare/v0.1.0...v0.2.0) (2026-12-01)


### Features

* add read-only order, claim, finance, catalog and seller reference endpoints ([#7](https://github.com/ArtisanXL/trendyol-api/issues/7)) ([9409869](https://github.com/ArtisanXL/trendyol-api/commit/940986951aca502ad1b30ec0a14b4a8592faea06))
* add retries, pacing and validated paginated product reads ([#4](https://github.com/ArtisanXL/trendyol-api/issues/4)) ([4afad16](https://github.com/ArtisanXL/trendyol-api/commit/4afad16ca1e1b50c24216d330c54c834d830ecf0))


### Bug Fixes

* avoid polynomial regex when trimming baseUrl slashes ([#9](https://github.com/ArtisanXL/trendyol-api/issues/9)) ([d8e12b8](https://github.com/ArtisanXL/trendyol-api/commit/d8e12b86003dd80b7efb2287d4c4311ed455e2f9))

## [0.1.0](https://github.com/ArtisanXL/trendyol-api/compare/v0.0.1...v0.1.0) (2026-12-01)


### Features

* initial Trendyol API client with project tooling ([9bf74ce](https://github.com/ArtisanXL/trendyol-api/commit/9bf74cef26aa2c01c40ed07eb16412c9adc299a1))
