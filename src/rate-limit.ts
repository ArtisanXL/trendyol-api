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
  #last = Number.NEGATIVE_INFINITY;
  /** The instant from which the window holds no stamp and its minimum interval has passed. */
  #expiresAt = Number.NEGATIVE_INFINITY;

  get expiresAt(): number {
    return this.#expiresAt;
  }

  waitMs(now: number, { limit, windowMs }: RateLimit, minIntervalMs: number): number {
    while (this.#stamps.length > 0 && (this.#stamps[0] as number) <= now - windowMs) {
      this.#stamps.shift();
    }
    const windowWait =
      this.#stamps.length < limit ? 0 : (this.#stamps[0] as number) + windowMs - now;
    return Math.max(windowWait, this.#last + minIntervalMs - now);
  }

  record(now: number, { windowMs }: RateLimit, minIntervalMs: number): void {
    this.#stamps.push(now);
    this.#last = now;
    this.#expiresAt = Math.max(this.#expiresAt, now + Math.max(windowMs, minIntervalMs));
  }
}

/** One sliding window a request must pass through. */
export interface PacingWindow {
  key: string;
  rateLimit: RateLimit;
  minIntervalMs: number | undefined;
}

/**
 * Sliding-window pacing, tracked separately for every key. A key's window is dropped once it has fully
 * expired, so memory is bounded by the keys used within one window, not by every key ever paced.
 */
export class Pacer {
  readonly #windows = new Map<string, Window>();
  readonly #now: () => number;
  readonly #sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** No window can expire before this instant, so `#sweep` skips the scan until then. */
  #sweepAt = Number.POSITIVE_INFINITY;

  constructor(now: () => number, sleep: (ms: number, signal?: AbortSignal) => Promise<void>) {
    this.#now = now;
    this.#sleep = sleep;
  }

  /** How many keys hold a window. For tests. */
  get size(): number {
    return this.#windows.size;
  }

  /**
   * Waits until every window has room and its `minIntervalMs` has passed, then stamps them all at the same
   * instant. All or nothing: no window is stamped while another is still full. Rejects with `signal.reason`
   * as soon as `signal` aborts, mid-wait included, without taking a slot in any window.
   */
  async acquire(windows: readonly PacingWindow[], signal?: AbortSignal): Promise<void> {
    for (;;) {
      signal?.throwIfAborted();
      const now = this.#now();
      this.#sweep(now);
      let wait = 0;
      for (const { key, rateLimit, minIntervalMs } of windows) {
        const window = this.#windows.get(key);
        if (window) wait = Math.max(wait, window.waitMs(now, rateLimit, minIntervalMs ?? 0));
      }
      if (wait <= 0) {
        for (const { key, rateLimit, minIntervalMs } of windows) {
          let window = this.#windows.get(key);
          if (!window) {
            window = new Window();
            this.#windows.set(key, window);
          }
          window.record(now, rateLimit, minIntervalMs ?? 0);
          this.#sweepAt = Math.min(this.#sweepAt, window.expiresAt);
        }
        return;
      }
      // Another call may take a slot meanwhile, so every window is checked again after the sleep.
      await this.#sleep(wait, signal);
    }
  }

  #sweep(now: number): void {
    if (now < this.#sweepAt) return;
    this.#sweepAt = Number.POSITIVE_INFINITY;
    for (const [key, window] of this.#windows) {
      if (window.expiresAt <= now) this.#windows.delete(key);
      else this.#sweepAt = Math.min(this.#sweepAt, window.expiresAt);
    }
  }
}

/** The listing tiers, in order. Exported for the client's tier error message (and its test); no entry point exposes it. */
export const TIERS = ["50k", "75k", "150k", "500k", "unlimited"] as const;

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

/**
 * Window of a group whose limit is not per minute. Groups not listed use `PACING_WINDOW_MS`. Internal
 * (ADR-0012): callers read these values in the JSDoc of `PacingOptions.groups`, which must list each one.
 */
export const GROUP_WINDOW_MS: Readonly<Partial<Record<PacingGroup, number>>> = {
  webhooks: 10_000,
};

/** Marker for `RequestOptions.pacing`: no service group, the per-endpoint default window applies. */
export const ENDPOINT_PACING = "per-endpoint" as const;
export type EndpointPacing = typeof ENDPOINT_PACING;
/** How one call is paced: by one group, by several, or by the per-endpoint default window. */
export type PacingChoice = PacingGroup | readonly PacingGroup[] | EndpointPacing;

export function isPacingGroup(value: unknown): value is PacingGroup {
  return typeof value === "string" && Object.hasOwn(PACING_GROUPS, value);
}

/**
 * Throws `TrendyolConfigError` on a group missing from `PACING_GROUPS`. The only unknown-group check;
 * `option` names the option that held the group, when there is one.
 */
export function assertPacingGroup(value: unknown, option?: string): asserts value is PacingGroup {
  if (!isPacingGroup(value)) {
    const where = option === undefined ? "" : ` in \`${option}\``;
    throw new TrendyolConfigError(`Unknown pacing group \`${String(value)}\`${where}`);
  }
}

/** Client option: the listing tier and per-group overrides (`false` turns one group's pacing off). */
export interface PacingOptions {
  /** Listing tier that picks the built-in group limits. Default `"50k"`. */
  tier?: PacingTier;
  /**
   * Replaces the limit of a group; `false` turns that group's pacing off. `windowMs` defaults to the group's
   * own window: 60_000 ms, except `webhooks`: 10_000 ms.
   */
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
  assertPacingGroup(group);
  const windowMs = GROUP_WINDOW_MS[group] ?? PACING_WINDOW_MS;
  const override = options?.groups?.[group];
  if (override === false) return undefined;
  if (override) return { limit: override.limit, windowMs: override.windowMs ?? windowMs };
  const limit = PACING_GROUPS[group][options?.tier ?? DEFAULT_PACING_TIER];
  return limit === null ? undefined : { limit, windowMs };
}

/** The client's pacing settings that window assembly depends on. */
export interface PacingConfig {
  /** The default per-endpoint window, or `false` when pacing is off. */
  rateLimit: RateLimit | false;
  pacing?: PacingOptions | undefined;
}

/**
 * The windows one call must pass through. No group (or `ENDPOINT_PACING`) means the default per-endpoint
 * window under `key`; otherwise one window per group that is not switched off, keyed by the group name.
 * `minIntervalMs` applies to the first window only. Unknown groups throw, even when pacing is off.
 */
export function pacingWindows(
  key: string,
  pacing: PacingChoice | undefined,
  minIntervalMs: number | undefined,
  config: PacingConfig,
): PacingWindow[] {
  const groups =
    pacing === undefined || pacing === ENDPOINT_PACING
      ? undefined
      : Array.isArray(pacing)
        ? (pacing as readonly unknown[])
        : [pacing];
  for (const group of groups ?? []) assertPacingGroup(group);
  if (!config.rateLimit) return [];
  if (!groups) return [{ key, rateLimit: config.rateLimit, minIntervalMs }];
  const windows: PacingWindow[] = [];
  for (const group of groups as readonly PacingGroup[]) {
    const rateLimit = resolvePacingLimit({ group }, config.pacing);
    if (rateLimit) {
      windows.push({
        key: group,
        rateLimit,
        minIntervalMs: windows.length === 0 ? minIntervalMs : undefined,
      });
    }
  }
  return windows;
}
