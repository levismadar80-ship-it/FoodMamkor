import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isListUrl, MAX_READS_BEFORE_A_TEST, reachedTheServer, waitForRoom, waitForRoomMs } from "../e2e/flows/_list-budget";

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

describe("waitForRoom", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const testInfo = (timeout) => {
    const info = { timeout, annotations: [], setTimeout: (ms) => void (info.timeout = ms) };
    return info;
  };
  const full = () => Array(MAX_READS_BEFORE_A_TEST + 1).fill(Date.now());

  it("waits again when the other browser's test took the room meanwhile", async () => {
    const times = full();
    const info = testInfo(45_000);
    let started = false;
    void waitForRoom(info, () => times).then(() => (started = true));
    await vi.advanceTimersByTimeAsync(50_000);
    times.push(...full()); // the other worker, 50 s in
    await vi.advanceTimersByTimeAsync(10_000);
    expect(started).toBe(false);
    await vi.advanceTimersByTimeAsync(50_000);
    expect(started).toBe(true);
    expect(info.timeout).toBe(45_000 + 110_000);
    expect(info.annotations).toHaveLength(1);
  });

  it("starts after two minutes even when there is still no room", async () => {
    const info = testInfo(45_000);
    let started = false;
    void waitForRoom(info, full).then(() => (started = true));
    await vi.advanceTimersByTimeAsync(119_000);
    expect(started).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(started).toBe(true);
  });

  it("changes nothing with room, and leaves a test with no time limit without one", async () => {
    const info = testInfo(45_000);
    await waitForRoom(info, () => []);
    expect(info).toMatchObject({ timeout: 45_000, annotations: [] });
    const unlimited = testInfo(0);
    void waitForRoom(unlimited, full);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(unlimited.timeout).toBe(0);
  });
});

it("knows the list's address, with or without a host and filters", () => {
  expect(["/api/producers", "/api/producers?limit=5", "https://x.co/api/producers?q=a"].every(isListUrl)).toBe(true);
  expect(["/api/producers/12", "/api/events", "/producers"].some(isListUrl)).toBe(false);
});
