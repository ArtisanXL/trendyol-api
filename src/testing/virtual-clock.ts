import type { Clock } from "../clock.ts";

/** 2026-01-01T00:00:00Z. A fixed default, so tests never depend on the wall clock. */
const DEFAULT_START = Date.UTC(2026, 0, 1);

type Defer = (fn: () => void) => void;
const host = globalThis as {
  setImmediate?: (fn: () => void) => unknown;
  setTimeout: (fn: () => void, ms: number) => unknown;
};
// Captured once at load, so a test's `vi.useFakeTimers()` cannot freeze the clock.
const realSetImmediate = host.setImmediate;
const realSetTimeout = host.setTimeout;
/** One event-loop turn: every pending microtask settles before `fn` runs. */
const nextTurn: Defer = realSetImmediate
  ? (fn) => {
      realSetImmediate(fn);
    }
  : (fn) => {
      realSetTimeout(fn, 0);
    };
const turn = (): Promise<void> => new Promise((resolve) => nextTurn(resolve));

/** Like real timers, a negative or NaN duration counts as 0, so it can never move or corrupt `now`. */
const duration = (ms: number): number => (Number.isNaN(ms) ? 0 : Math.max(ms, 0));

/** Keeps a timeout's controller alive exactly as long as its signal is reachable. */
const CONTROLLER = Symbol("controller");

export interface VirtualClockOptions {
  /** Epoch milliseconds the clock starts at. Default 2026-01-01T00:00:00Z. */
  start?: number;
  /**
   * Default `true`: whenever a sleep is pending (or a request hangs), the clock jumps to the next due
   * timer by itself. `false` leaves time still until {@link VirtualClock.advance} is called.
   */
  auto?: boolean;
}

export interface VirtualClock extends Clock {
  /**
   * Moves time forward by `ms`, firing every timer (sleep or timeout) that falls due on the way, one at a
   * time in deadline order with an event-loop turn before each. Meant for manual mode, to inspect state
   * part-way.
   */
  advance(ms: number): Promise<void>;
  /**
   * Tells the clock a request is hanging (its `fetch` will not answer by itself). While one hangs and no
   * sleep is pending, the clock advances to the earliest timeout. Call the returned function, or abort
   * `signal`, once the request is over.
   */
  hang(signal?: AbortSignal): () => void;
}

interface Timer {
  kind: "sleep" | "timeout";
  deadline: number;
  seq: number;
  fire: () => void;
  /** `false` once nobody can observe the timer any more; it is then dropped without firing. */
  live: () => boolean;
}

const always = (): boolean => true;

function earliest(timers: readonly Timer[], kind?: Timer["kind"]): Timer | undefined {
  let best: Timer | undefined;
  for (const timer of timers) {
    if (kind && timer.kind !== kind) continue;
    if (
      !best ||
      timer.deadline < best.deadline ||
      (timer.deadline === best.deadline && timer.seq < best.seq)
    ) {
      best = timer;
    }
  }
  return best;
}

export function createVirtualClock(options: VirtualClockOptions = {}): VirtualClock {
  const auto = options.auto ?? true;
  let now = options.start ?? DEFAULT_START;
  let seq = 0;
  const timers: Timer[] = [];
  let hanging = 0;
  let running = false;

  const remove = (timer: Timer): void => {
    const index = timers.indexOf(timer);
    if (index >= 0) timers.splice(index, 1);
  };

  /** Drops timers nobody can observe: timeouts whose signal was garbage-collected. */
  const prune = (): void => {
    for (let i = timers.length - 1; i >= 0; i--) {
      if (!(timers[i] as Timer).live()) timers.splice(i, 1);
    }
  };

  /**
   * Only a pending sleep drives time; a timeout due no later than it fires first. With no sleep pending,
   * a hanging request lets the earliest timeout fire. Otherwise nothing is due and time stands still.
   */
  const due = (): Timer | undefined => {
    prune();
    if (earliest(timers, "sleep")) return earliest(timers);
    return hanging > 0 ? earliest(timers, "timeout") : undefined;
  };

  const fire = (timer: Timer): void => {
    remove(timer);
    now = Math.max(now, timer.deadline);
    timer.fire();
  };

  const run = async (): Promise<void> => {
    if (!auto || running) return;
    running = true;
    try {
      for (;;) {
        await turn();
        const next = due();
        if (!next) return;
        fire(next);
      }
    } finally {
      running = false;
    }
  };

  return {
    now: () => now,
    async advance(ms) {
      const target = now + duration(ms);
      for (;;) {
        await turn();
        prune();
        const next = earliest(timers);
        if (!next || next.deadline > target) break;
        fire(next);
      }
      now = Math.max(now, target);
      await turn();
    },
    sleep(ms, signal) {
      return new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          reject(signal.reason);
          return;
        }
        const onAbort = (): void => {
          remove(timer);
          reject(signal?.reason);
        };
        const timer: Timer = {
          kind: "sleep",
          deadline: now + duration(ms),
          seq: seq++,
          fire: () => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
          },
          live: always,
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        timers.push(timer);
        void run();
      });
    },
    timeout(ms) {
      // The timer holds its controller weakly and the signal holds it strongly, so the timeout of a request
      // that finished (and dropped its signal) can be garbage-collected and pruned instead of piling up.
      const controller = new AbortController();
      Object.defineProperty(controller.signal, CONTROLLER, { value: controller });
      const ref = new WeakRef(controller);
      timers.push({
        kind: "timeout",
        deadline: now + duration(ms),
        seq: seq++,
        fire: () =>
          ref
            .deref()
            ?.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError")),
        live: () => ref.deref() !== undefined,
      });
      return controller.signal;
    },
    hang(signal) {
      let released = false;
      const release = (): void => {
        if (released) return;
        released = true;
        hanging--;
        signal?.removeEventListener("abort", release);
      };
      if (signal?.aborted) return () => undefined;
      hanging++;
      signal?.addEventListener("abort", release, { once: true });
      void run();
      return release;
    },
  };
}
