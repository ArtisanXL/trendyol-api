import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { Pacer } from "../src/rate-limit.ts";
import { createVirtualClock } from "../src/testing.ts";

describe("virtual clock", () => {
  it("starts at a fixed instant and auto-advances to a sleep's deadline", async () => {
    const clock = createVirtualClock();
    const start = clock.now();
    expect(start).toBe(createVirtualClock().now());
    await clock.sleep(5_000);
    expect(clock.now()).toBe(start + 5_000);
  });

  it("fires sleeps in deadline order, equal deadlines in registration order", async () => {
    const clock = createVirtualClock({ start: 0 });
    const fired: string[] = [];
    const sleep = (name: string, ms: number) =>
      clock.sleep(ms).then(() => fired.push(`${name}@${clock.now()}`));
    await Promise.all([sleep("a", 300), sleep("b", 100), sleep("c", 300), sleep("d", 100)]);
    expect(fired).toEqual(["b@100", "d@100", "a@300", "c@300"]);
  });

  it("interleaves concurrent Pacer re-check loops on one window", async () => {
    const clock = createVirtualClock({ start: 0 });
    const pacer = new Pacer(
      () => clock.now(),
      (ms) => clock.sleep(ms),
    );
    const window = { limit: 1, windowMs: 1_000 };
    const granted: [string, number][] = [];
    const acquire = async (name: string) => {
      await pacer.acquire([{ key: "k", rateLimit: window, minIntervalMs: undefined }]);
      granted.push([name, clock.now()]);
    };
    await Promise.all([acquire("a"), acquire("b"), acquire("c")]);
    expect(granted).toEqual([
      ["a", 0],
      ["b", 1_000],
      ["c", 2_000],
    ]);
  });

  it("rejects a sleep on an aborted or aborting signal and drops its timer", async () => {
    const clock = createVirtualClock({ start: 0 });
    const reason = new Error("stop");
    await expect(clock.sleep(1_000, AbortSignal.abort(reason))).rejects.toBe(reason);

    const controller = new AbortController();
    const pending = clock.sleep(1_000, controller.signal);
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);

    // Neither timer is left behind to move the clock.
    await clock.sleep(10);
    expect(clock.now()).toBe(10);
  });

  it.each([Number.NaN, -500])(
    "treats a %s ms sleep, timeout or advance as 0, like real timers",
    async (ms) => {
      const clock = createVirtualClock({ start: 1_000 });
      await clock.sleep(ms);
      expect(clock.now()).toBe(1_000);

      const signal = clock.timeout(ms);
      await clock.sleep(0);
      expect(signal.aborted).toBe(true);
      expect(clock.now()).toBe(1_000);

      await clock.advance(ms);
      expect(clock.now()).toBe(1_000);
      await clock.sleep(10);
      expect(clock.now()).toBe(1_010);
    },
  );

  it("aborts a timeout signal with a TimeoutError once time passes its deadline", async () => {
    const clock = createVirtualClock({ start: 0 });
    const signal = clock.timeout(100);
    let abortedAt: number | undefined;
    signal.addEventListener("abort", () => {
      abortedAt = clock.now();
    });
    await clock.sleep(250);
    expect(abortedAt).toBe(100);
    expect(signal.reason).toBeInstanceOf(DOMException);
    expect((signal.reason as DOMException).name).toBe("TimeoutError");
  });

  it("does not move time for a timeout nobody is waiting on", async () => {
    const clock = createVirtualClock({ start: 0 });
    const signal = clock.timeout(30_000);
    await clock.sleep(10);
    await new Promise((resolve) => setImmediate(resolve));
    expect(clock.now()).toBe(10);
    expect(signal.aborted).toBe(false);
  });

  it("advances to the earliest timeout while a request hangs and no sleep is pending", async () => {
    const clock = createVirtualClock({ start: 0 });
    const signal = clock.timeout(500);
    const aborted = new Promise((resolve) => signal.addEventListener("abort", resolve));
    clock.hang(signal);
    await aborted;
    expect(clock.now()).toBe(500);
  });

  it("still fires a hanging request's timeout after a garbage collection", async () => {
    // A hanging request's timeout signal is reachable only through the clock, so the clock must hold it.
    setFlagsFromString("--expose-gc");
    const gc = runInNewContext("gc") as () => void;
    const clock = createVirtualClock({ start: 0 });
    let fired = false;
    (() => {
      const signal = clock.timeout(10);
      signal.addEventListener("abort", () => {
        fired = true;
      });
      setImmediate(gc); // the turn before the clock first looks for a due timer
      clock.hang(signal);
    })();
    for (let turns = 0; turns < 20 && !fired; turns++) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(fired).toBe(true);
    expect(clock.now()).toBe(10);
  });

  it("moves only on advance() in manual mode, firing what falls due on the way", async () => {
    const clock = createVirtualClock({ start: 0, auto: false });
    const fired: string[] = [];
    void clock.sleep(100).then(() => fired.push(`sleep@${clock.now()}`));
    clock.timeout(60).addEventListener("abort", () => fired.push(`timeout@${clock.now()}`));
    await new Promise((resolve) => setImmediate(resolve));
    expect(clock.now()).toBe(0);
    expect(fired).toEqual([]);

    await clock.advance(70);
    expect(clock.now()).toBe(70);
    expect(fired).toEqual(["timeout@60"]);

    await clock.advance(30);
    expect(clock.now()).toBe(100);
    expect(fired).toEqual(["timeout@60", "sleep@100"]);
  });

  it("keeps auto-advancing under vi.useFakeTimers()", async () => {
    vi.useFakeTimers();
    try {
      const clock = createVirtualClock({ start: 0 });
      await clock.sleep(60_000);
      expect(clock.now()).toBe(60_000);
    } finally {
      vi.useRealTimers();
    }
  });
});
