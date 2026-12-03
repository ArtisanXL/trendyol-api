# Validate input strictly, parse responses leniently

Request inputs are checked locally against documented hard limits only; undocumented rules are never guessed, because rejecting a valid request is worse than letting Trendyol reject it. Responses are parsed leniently (unknown fields dropped, statuses kept as plain strings) because Trendyol sends values its docs do not list; only a structurally unusable body throws `TrendyolMalformedResponseError`.

Where the docs state nothing, the few local rules that exist come from stage's observed refusals or from a conservative cap of ours, and each is named as such in the method's JSDoc and in `docs/endpoints.md`: the 100-item cap of `deleteProducts`, the 1000-item cap of `unlockProducts`, the positive `deci` and `boxQuantity` of `updateBoxInfo`, `shipmentCompanyId` left optional although stage demands it, and the `listPrice >= salePrice` check of `updatePriceAndInventory`.
