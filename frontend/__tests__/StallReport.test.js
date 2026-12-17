/**
 * Guard for __tests__/helpers/stall-report.js (MEH-4365 follow-up): the
 * sampler that setup.js installs must see a worker that ran no JS. With the
 * sampler switched off (its interval not started) the first case reads 0 and
 * goes red. The line's wording is checked on both sides of its threshold.
 */
import { describe, it, expect } from "vitest";
import { readLongestGap, stallLine } from "./helpers/stall-report";

const BLOCK_MS = 400;
// One 50 ms tick of slack: the block may start just after a tick.
const SLACK_MS = 100;
const STALLED = { maxDelayMs: 5150, durationMs: 5259 };
const NOT_STALLED = { maxDelayMs: 20, durationMs: 5027 };

describe("stall-report", () => {
  it("sees a 400 ms block of the event loop", async () => {
    const t0 = performance.now();
    while (performance.now() - t0 < BLOCK_MS) {
      // block the loop, as a GC pause or a starved runner would
    }
    expect(await readLongestGap()).toBeGreaterThanOrEqual(BLOCK_MS - SLACK_MS);
  });

  it("names a stall only from 1 s up", () => {
    expect(stallLine("t", STALLED)).toContain("ran no JS for that long");
    expect(stallLine("t", NOT_STALLED)).toContain("no worker stall");
  });
});
