import { TrendyolConfigError } from "./errors.ts";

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
  readonly #sleep: (ms: number, signal?: AbortSignal) => Promise<void>;

  constructor(now: () => number, sleep: (ms: number, signal?: AbortSignal) => Promise<void>) {
    this.#now = now;
    this.#sleep = sleep;
  }

  /**
   * Waits until the key's sliding window has room and `minIntervalMs` has passed since its last call.
   * Rejects with `signal.reason` as soon as `signal` aborts, mid-wait included, without taking a slot.
   */
  async acquire(
    key: string,
    rateLimit: RateLimit,
    minIntervalMs = 0,
    signal?: AbortSignal,
  ): Promise<void> {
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
      await this.#sleep(wait, signal);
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
export const PACING_GROUPS = {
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
  // Our own default (Trendyol documents no webhook limit): untiered, 50 per 10 seconds (see GROUP_WINDOW_MS).
  webhooks: { "50k": 50, "75k": 50, "150k": 50, "500k": 50, unlimited: 50 },
} as const satisfies Record<string, Readonly<Record<PacingTier, number | null>>>;

/** Every service-group name the client paces by; the only source of group names. */
export type PacingGroup = keyof typeof PACING_GROUPS;

/** Window of a group whose limit is not per minute. Groups not listed use `PACING_WINDOW_MS`. */
export const GROUP_WINDOW_MS: Readonly<Partial<Record<PacingGroup, number>>> = {
  webhooks: 10_000,
};

/** Marker for `RequestOptions.pacing`: no service group, the per-endpoint default window applies. */
export const ENDPOINT_PACING = "per-endpoint" as const;
export type EndpointPacing = typeof ENDPOINT_PACING;

export function isPacingGroup(value: unknown): value is PacingGroup {
  return typeof value === "string" && Object.hasOwn(PACING_GROUPS, value);
}

/** Client option: the listing tier and per-group overrides (`false` turns one group's pacing off). */
export interface PacingOptions {
  /** Listing tier that picks the built-in group limits. Default `"50k"`. */
  tier?: PacingTier;
  /** Replaces the limit of a group; `windowMs` defaults to the group's own window (one minute, 10 s for `webhooks`). */
  groups?: Partial<Record<PacingGroup, { limit: number; windowMs?: number } | false>>;
}

/** Per-request pacing: one window keyed by `group` (shared by every endpoint of that group). */
export interface PacingSpec {
  /** A service group from `PACING_GROUPS`; the window is shared by every endpoint of that group. */
  group: PacingGroup;
}

export function isPacingTier(value: unknown): value is PacingTier {
  return TIERS.includes(value as PacingTier);
}

/**
 * The limit that applies to a group, or `undefined` when it is switched off (override `false` or a
 * `null` tier). Throws on a group missing from `PACING_GROUPS`, so a call is never silently unpaced.
 */
export function resolvePacingLimit(
  spec: PacingSpec,
  options: PacingOptions | undefined,
): RateLimit | undefined {
  const group: unknown = spec.group;
  if (!isPacingGroup(group)) {
    throw new TrendyolConfigError(`Unknown pacing group \`${String(group)}\``);
  }
  const windowMs = GROUP_WINDOW_MS[group] ?? PACING_WINDOW_MS;
  const override = options?.groups?.[group];
  if (override === false) return undefined;
  if (override) return { limit: override.limit, windowMs: override.windowMs ?? windowMs };
  const limit = PACING_GROUPS[group][options?.tier ?? DEFAULT_PACING_TIER];
  return limit === null ? undefined : { limit, windowMs };
}
