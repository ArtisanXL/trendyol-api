export interface RateLimit {
  /** Maximum requests per endpoint inside one window. */
  limit: number;
  windowMs: number;
}

/** Trendyol allows 50 requests per 10 seconds per endpoint. */
export const DEFAULT_RATE_LIMIT: RateLimit = { limit: 50, windowMs: 10_000 };

class Window {
  readonly #stamps: number[] = [];
  #last: number | undefined;

  waitMs(now: number, { limit, windowMs }: RateLimit, minIntervalMs: number): number {
    while (this.#stamps.length > 0 && (this.#stamps[0] as number) <= now - windowMs) {
      this.#stamps.shift();
    }
    const windowWait =
      this.#stamps.length < limit ? 0 : (this.#stamps[0] as number) + windowMs - now;
    const intervalWait = this.#last === undefined ? 0 : this.#last + minIntervalMs - now;
    return Math.max(windowWait, intervalWait);
  }

  record(now: number): void {
    this.#stamps.push(now);
    this.#last = now;
  }
}

/** One sliding window a request must pass through. */
export interface PacingWindow {
  key: string;
  rateLimit: RateLimit;
  minIntervalMs: number | undefined;
}

/** Sliding-window pacing, tracked separately for every key. */
export class Pacer {
  readonly #windows = new Map<string, Window>();
  readonly #now: () => number;
  readonly #sleep: (ms: number) => Promise<void>;

  constructor(now: () => number, sleep: (ms: number) => Promise<void>) {
    this.#now = now;
    this.#sleep = sleep;
  }

  /** Waits until the key's sliding window has room and `minIntervalMs` has passed since its last call. */
  async acquire(key: string, rateLimit: RateLimit, minIntervalMs = 0): Promise<void> {
    let window = this.#windows.get(key);
    if (!window) {
      window = new Window();
      this.#windows.set(key, window);
    }
    for (;;) {
      const now = this.#now();
      const wait = window.waitMs(now, rateLimit, minIntervalMs);
      if (wait <= 0) {
        window.record(now);
        return;
      }
      await this.#sleep(wait);
    }
  }
}

const TIERS = ["50k", "75k", "150k", "500k", "unlimited"] as const;

export type PacingTier = (typeof TIERS)[number];

export const PACING_WINDOW_MS = 60_000;
export const DEFAULT_PACING_TIER: PacingTier = "50k";

/**
 * Requests per minute per service group, by listing tier (docs/endpoints.md, ADR-0007). `null` means
 * Trendyol documents no limit for that tier.
 */
export const PACING_GROUPS: Readonly<Record<string, Readonly<Record<PacingTier, number | null>>>> =
  {
    "product-read": { "50k": 1000, "75k": 1250, "150k": 1500, "500k": 1750, unlimited: 2000 },
    "product-write": { "50k": 200, "75k": 300, "150k": 400, "500k": 500, unlimited: 600 },
    "inventory-price-write": {
      "50k": 350,
      "75k": 500,
      "150k": 1000,
      "500k": 1500,
      unlimited: 2000,
    },
    "order-package-status": { "50k": 300, "75k": 300, "150k": 500, "500k": null, unlimited: null },
    "order-split": { "50k": 100, "75k": 100, "150k": 200, "500k": null, unlimited: null },
    "order-alt-delivery-final": {
      "50k": 1000,
      "75k": 1000,
      "150k": 1500,
      "500k": null,
      unlimited: null,
    },
    "common-label": { "50k": 100, "75k": 100, "150k": 100, "500k": 100, unlimited: 100 },
    "claims-approve": { "50k": 5, "75k": 5, "150k": 5, "500k": 5, unlimited: 5 },
    "claims-issue": { "50k": 5, "75k": 5, "150k": 5, "500k": 5, unlimited: 5 },
    "qna-read": { "50k": 1000, "75k": 1000, "150k": 1000, "500k": 1000, unlimited: 1000 },
    "qna-answer": { "50k": 500, "75k": 500, "150k": 500, "500k": 500, unlimited: 500 },
  };

/** Client option: the listing tier and per-group overrides (`false` turns one group's pacing off). */
export interface PacingOptions {
  /** Listing tier that picks the built-in group limits. Default `"50k"`. */
  tier?: PacingTier;
  /** Replaces the limit of a group; `windowMs` defaults to one minute. */
  groups?: Record<string, { limit: number; windowMs?: number } | false>;
}

/** Per-request pacing: one window keyed by `group` (shared by every endpoint of that group). */
export interface PacingSpec {
  /**
   * Window key. Use a service group (`"product-write"`) or a fixed endpoint template, never a resolved
   * path, so per-id paths do not grow the pacer's map.
   */
  group: string;
  /** Used when neither a client override nor the built-in table knows the group. */
  limit?: number;
  /** Defaults to one minute. */
  windowMs?: number;
}

export function isPacingTier(value: unknown): value is PacingTier {
  return TIERS.includes(value as PacingTier);
}

/** The limit that applies to a group, or `undefined` when it is not paced. */
export function resolvePacingLimit(
  spec: PacingSpec,
  options: PacingOptions | undefined,
): RateLimit | undefined {
  const override = options?.groups?.[spec.group];
  if (override === false) return undefined;
  if (override) return { limit: override.limit, windowMs: override.windowMs ?? PACING_WINDOW_MS };
  const builtIn = PACING_GROUPS[spec.group]?.[options?.tier ?? DEFAULT_PACING_TIER];
  const limit = builtIn !== undefined ? builtIn : spec.limit;
  if (limit === null || limit === undefined) return undefined;
  return { limit, windowMs: spec.windowMs ?? PACING_WINDOW_MS };
}
