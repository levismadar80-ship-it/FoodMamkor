/**
 * Module:   stall-report
 * Purpose:  When a test fails, say whether its worker stopped running
 *           JavaScript while the test ran (MEH-4365 follow-up, 17/12/2026).
 * Touches:  one unref'd 50 ms interval per test worker, reset before every
 *           test; prints one stderr line, on failure only.
 * Does NOT: change any timeout, retry anything or pass a test. It only names
 *           what the clock did, so the next red can be read instead of guessed.
 * Related:  __tests__/helpers/next-call.js · waitfor-last-check.js (the two
 *           earlier answers to a paused worker) · __tests__/StallReport.test.js.
 *
 * Why: SaveButton «finishes a guest's save after sign-in» timed out at 5000 ms
 * on CI (run 50132688526, job 154584111098) and passed on the rerun and in
 * every local run. Its POST comes 6 microtask turns after render, with no
 * timer and no React render between (measured 17/12), so it cannot wait 5 s
 * for anything. A test whose body stops for 5.2 s fails with that exact error
 * even after the POST was made, whichever way it awaits it (measured: vitest
 * compares the elapsed time, not only its timer). A 5 s timeout on a 4 ms test
 * therefore reads two ways: the worker stalled (GC, a starved runner: that job
 * ran 531 s, its rerun 389 s) or the code really waited on something. The
 * late ticks tell them apart: a stall shows as an event-loop delay about as
 * long as the test; a real wait shows none.
 */
import { beforeEach, onTestFailed } from "vitest";

// Taken before any test can fake timers: the sampler and the clock must stay
// real inside a fake-timers test.
const realSetInterval = globalThis.setInterval;
const realSetTimeout = globalThis.setTimeout;
const now = performance.now.bind(performance);

// A real 50 ms tick, unref'd so it never keeps a worker alive. A tick that
// comes late by more than its period means the worker ran no JS meanwhile
// (a GC pause, a descheduled thread, or a test that blocks the loop itself).
// perf_hooks.monitorEventLoopDelay was tried first and recorded 0 for a 5.2 s
// busy loop in a vitest worker (measured 17/12), so it is measured here.
const TICK_MS = 50;
// Per worker, not per test: a `test.concurrent` would share them (none in
// the repo, 17/12).
let lastTick = now();
let longestGap = 0;
const sampler = realSetInterval(() => {
  const tick = now();
  longestGap = Math.max(longestGap, tick - lastTick - TICK_MS);
  lastTick = tick;
}, TICK_MS);
sampler.unref?.();

// The sampler may still be queued behind the timer that failed the test: let
// it run once before reading, or a stall that just ended reads as 0.
const settle = () => new Promise((resolve) => realSetTimeout(resolve, TICK_MS * 2));

const STALL_MS = 1000;

/** Longest late tick since the last reset, after letting a queued tick run. */
export async function readLongestGap() {
  await settle();
  return longestGap;
}

/**
 * The line printed for a failed test. Exported for the guard test.
 * @param {string} testName @param {{ maxDelayMs: number, durationMs: number }} times
 */
export function stallLine(testName, { maxDelayMs, durationMs }) {
  return (
    `[stall-report] ${testName}: longest event-loop stall ${Math.round(maxDelayMs)} ms ` +
    `during a ${Math.round(durationMs)} ms test` +
    (maxDelayMs >= STALL_MS
      ? " — the worker ran no JS for that long (GC, a starved runner, or the test blocked the loop)"
      : " — no worker stall")
  );
}

export function installStallReport() {
  beforeEach((ctx) => {
    lastTick = now();
    longestGap = 0;
    const start = now();
    onTestFailed(async () => {
      const durationMs = now() - start;
      const gap = await readLongestGap();
      console.warn(stallLine(ctx.task.name, { maxDelayMs: gap, durationMs }));
    });
  });
}
