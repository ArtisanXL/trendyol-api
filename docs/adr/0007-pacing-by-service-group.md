# Write pacing is per service group, defaulting to the 50k listing tier

Trendyol's published limits are shared per service group, not per path, so pacing keys on the group: several paths of one group would otherwise exceed it together and trigger 429s. Defaults match the 50k listing tier and the caller can override the tier. The group table is in `docs/endpoints.md`.
