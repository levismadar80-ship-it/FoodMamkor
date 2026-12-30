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
const TIMES = join(tmpdir(), "e2e-list-reads.txt");

/** How long until at most `max` of the reads at `times` are in the last minute. */
export function waitForRoomMs(times: number[], now: number, max: number = MAX_READS_BEFORE_A_TEST): number {
  const recent = times.filter((t) => t > now - WINDOW_MS).sort((a, b) => a - b);
  const mustPass = recent[recent.length - max - 1];
  return mustPass === undefined ? 0 : mustPass + WINDOW_MS - now;
}

const isListRead = (request: Request): boolean =>
  request.method() === "GET" && new URL(request.url()).pathname === "/api/producers";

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

export async function startWithListBudget(context: BrowserContext, info: TestInfo): Promise<void> {
  const waitMs = waitForRoomMs(readTimes(), Date.now());
  if (waitMs > 0) {
    // The wait is the runner's, not the page's. 0 means no limit, and stays 0.
    if (info.timeout > 0) info.setTimeout(info.timeout + waitMs);
    info.annotations.push({ type: "rate-limited", description: `waited ${Math.round(waitMs / 1000)} s for room to read the list` });
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  context.on("response", (response: Response) => {
    if (isListRead(response.request()) && reachedTheServer(response.headers())) noteListRead();
  });
  // A read the page gave up on was counted by the server all the same.
  context.on("requestfailed", (request: Request) => {
    if (isListRead(request)) noteListRead();
  });
}
