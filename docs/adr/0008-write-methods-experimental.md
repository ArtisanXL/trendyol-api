# Write methods are `@experimental` until verified on stage

The write-endpoint docs have gaps and contradictions (see `docs/endpoints.md`), so a test built from the docs only proves the code matches the docs. Each write method is `@experimental` until it has been run against stage and its gaps are closed. All write methods have now been run on stage (2026-12-03); the amendment below records which keep the tag after the 2026-12-07 probes (issues #37, #38 and #39). Live stage checks are manual scripts only, never vitest and never CI, because stage credentials do not belong in CI.

## Amendment, 2026-12-07: when the tag drops

A method loses `@experimental` once a success path (a 2xx that does what the method promises) was observed on stage at least once; the JSDoc then records the observed conditions and limits, and docs/endpoints.md ("Stage verification (2026-12-07)") holds the details. The tag stays where stage only ever refused the call or never showed the effect. Stage behaviour changes over time, so every note is dated.

Dropped on 2026-12-07 (probes for #37, #38, #39):

- Products: `createProducts` (real attribute values, SUCCESS items), `deleteProducts` (approved, archived product deleted), `createBrand`, `updateVariantBulk`.
- Orders: `splitPackageByLines`, `splitPackageByQuantity`, `manualReturnByPackageId`, `manualReturnByTrackingNumber`, `manualDeliverByPackageId` and `manualDeliverByTrackingNumber` (200 on 2026-12-03 only; 2026-12-07 saw business-rule 400s), `createCommonLabel` (200 for Aras packages, but not every time and for an unidentified reason), `getCommonLabel`.
- Invoices: `sendInvoiceLink` (201 and 409 seen).
- Claims: `createClaim`, `approveClaimLineItems`.

Still `@experimental`, and why:

- `unlockProducts`: the unlock batch of a real locked product stays `IN_PROGRESS` (#37).
- `updateContentBulk`: the audit says `FAIL` / "Product Not Found"; no effect seen on an on-sale product (#37).
- `getUpdateAudits`: answers 500 without `status` (#37).
- `updateLaborCosts`: stage only refuses it, since the test-order gateway cannot make an eligible category (#38).
- `processAlternativeDelivery`: the physical path works, the digital one is blocked on business unit (#38).
- `createClaimIssue`: reason 1651 is never accepted on stage (#39).
- Not part of these probes, so unchanged: the other write methods (price and inventory, archive, unapproved update, delivery info, batch reads, buybox, status, box info, cargo provider, warehouse, cancel, delivered-by-service, delete/upload invoice, webhooks, questions, test-order helpers).
