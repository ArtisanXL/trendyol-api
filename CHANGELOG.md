# Changelog

## [0.6.0](https://github.com/ArtisanXL/trendyol-api/compare/v0.5.0...v0.6.0) (2026-12-10)


### ⚠ BREAKING CHANGES

* stop setting outcomeUnknown on an oversized 2xx write answer ([#109](https://github.com/ArtisanXL/trendyol-api/issues/109)) (#113)
* add writeAccepted to report an unreadable 2xx write answer as an accepted write ([#111](https://github.com/ArtisanXL/trendyol-api/issues/111))
* apply one leniency rule to every response schema ([#63](https://github.com/ArtisanXL/trendyol-api/issues/63)) (#103)
* narrow the public surface and give sub-modules an internal client context ([#97](https://github.com/ArtisanXL/trendyol-api/issues/97))
* an oversized non-2xx response now rejects with TrendyolApiError (or its 401, 403 or 429 subclass) and body undefined, instead of TrendyolResponseTooLargeError.

### Features

* accept call options (signal, retry) on every non-paged read ([#105](https://github.com/ArtisanXL/trendyol-api/issues/105)) ([12a45ac](https://github.com/ArtisanXL/trendyol-api/commit/12a45acb83f0d8bf1564aad0f942d6d5dc947e2a))
* add a clock client option for time, sleeps and per-attempt timeouts ([1120ec1](https://github.com/ArtisanXL/trendyol-api/commit/1120ec11adaccb179e2c4caa3910e41c073dfebd))
* add a fake Trendyol, reply helpers and a virtual clock to ./testing ([1120ec1](https://github.com/ArtisanXL/trendyol-api/commit/1120ec11adaccb179e2c4caa3910e41c073dfebd))
* add writeAccepted to report an unreadable 2xx write answer as an accepted write ([#111](https://github.com/ArtisanXL/trendyol-api/issues/111)) ([e695765](https://github.com/ArtisanXL/trendyol-api/commit/e695765314d25a0fdf8d133d6b3540c9d1e35233))
* add writeOutcome to classify an error thrown by a write ([#108](https://github.com/ArtisanXL/trendyol-api/issues/108)) ([#112](https://github.com/ArtisanXL/trendyol-api/issues/112)) ([956bc44](https://github.com/ArtisanXL/trendyol-api/commit/956bc44370d514df1ecbbec5738b5043df77c34f))
* apply one leniency rule to every response schema ([#63](https://github.com/ArtisanXL/trendyol-api/issues/63)) ([#103](https://github.com/ArtisanXL/trendyol-api/issues/103)) ([23afc83](https://github.com/ArtisanXL/trendyol-api/commit/23afc83ba616af51eb7e2babc768e213c5979b68))
* declare paging on endpoint declarations and pass signal through iterations ([#89](https://github.com/ArtisanXL/trendyol-api/issues/89)) ([d320782](https://github.com/ArtisanXL/trendyol-api/commit/d320782b0742881c89ad46f02fc8cccb4f036948))
* keep whoPays, deci, fastDelivery and fastDeliveryType on order packages ([#56](https://github.com/ArtisanXL/trendyol-api/issues/56)) ([afcc00b](https://github.com/ArtisanXL/trendyol-api/commit/afcc00bd661630e53514475532ddf44af1c755ca))
* make endpoint declarations the single source for docs, drift tests and verification state ([#95](https://github.com/ArtisanXL/trendyol-api/issues/95)) ([f7e519d](https://github.com/ArtisanXL/trendyol-api/commit/f7e519d41b9c4ac78af0e3a64840f2a5674fd937))
* narrow the public surface and give sub-modules an internal client context ([#97](https://github.com/ArtisanXL/trendyol-api/issues/97)) ([9807a03](https://github.com/ArtisanXL/trendyol-api/commit/9807a033fe3e579ffa4953009df5e1c4afc021c7))
* report forgiven response values through onForgivenField ([#107](https://github.com/ArtisanXL/trendyol-api/issues/107)) ([930e2e6](https://github.com/ArtisanXL/trendyol-api/commit/930e2e6377997b5f2950992685d1f1d9d3b4df11))
* stop setting outcomeUnknown on an oversized 2xx write answer ([#109](https://github.com/ArtisanXL/trendyol-api/issues/109)) ([#113](https://github.com/ArtisanXL/trendyol-api/issues/113)) ([7dd4c05](https://github.com/ArtisanXL/trendyol-api/commit/7dd4c0501679f6cd2743f1eee3a66e434f7ddc94))


### Bug Fixes

* accept line ids as read and refuse unsafe integers in numeric path parameters ([#86](https://github.com/ArtisanXL/trendyol-api/issues/86)) ([0636c09](https://github.com/ArtisanXL/trendyol-api/commit/0636c091a51dcc8fc5038f6e16542c3753f8e9d7))
* make the date window and storefront headers shared input rules ([#85](https://github.com/ArtisanXL/trendyol-api/issues/85)) ([1fe6388](https://github.com/ArtisanXL/trendyol-api/commit/1fe6388a75439103a59f2d8fdc4d013e63507f9a))
* reject at once when the caller aborts during a retry backoff or pacing wait ([1120ec1](https://github.com/ArtisanXL/trendyol-api/commit/1120ec11adaccb179e2c4caa3910e41c073dfebd))
* send raw calls through the executor and acquire pacing windows atomically ([#58](https://github.com/ArtisanXL/trendyol-api/issues/58)) ([#83](https://github.com/ArtisanXL/trendyol-api/issues/83)) ([3971b3d](https://github.com/ArtisanXL/trendyol-api/commit/3971b3d62c99d72613c33e7976e2b2d673ce806c))
* surface the status error when a non-2xx body is over the size cap ([#82](https://github.com/ArtisanXL/trendyol-api/issues/82)) ([2882cc9](https://github.com/ArtisanXL/trendyol-api/commit/2882cc9a32145de77d7cb45e5d4676512a102957))


### Documentation

* add operation and experimental to the glossary ([#94](https://github.com/ArtisanXL/trendyol-api/issues/94)) ([ab0d077](https://github.com/ArtisanXL/trendyol-api/commit/ab0d0772bbb480bde3e74c3659ce751fda8c2ebe))
* add paged read, page token and stream cursor to the glossary ([#88](https://github.com/ArtisanXL/trendyol-api/issues/88)) ([a7988e0](https://github.com/ArtisanXL/trendyol-api/commit/a7988e0525ff55c7330a659ac6c41ce998874858))
* define accepted write in the glossary ([#101](https://github.com/ArtisanXL/trendyol-api/issues/101)) ([#110](https://github.com/ArtisanXL/trendyol-api/issues/110)) ([910da78](https://github.com/ArtisanXL/trendyol-api/commit/910da78318d0b5f2715caa7f6cdfd213880487aa))
* define identity, structural and forgiving fields and amend ADR-0003 with one leniency rule ([#99](https://github.com/ArtisanXL/trendyol-api/issues/99)) ([92f103e](https://github.com/ArtisanXL/trendyol-api/commit/92f103ead6a922eb31d4b5dc371d1d354339792e))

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
