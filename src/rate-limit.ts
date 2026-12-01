export interface RateLimit {
  /** Maximum requests per endpoint inside one window. */
  limit: number;
  windowMs: number;
}

/** Trendyol allows 50 requests per 10 seconds per endpoint. */
export const DEFAULT_RATE_LIMIT: RateLimit = { limit: 50, windowMs: 10_000 };

class Window {
  readonly #stamps: number[] = [];

  waitMs(now: number, { limit, windowMs }: RateLimit): number {
    while (this.#stamps.length > 0 && (this.#stamps[0] as number) <= now - windowMs) {
      this.#stamps.shift();
    }
    if (this.#stamps.length < limit) return 0;
    return (this.#stamps[0] as number) + windowMs - now;
  }

  record(now: number): void {
    this.#stamps.push(now);
  }
}

/** Sliding-window pacing, tracked separately for every endpoint key. */
export class Pacer {
  readonly #windows = new Map<string, Window>();
  readonly #rateLimit: RateLimit;
  readonly #now: () => number;
  readonly #sleep: (ms: number) => Promise<void>;

  constructor(rateLimit: RateLimit, now: () => number, sleep: (ms: number) => Promise<void>) {
    this.#rateLimit = rateLimit;
    this.#now = now;
    this.#sleep = sleep;
  }

  async acquire(key: string): Promise<void> {
    let window = this.#windows.get(key);
    if (!window) {
      window = new Window();
      this.#windows.set(key, window);
    }
    for (;;) {
      const now = this.#now();
      const wait = window.waitMs(now, this.#rateLimit);
      if (wait <= 0) {
        window.record(now);
        return;
      }
      await this.#sleep(wait);
    }
  }
}
