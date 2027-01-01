/**
 * Module:   _list-read
 * Purpose:  A test's own reads (the public list, and through the shared page
 *           fixture any other address): wait out the backend's per-address
 *           limit when it answers 429, or a full server when it answers 503
 *           with `Retry-After`. A test's own sign-in waits the same way
 *           (`postLogin`): five a minute per address, shared by both workers.
 * Does NOT: hide any other answer. Another 5xx, a 404 or an empty list comes back on
 *           the first try, and a page that shows a 429 to a visitor is the
 *           page's own test, not this one.
 * Related:  e2e/login-retry.ts (the wait itself) · backend/app/routers/producers.py
 *           (`GET /producers`, 120 a minute per address)
 * History:  MEH-4467 (creation).
 *
 * In CI the two browsers, the site's own server and the tests' reads all leave
 * from the runner's one address, so they share one visitor's 120 a minute. On
 * 28/12/2026 the browsers alone asked 97 times inside a minute (run
 * 52212173161) and the next test's own read of the list was refused, twice, a
 * second apart. The backend says when the minute ends (`Retry-After`), so the
 * read waits until then. The wait is added to the test's time: it is the
 * runner's, not the page's.
 */
import { expect, test } from "@playwright/test";
import type { APIRequestContext, APIResponse } from "@playwright/test";
import { withRateLimitRetry } from "../login-retry";
import { isListUrl, noteListRead } from "./_list-budget";

/** Run one read again while the server turns it away, and give the test that time. */
async function waitingOut(url: string, read: () => Promise<APIResponse>): Promise<APIResponse> {
  const info = test.info();
  // Read once: in a `beforeAll` hook setTimeout changes the hook's time, while
  // `timeout` keeps answering with the test's, so a second wait adds to a sum.
  const own = info.timeout;
  let waited = 0;
  // Every try is counted: the server counts a refused one too.
  const counted = () => {
    if (isListUrl(url)) noteListRead();
    return read();
  };
  const { response } = await withRateLimitRetry(counted, {
    onRetry: ({ waitMs }) => {
      waited += waitMs;
      // 0 means no limit, and must stay 0.
      if (own > 0) info.setTimeout(own + waited);
      info.annotations.push({ type: "rate-limited", description: `${url}: turned away, waited ${Math.round(waitMs / 1000)} s` });
    },
  });
  return response;
}

/** Signs in as an account the spec names, waiting out a refusal. The caller checks the answer: a wrong password comes back on the first try. */
export function postLogin(request: APIRequestContext, data: { email: string; password: string | undefined }): Promise<APIResponse> {
  return waitingOut("/api/auth/login", () => request.post("/api/auth/login", { data }));
}

/** Request objects whose `get` already waits, so no read waits twice over. */
const waiting = new WeakSet<APIRequestContext>();

export async function readList(request: APIRequestContext, url: string): Promise<APIResponse> {
  const read = () => request.get(url);
  return waiting.has(request) ? read() : waitingOut(url, read);
}

/**
 * Make every `get` of a test's own request object wait out a refusal, so a
 * spec that reads data directly needs no helper of its own. The shared page
 * fixture calls it (_cloudinary-stub.ts). Only `get`: a write is never sent twice.
 */
export function waitOutRefusals(request: APIRequestContext): void {
  if (waiting.has(request)) return;
  waiting.add(request);
  const get = request.get.bind(request);
  request.get = (url, options) => waitingOut(url, () => get(url, options));
}

/** The most rows one answer of `GET /producers` holds. */
const ANSWER_ROWS = 100;

/** Every business on the site, also past the first hundred. Fails when a read is refused or the site is empty. */
export async function readAllBusinesses<T>(request: APIRequestContext): Promise<T[]> {
  const all: T[] = [];
  for (let total = 1; all.length < total; ) {
    const response = await readList(request, `/api/producers?limit=${ANSWER_ROWS}&offset=${all.length}`);
    expect(response.ok(), `GET /producers answered ${response.status()}`).toBe(true);
    const rows = (await response.json()) as T[];
    expect(rows.length, `GET /producers gave no rows after ${all.length} of ${total}`).toBeGreaterThan(0);
    all.push(...rows);
    total = Number(response.headers()["x-total-count"]);
  }
  return all;
}
