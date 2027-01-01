/**
 * Module:   _list-budget
 * Purpose:  Start a test only when this machine still has reads of the public
 *           business list left in its minute.
 * Does NOT: touch a request or an answer. A page that is refused still shows
 *           it, and the load guard still fails the test.
 * Related:  _cloudinary-stub.ts (calls it before each page) · _list-read.ts
 *           (a test's own read: counted here, and waits after a refusal) ·
 *           backend/app/routers/producers.py (`GET /producers`, 120 a minute
 *           per address)
 * History:  MEH-4467 (creation).
 *
 * In CI both browsers leave from the runner's one address and share one
 * visitor's 120 a minute. On 30/12/2026 a run of quick tests in 58 used them
 * up, and the map's area search was refused in the next test and in its retry
 * a second later (staging run 52740406947). No visitor walks that fast, so the
 * walk waits and the limit stays.
 *
 * The times are in a file because the browsers run in two processes, and a
 * retry starts in a new one.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserContext, Request, Response, TestInfo } from "@playwright/test";

const WINDOW_MS = 60_000;
/** Of 120. The rest is for the two tests that start now: a map walk reads the list about ten times. */
export const MAX_READS_BEFORE_A_TEST = 80;
/** Two windows. After them the test starts and the server decides. */
const MAX_WAIT_MS = 2 * WINDOW_MS;
const TIMES = join(tmpdir(), "e2e-list-reads.txt");

/** How long until at most `max` of the reads at `times` are in the last minute. */
export function waitForRoomMs(times: number[], now: number, max: number = MAX_READS_BEFORE_A_TEST): number {
  const recent = times.filter((t) => t > now - WINDOW_MS).sort((a, b) => a - b);
  const mustPass = recent[recent.length - max - 1];
  return mustPass === undefined ? 0 : mustPass + WINDOW_MS - now;
}

/** Is this address the public list? A test's own read gives a path with no host. */
export const isListUrl = (url: string): boolean => new URL(url, "http://runner").pathname === "/api/producers";

const isListRead = (request: Request): boolean => request.method() === "GET" && isListUrl(request.url());

/** An answer of the server itself: not a test's own stub, and not the edge cache. */
export function reachedTheServer(headers: Record<string, string>): boolean {
  return "x-ratelimit-limit" in headers && headers["x-vercel-cache"] !== "HIT";
}

function readTimes(): number[] {
  try {
    return readFileSync(TIMES, "utf8").split("\n").filter(Boolean).map(Number);
  } catch {
    return []; // no read yet on this machine
  }
}

/** Record one read, by a page or by a test itself (_list-read.ts). */
export function noteListRead(): void {
  appendFileSync(TIMES, `${Date.now()}\n`);
}

/**
 * Wait until the minute has room. Looks again after each wait: while this test
 * slept, the other browser's test may have used the room that came free.
 */
export async function waitForRoom(info: Pick<TestInfo, "timeout" | "setTimeout" | "annotations">, times = readTimes): Promise<void> {
  const own = info.timeout;
  let waited = 0;
  while (waited < MAX_WAIT_MS) {
    const waitMs = Math.min(waitForRoomMs(times(), Date.now()), MAX_WAIT_MS - waited);
    if (waitMs <= 0) break;
    waited += waitMs;
    // The wait is the runner's, not the page's. 0 means no limit, and stays 0.
    if (own > 0) info.setTimeout(own + waited);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  if (waited > 0) info.annotations.push({ type: "rate-limited", description: `waited ${Math.round(waited / 1000)} s for room to read the list` });
}

export async function startWithListBudget(context: BrowserContext, info: TestInfo): Promise<void> {
  await waitForRoom(info);
  context.on("response", (response: Response) => {
    if (isListRead(response.request()) && reachedTheServer(response.headers())) noteListRead();
  });
  // A read the page gave up on was counted by the server all the same.
  context.on("requestfailed", (request: Request) => {
    if (isListRead(request)) noteListRead();
  });
}
