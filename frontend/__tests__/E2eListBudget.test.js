import { describe, expect, it } from "vitest";
import { MAX_READS_BEFORE_A_TEST, reachedTheServer, waitForRoomMs } from "../e2e/flows/_list-budget";

// MEH-4467 — a browser test starts only while the runner's address still has
// reads of the business list left in its minute (120 on the server).
const NOW = 1_000_000;
const ago = (...seconds) => seconds.map((s) => NOW - s * 1000);

describe("waitForRoomMs", () => {
  it("does not wait with no reads, or with exactly the allowed number", () => {
    expect(waitForRoomMs([], NOW)).toBe(0);
    expect(waitForRoomMs(ago(5, 4, 3), NOW, 3)).toBe(0);
  });

  it("waits until enough of the oldest reads are a minute old", () => {
    expect(waitForRoomMs(ago(50, 40, 30, 20), NOW, 3)).toBe(10_000);
    // Written by two processes, so not always in order.
    expect(waitForRoomMs(ago(20, 50, 30, 40), NOW, 2)).toBe(20_000);
  });

  it("does not count a read from more than a minute ago", () => {
    expect(waitForRoomMs(ago(61, 60, 5, 4), NOW, 2)).toBe(0);
  });

  it("leaves room under the server's 120 for the tests that start now", () => {
    expect(MAX_READS_BEFORE_A_TEST).toBeLessThanOrEqual(90);
  });
});

describe("reachedTheServer", () => {
  it("counts the server's own answer, and not a stub or the edge cache", () => {
    expect(reachedTheServer({ "x-ratelimit-limit": "120", "x-vercel-cache": "MISS" })).toBe(true);
    expect(reachedTheServer({ "content-type": "application/json" })).toBe(false);
    expect(reachedTheServer({ "x-ratelimit-limit": "120", "x-vercel-cache": "HIT" })).toBe(false);
  });
});
