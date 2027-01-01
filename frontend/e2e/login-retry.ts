/**
 * Module:   login-retry
 * Purpose:  Retry a request that the backend turned away unread and said when to
 *           come back: its rate limiter (429), or a full server (503 with
 *           `Retry-After`). Nothing else.
 * Does NOT: build the request, read credentials, or decide what any other error
 *           means — global-setup.ts does that, exactly as before. Pure apart from
 *           the injected `sleep`, so a unit test can exercise it without a
 *           browser, a backend or a real clock.
 * Related:  e2e/global-setup.ts (the login) · e2e/flows/_list-read.ts (the public list) ·
 *           backend/app/routers/auth.py (`/auth/login`, 5/minute per IP + 10 failed attempts per address in 15 minutes, MEH-3372) ·
 *           backend/app/rate_limit.py (the decorator limit keys on the client IP; the
 *           failed-attempt ceiling keys on the address)
 * History:  MEH-2895 (creation); MEH-4467 29/12/2026 (the full server)
 *
 * ─── Why this exists ───────────────────────────────────────────────────────
 *
 * `/auth/login` allows 5 requests a minute per client IP. global-setup logs in
 * three or four accounts in a row. A second suite starting within the same
 * minute from the same IP (two E2E shards, or a re-run right after a run) spends
 * the remaining permits, and the setup used to throw on the first 429: the run
 * then executed 0 tests (staging run on 541de4995, 10/11/2026).
 *
 * The backend says how long is left in `Retry-After` (rate_limit.py), and that
 * wins (capped). Without the header the fallback waits 20 s and tries up to 4
 * times: 3 waits = 60 s, which always crosses into a new one-minute window.
 *
 * The full server: staging's nightly and manual CI runs share its one backend
 * (until 30/12/2026 pushes did too), and each of its requests holds a place
 * (backend/app/db_bulkhead.py). When several runs overlap the places are all
 * taken, and a request that waited 10 s for one is answered 503 + `Retry-After: 2` without having run. On 29/12/2026 02:23:42Z
 * that answer to `GET /producers` failed flows/58 (run 52430364537), and a
 * login of another run in the same second.
 *
 * Every other answer returns on the first attempt. A 401 is a wrong password,
 * and a 5xx with no `Retry-After` is a broken backend (a request cut off in the
 * middle is one: it may have run): waiting would only hide them.
 */

export const MAX_ATTEMPTS = 4;
export const FALLBACK_WAIT_MS = 20_000;
/** Never wait longer than one limiter window plus a margin on a single header. */
export const MAX_WAIT_MS = 65_000;

/** The slice of Playwright's APIResponse this module reads. */
export type ResponseLike = {
  status(): number;
  headers(): Record<string, string>;
};

/** Refused before it ran, by an answer that asks to come back. */
function turnedAway(response: ResponseLike): boolean {
  return response.status() === 429 || (response.status() === 503 && Boolean(response.headers()["retry-after"]));
}

/**
 * How long to wait before the next attempt. `Retry-After` is either a number of
 * seconds or an HTTP date (RFC 9110 §10.2.3); anything unreadable falls back.
 */
export function retryDelayMs(
  retryAfter: string | undefined | null,
  nowMs: number,
  fallbackMs: number = FALLBACK_WAIT_MS,
): number {
  if (retryAfter == null || retryAfter.trim() === "") return fallbackMs;
  const value = retryAfter.trim();
  let ms: number;
  if (/^\d+$/.test(value)) {
    ms = Number(value) * 1000;
  } else {
    // An HTTP date always names a weekday and month. Without the letter check
    // V8 parses "-5" as the year 5 BC, which would read as "retry now".
    if (!/[a-z]/i.test(value)) return fallbackMs;
    const at = Date.parse(value);
    if (Number.isNaN(at)) return fallbackMs;
    ms = at - nowMs;
  }
  // A date in the past or "0" still needs a beat, or the retry lands in the
  // same window that just refused it.
  return Math.min(Math.max(ms, 1_000), MAX_WAIT_MS);
}

export type RetryOptions = {
  maxAttempts?: number;
  fallbackMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Called before each wait — global-setup logs it (never the credentials). */
  onRetry?: (info: { attempt: number; waitMs: number; status: number }) => void;
};

/**
 * Run `attempt` until it is not turned away, or until `maxAttempts` is spent.
 * Returns the LAST response either way: the caller's existing `ok()` check then
 * reports a final 429 or 503 as the failure it is.
 */
export async function withRateLimitRetry<R extends ResponseLike>(
  attempt: () => Promise<R>,
  {
    maxAttempts = MAX_ATTEMPTS,
    fallbackMs = FALLBACK_WAIT_MS,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = Date.now,
    onRetry,
  }: RetryOptions = {},
): Promise<{ response: R; attempts: number }> {
  let response = await attempt();
  let attempts = 1;
  while (turnedAway(response) && attempts < maxAttempts) {
    const waitMs = retryDelayMs(response.headers()["retry-after"], now(), fallbackMs);
    onRetry?.({ attempt: attempts, waitMs, status: response.status() });
    await sleep(waitMs);
    response = await attempt();
    attempts += 1;
  }
  return { response, attempts };
}

/**
 * The error global-setup throws when a login still fails. Kept here, beside the
 * retry, so the 429 wording is unit-tested: a final 429 must read as the rate
 * limit, never as a seeding problem (which sends the reader to re-seed staging).
 */
export function loginFailureMessage(
  role: string,
  email: string,
  baseURL: string,
  status: number,
  attempts: number,
): string {
  const head =
    `[global-setup] login failed for ${role} (${email}) at ${baseURL}: ` +
    `HTTP ${status} after ${attempts} attempt(s).`;
  return status === 429
    ? `${head} Still rate-limited (5/minute per IP, or 10 failed attempts on this address in 15 minutes — MEH-3372) — another suite is logging in from the same IP, or this account had wrong-password attempts.`
    : `${head} Did the staging --sync-users run succeed?`;
}
