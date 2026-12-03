# Validate input strictly, parse responses leniently

Request inputs are checked locally against documented hard limits only; undocumented rules are never guessed, because rejecting a valid request is worse than letting Trendyol reject it. Responses are parsed leniently (unknown fields dropped, statuses kept as plain strings) because Trendyol sends values its docs do not list; only a structurally unusable body throws `TrendyolMalformedResponseError`.
