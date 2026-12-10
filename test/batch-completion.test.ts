import { describe, expect, it } from "vitest";
import { isBatchDone, pollBatch } from "../src/batch-completion.ts";
import type { TrendyolBatchResult } from "../src/batch-schemas.ts";
import { TrendyolTimeoutError } from "../src/index.ts";
import { createVirtualClock } from "../src/testing.ts";

const item = (...args: [status?: string | undefined]) => ({
  requestItem: {},
  status: args.length === 0 ? "SUCCESS" : args[0],
  failureReasons: [],
});

function result(fields: Partial<TrendyolBatchResult> = {}): TrendyolBatchResult {
  return {
    batchRequestId: "b",
    status: undefined,
    creationDate: undefined,
    lastModification: undefined,
    sourceType: undefined,
    itemCount: undefined,
    failedItemCount: undefined,
    batchRequestType: undefined,
    items: [],
    notes: undefined,
    ...fields,
  };
}

const completed = (listed: number, itemCount: number | undefined) =>
  result({ status: "COMPLETED", itemCount, items: Array.from({ length: listed }, () => item()) });

/** Serves `answers` in order, the last one forever, and records the virtual time of each fetch. */
function serving(answers: readonly TrendyolBatchResult[]) {
  const clock = createVirtualClock({ start: 0 });
  const fetchedAt: number[] = [];
  const fetch = async () => {
    fetchedAt.push(clock.now());
    return answers[Math.min(fetchedAt.length, answers.length) - 1] as TrendyolBatchResult;
  };
  const gaps = () => fetchedAt.slice(1).map((at, i) => at - (fetchedAt[i] as number));
  return { clock, fetch, fetchedAt, gaps };
}

describe("isBatchDone", () => {
  it("is done when COMPLETED lists every announced item", () => {
    expect(isBatchDone(completed(2, 2))).toBe(true);
    expect(isBatchDone(completed(3, 2))).toBe(true);
  });

  it("is not done while COMPLETED lists fewer items than itemCount", () => {
    expect(isBatchDone(completed(0, 1))).toBe(false);
    expect(isBatchDone(completed(1, 3))).toBe(false);
  });

  it("is done at once when COMPLETED has itemCount 0 or no itemCount", () => {
    expect(isBatchDone(completed(0, 0))).toBe(true);
    expect(isBatchDone(completed(0, undefined))).toBe(true);
  });

  it("is never done with any other top-level status", () => {
    expect(isBatchDone(result({ status: "IN_PROGRESS", itemCount: 1, items: [item()] }))).toBe(
      false,
    );
    expect(isBatchDone(result({ status: "", itemCount: 0 }))).toBe(false);
  });

  it("treats a status-less batch as done once every announced item has a final status", () => {
    expect(isBatchDone(result({ itemCount: 2, items: [item(), item("FAILED")] }))).toBe(true);
  });

  it("keeps a status-less batch open while items are missing, running or without a status", () => {
    expect(isBatchDone(result({ itemCount: 2, items: [item()] }))).toBe(false);
    expect(isBatchDone(result({ itemCount: 2, items: [item(), item("IN_PROGRESS")] }))).toBe(false);
    expect(isBatchDone(result({ itemCount: 1, items: [item(undefined)] }))).toBe(false);
  });

  it("keeps a status-less batch open when it announces no items", () => {
    expect(isBatchDone(result({ itemCount: 0 }))).toBe(false);
    expect(isBatchDone(result())).toBe(false);
  });
});

describe("pollBatch", () => {
  it("polls every intervalMs until the batch is done", async () => {
    const { clock, fetch, fetchedAt, gaps } = serving([
      result({ status: "IN_PROGRESS" }),
      result({ status: "IN_PROGRESS" }),
      completed(1, 1),
    ]);
    const done = await pollBatch(clock, fetch, { intervalMs: 500, timeoutMs: 10_000 });
    expect(done.status).toBe("COMPLETED");
    expect(fetchedAt).toHaveLength(3);
    expect(gaps()).toEqual([500, 500]);
  });

  it("keeps polling while a COMPLETED batch still lists no items", async () => {
    const { clock, fetch, fetchedAt } = serving([
      result({ status: "IN_PROGRESS", itemCount: 1 }),
      completed(0, 1),
      completed(0, 1),
      completed(1, 1),
    ]);
    const done = await pollBatch(clock, fetch, { intervalMs: 10, timeoutMs: 1000 });
    expect(fetchedAt).toHaveLength(4);
    expect(done.items).toHaveLength(1);
  });

  it("keeps polling a status-less batch whose items are missing or still running", async () => {
    const { clock, fetch, fetchedAt } = serving([
      result({ itemCount: 2 }),
      result({ itemCount: 2, items: [item()] }),
      result({ itemCount: 2, items: [item(), item("IN_PROGRESS")] }),
      result({ itemCount: 2, items: [item(), item("FAILED")] }),
    ]);
    const done = await pollBatch(clock, fetch, { intervalMs: 10, timeoutMs: 1000 });
    expect(fetchedAt).toHaveLength(4);
    expect(done.status).toBeUndefined();
  });

  it("returns the last COMPLETED result after 5 polls in a row with an unchanged item count", async () => {
    const { clock, fetch, fetchedAt } = serving([completed(1, 3)]);
    const done = await pollBatch(clock, fetch, { intervalMs: 10, timeoutMs: 10_000 });
    expect(fetchedAt).toHaveLength(6);
    expect(done.items).toHaveLength(1);
    expect(done.itemCount).toBe(3);
  });

  it("restarts the stale count while items keep arriving", async () => {
    const lengths = [0, 1, 1, 1, 1, 1, 2, 3];
    const { clock, fetch, fetchedAt } = serving(lengths.map((length) => completed(length, 3)));
    const done = await pollBatch(clock, fetch, { intervalMs: 10, timeoutMs: 10_000 });
    expect(done.items).toHaveLength(3);
    expect(fetchedAt).toHaveLength(8);
  });

  it("does not count unchanged polls of a batch that is not COMPLETED", async () => {
    const { clock, fetch } = serving([result({ status: "IN_PROGRESS", itemCount: 3 })]);
    await expect(pollBatch(clock, fetch, { intervalMs: 10, timeoutMs: 1000 })).rejects.toThrow(
      TrendyolTimeoutError,
    );
  });

  it("times out when the next gap would pass the deadline, without that last sleep", async () => {
    const { clock, fetch, fetchedAt } = serving([result({ status: "IN_PROGRESS" })]);
    const error = await pollBatch(clock, fetch, { intervalMs: 400, timeoutMs: 1000 }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(TrendyolTimeoutError);
    expect((error as TrendyolTimeoutError).message).toContain("1000ms");
    expect(fetchedAt).toEqual([0, 400, 800]);
    expect(clock.now()).toBe(800);
  });

  it("polls right up to an exact deadline", async () => {
    const { clock, fetch, fetchedAt } = serving([result({ status: "IN_PROGRESS" })]);
    await expect(pollBatch(clock, fetch, { intervalMs: 500, timeoutMs: 1000 })).rejects.toThrow(
      TrendyolTimeoutError,
    );
    expect(fetchedAt).toEqual([0, 500, 1000]);
  });

  it("stops with the signal's reason when it aborts during a sleep", async () => {
    const controller = new AbortController();
    const reason = new Error("stop");
    const clock = createVirtualClock({ start: 0, auto: false });
    let fetches = 0;
    const fetch = async () => {
      fetches++;
      return result({ status: "IN_PROGRESS" });
    };
    const polling = pollBatch(clock, fetch, {
      intervalMs: 1000,
      timeoutMs: 10_000,
      signal: controller.signal,
    }).catch((e: unknown) => e);
    await clock.advance(1000);
    controller.abort(reason);
    expect(await polling).toBe(reason);
    expect(fetches).toBe(2);
  });

  it("stops with the signal's reason when it aborts during a fetch", async () => {
    const controller = new AbortController();
    const reason = new Error("stop");
    const { clock, fetch, fetchedAt } = serving([result({ status: "IN_PROGRESS" })]);
    const aborting = async () => {
      controller.abort(reason);
      return fetch();
    };
    await expect(
      pollBatch(clock, aborting, { intervalMs: 10, timeoutMs: 1000, signal: controller.signal }),
    ).rejects.toBe(reason);
    expect(fetchedAt).toHaveLength(1);
  });
});
