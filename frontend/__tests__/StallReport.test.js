/**
 * Guard for __tests__/helpers/stall-report.js (MEH-4365 follow-up).
 * Timer lateness is an observation, not a diagnosis of a worker stall.
 */
import { describe, it, expect, vi } from "vitest";
import { readLongestGap, stallLine } from "./helpers/stall-report";

const BLOCK_MS = 400;
const SLACK_MS = 100;
const DURATION_MS = 5000;
const AFTER_CUTOFF_MS = 200;
const AT_THRESHOLD = { maxDelayMs: 1000, durationMs: DURATION_MS };
const JUST_UNDER = { maxDelayMs: 999.6, durationMs: DURATION_MS };
const realNow = performance.now.bind(performance);
const realSetTimeout = globalThis.setTimeout;

describe("stall-report", () => {
  it("samples a 400 ms pending delay and keeps it after the heartbeat fires", async () => {
    const t0 = realNow();
    while (realNow() - t0 < BLOCK_MS) {
      // Intentionally delay the timer callback.
    }
    expect(readLongestGap()).toBeGreaterThanOrEqual(BLOCK_MS - SLACK_MS);
    await new Promise((resolve) => realSetTimeout(resolve, SLACK_MS));
    expect(readLongestGap()).toBeGreaterThanOrEqual(BLOCK_MS - SLACK_MS);
  });

  it("freezes the observation at a failure cutoff, not work afterward", () => {
    const cutoff = realNow();
    const frozen = readLongestGap(cutoff);
    expect(frozen).toBeTypeOf("number"); // no awaited timer or later sampling
    const line = stallLine("t", { maxDelayMs: frozen, durationMs: 0 });
    const later = readLongestGap(cutoff + frozen + AFTER_CUTOFF_MS);
    expect(later).toBeGreaterThanOrEqual(frozen + SLACK_MS);
    expect(stallLine("t", { maxDelayMs: frozen, durationMs: 0 })).toBe(line);
  });

  it("does not sample fake clock time as real timer lateness", () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance"] });
    try {
      const start = realNow();
      const before = readLongestGap(start);
      vi.advanceTimersByTime(DURATION_MS);
      const end = realNow();
      expect(readLongestGap(end) - before).toBeLessThanOrEqual(Math.ceil(end - start) + SLACK_MS);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports the observation on both sides of the threshold, not a cause", () => {
    expect(stallLine("t", AT_THRESHOLD)).toContain("timer callback delayed; cause unknown");
    expect(stallLine("t", JUST_UNDER)).toContain("timer delay 999 ms");
    expect(stallLine("t", JUST_UNDER)).toContain("no sampled delay ≥ 1000 ms; cause unknown");
  });
});
