/**
 * The client's source of time: the current instant, sleeps (retry backoff, pacing, `waitForBatch` polls) and the
 * per-attempt timeout signal. Pass one as `TrendyolClientOptions.clock`; `./testing` has a virtual one.
 */
export interface Clock {
  /** Epoch milliseconds. */
  now(): number;
  /** Resolves after `ms`; rejects with `signal.reason` as soon as `signal` aborts, removing the timer. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  /** A signal that aborts after `ms` with a `DOMException` named `TimeoutError`, like `AbortSignal.timeout`. */
  timeout(ms: number): AbortSignal;
}

/** Rejects with `signal.reason` as soon as `signal` aborts; otherwise settles like `sleep`. */
function abortable(sleep: Promise<void>, signal: AbortSignal | undefined): Promise<void> {
  if (!signal) return sleep;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    sleep.then(
      () => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function realSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * The clock the client runs on: the given one, or a real clock (`Date.now`, `setTimeout`,
 * `AbortSignal.timeout`) with the legacy `now` and `sleep` options swapped in where given.
 */
export function resolveClock(options: {
  clock?: Clock | undefined;
  now?: (() => number) | undefined;
  sleep?: ((ms: number) => Promise<void>) | undefined;
}): Clock {
  if (options.clock) return options.clock;
  const { now, sleep } = options;
  return {
    now: now ?? Date.now,
    sleep: sleep ? (ms, signal) => abortable(sleep(ms), signal) : realSleep,
    timeout: (ms) => AbortSignal.timeout(ms),
  };
}
