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
