# Write methods are `@experimental` until verified on stage

The write-endpoint docs have gaps and contradictions (see `docs/endpoints.md`), so a test built from the docs only proves the code matches the docs. Each write method is `@experimental` until it has been run against stage and its gaps are closed. All write methods have now been run on stage (2026-12-03); the amendment below records which keep the tag after the 2026-12-07 probes (issues #37, #38 and #39). Live stage checks are manual scripts only, never vitest and never CI, because stage credentials do not belong in CI.

## Amendment, 2026-12-07: when the tag drops

A method loses `@experimental` once a success path (a 2xx that does what the method promises) was observed on stage at least once; the JSDoc then records the observed conditions and limits, and docs/endpoints.md ("Stage verification (2026-12-07)") holds the details. The tag is kept when one documented path or parameter set was never accepted (or its effect never seen), even if other paths of the same method work. Stage behaviour changes over time, so every note is dated.

Dropped on 2026-12-07 (probes for #37, #38, #39):

- Products: `createProducts` (real attribute values, SUCCESS items), `deleteProducts` (approved, archived product deleted), `archiveProducts` (archive and un-archive both succeeded), `createBrand`, `updateVariantBulk`.
- Orders: `splitPackageByLines`, `splitPackageByQuantity`, `manualReturnByPackageId`, `manualReturnByTrackingNumber`, `manualDeliverByPackageId` and `manualDeliverByTrackingNumber` (200 on 2026-12-03 only; 2026-12-07 saw business-rule 400s), `changeCargoProvider` (`ARASMP` 200 several times; the recorded TEX 409 and status-not-eligible 400 limits stay in the JSDoc), `createCommonLabel` (200 for Aras packages, but not every time and for an unidentified reason), `getCommonLabel`.
- Invoices: `sendInvoiceLink` (201 and 409 seen).
- Claims: `createClaim`, `approveClaimLineItems`.

Still `@experimental`, and why:

- `unlockProducts`: the unlock batch of a real locked product stays `IN_PROGRESS` (#37).
- `updateContentBulk`: the audit says `FAIL` / "Product Not Found"; no effect seen on an on-sale product (#37).
- `getUpdateAudits`: 200 only with a `status` filter; the call without one answers 500 (#37).
- `updateLaborCosts`: stage only refuses it, since the test-order gateway cannot make an eligible category (#38).
- `processAlternativeDelivery`: the physical path answers 200, the digital parameter set (`digitalCode`) was never accepted (#38).
- `createClaimIssue`: 200 for many reasons, but reason 1651 was never accepted (#39).
- Not part of these probes, so unchanged: the other write methods (price and inventory, unapproved update, delivery info, batch reads, buybox, status, box info, warehouse, cancel, delivered-by-service, delete/upload invoice, webhooks, questions, test-order helpers).

## Amendment, 2026-12-10: stage helpers and webhooks (#92)

No new stage run. The rule above is applied to what the 2026-12-03 runs already recorded (the README "Stage test orders" section and docs/endpoints.md "Webhooks").

Dropped on 2026-12-10:

- `StageApi` (the class-level tag) and its three methods, `createTestOrder`, `updateTestOrderStatus` and `moveTestClaimToWaitingInAction`: all three worked on stage on 2026-12-03, and test orders made with them were the fixtures of every later probe, so each effect was seen many times.
- `webhooks.list`: items were listed, including the webhooks just created.
- `webhooks.create`: 201 `{ id }`, and the new webhook was listed back.
- `webhooks.update`: the full-replacement effect was seen (an omitted `subscribedStatuses` was listed back as all statuses; the stored `username` stayed).

Kept on 2026-12-10, each with a one-line reason in its JSDoc:

- `webhooks.delete`, `webhooks.activate`, `webhooks.deactivate`: stage answered 200 with an empty body (and activating an active webhook was a 200 no-op), but no effect was recorded: neither a deleted webhook missing from `list()` nor a status change to `ACTIVE` or `PASSIVE`. A later stage smoke run that records these effects can drop the tag.

Still `@experimental` after this amendment:

- `unlockProducts`, `updateContentBulk`, `getUpdateAudits` (#37), `updateLaborCosts`, `processAlternativeDelivery` (#38), `createClaimIssue` (#39), for the reasons in the 2026-12-07 amendment.
- `webhooks.delete`, `webhooks.activate`, `webhooks.deactivate` (above).
- Not yet reviewed against this rule, so unchanged: price and inventory, unapproved update, delivery info, batch reads, buybox, status, box info, warehouse, cancel, delivered-by-service, delete/upload invoice, questions.

## Amendment, 2026-12-10: the live list is the verification-state table (#93)

The "Still `@experimental`" lists above are a record of each amendment, no longer the live list. The live list is the [verification state table](../endpoints.md#verification-state) in docs/endpoints.md: one row per operation with its library method, its state (`experimental` or `verified`), and for an experimental operation the reason and the tracking issue. The state is recorded per operation, not per method, in the internal endpoint registry (`src/endpoint-registry.ts`, ADR-0010), so `processAlternativeDelivery` is verified while `processAlternativeDeliveryDigital`, which shares its declaration, is experimental. The library method `orders.processAlternativeDelivery` therefore keeps its `@experimental` tag, as listed in the 2026-12-10 (#92) amendment above: the tag belongs to the method, and the method also sends the experimental `processAlternativeDeliveryDigital` operation (with `digitalCode`). It drops the tag once that operation is verified. The state is not a declaration field, so the reason strings never reach the published bundle.

`test/endpoint-registry.docs.test.ts` checks the table against the registry in both directions, and `test/endpoint-registry.jsdoc.test.ts` the JSDoc tags: a method carries `@experimental` if, and only if, an operation it sends is experimental; methods with no operation of their own (the `iterate*` methods, `waitForBatch`, the deprecated `seller.getWebhooks`) follow the operation named for them in the test; `StageApi` carries the class-level tag only if a stage operation is experimental. The README mentions the tag in one paragraph that points to the table. A change of state is now one registry edit, plus the JSDoc tag and the table row the test then asks for. The dated stage notes in the JSDoc and the docs stay unchecked prose.
