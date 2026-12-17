/**
 * Module:   stall-report
 * Purpose:  When a test fails, report delayed timer callbacks observed
 *           during its test/hook window (MEH-4365 follow-up, 17/12/2026).
 * Touches:  one unref'd 50 ms interval per isolated test-file lifecycle,
 *           reset before each test; prints one stderr line, on failure only.
 * Does NOT: change timeouts, retry anything, pass a test, or diagnose why
 *           a callback was late. The window includes test setup/cleanup.
 * Related:  __tests__/helpers/next-call.js · waitfor-last-check.js ·
 *           __tests__/StallReport.test.js.
 *
 * The SaveButton CI timeout (run 50132688526, job 154584111098) was not
 * reproduced locally. A synthetic 5.2 s busy loop produced its timeout,
 * but that does not establish the cause of the CI incident. A late timer
 * can reflect synchronous JS blocking the loop, GC, or runner scheduling.
 * A normal sample cannot establish that a code path was waiting.
 */
import { afterAll, beforeAll, beforeEach, onTestFailed } from "vitest";

// Captured before any test can fake timers.
const realSetInterval = globalThis.setInterval;
const realClearInterval = globalThis.clearInterval;
const now = performance.now.bind(performance);
const TICK_MS = 50;

// Per isolated file/worker; concurrent tests would share this observation.
let lastTick = now();
let longestGap = 0;
let sampler;
const STALL_MS = 1000;

/** Longest sampled or still-pending timer delay at the observation cutoff. */
export function readLongestGap(asOf = now()) {
  return Math.max(longestGap, asOf - lastTick - TICK_MS);
}

/** @param {string} testName @param {{ maxDelayMs: number, durationMs: number }} times */
export function stallLine(testName, { maxDelayMs, durationMs }) {
  return (
    `[stall-report] ${testName}: longest sampled timer delay ${Math.floor(maxDelayMs)} ms ` +
    `in a ${Math.round(durationMs)} ms observation window` +
    (maxDelayMs >= STALL_MS
      ? " — timer callback delayed; cause unknown"
      : " — no sampled delay ≥ 1000 ms; cause unknown")
  );
}

export function installStallReport() {
  beforeAll(() => {
    sampler = realSetInterval(() => {
      const tick = now();
      longestGap = Math.max(longestGap, tick - lastTick - TICK_MS);
      lastTick = tick;
    }, TICK_MS);
    sampler.unref?.();
  });
  afterAll(() => {
    realClearInterval(sampler);
  });
  beforeEach((ctx) => {
    lastTick = now();
    longestGap = 0;
    const start = now();
    onTestFailed(() => {
      // Freeze the sample immediately. Waiting for another callback here
      // would attribute activity after the failure to this observation.
      const end = now();
      console.warn(stallLine(ctx.task.name, {
        maxDelayMs: readLongestGap(end),
        durationMs: end - start,
      }));
    });
  });
}
