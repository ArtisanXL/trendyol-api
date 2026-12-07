# Validate input strictly, parse responses leniently

Request inputs are checked locally against documented hard limits only; undocumented rules are never guessed, because rejecting a valid request is worse than letting Trendyol reject it. Responses are parsed leniently (unknown fields dropped, statuses kept as plain strings) because Trendyol sends values its docs do not list; only a structurally unusable body throws `TrendyolMalformedResponseError`.

Where the docs state nothing, the few local rules that exist come from stage's observed refusals or from a conservative cap of ours, and each is named as such in the method's JSDoc and in `docs/endpoints.md`: the 100-item cap of `deleteProducts`, the 1000-item cap of `unlockProducts`, the positive `deci` and `boxQuantity` of `updateBoxInfo`, `shipmentCompanyId` left optional although stage demands it, and (until 2026-12-07) the `listPrice >= salePrice` check of `updatePriceAndInventory`.

Amended 2026-12-07 (#43): the `listPrice >= salePrice` check of `updatePriceAndInventory` is removed. The docs state no such hard limit, and only documented hard limits are enforced locally.

Amended 2026-12-07 (#45): the `TrendyolMalformedResponseError` throw lives once, in the endpoint executor (`callEndpoint`, `json(schema)`), not in each `*Api` method. `raw(parse)` is the one exception: it hands the payload over untouched, for results that must never throw because the write already happened, such as `parseSplitResult`.
