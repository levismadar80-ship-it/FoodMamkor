/**
 * Module:   _feed-get
 * Purpose:  GET a public feed (`/api/producers…`) from E2E and wait out the
 *           backend's rate limiter instead of failing on its 429.
 * Does NOT: retry anything but a 429. A 5xx, a 404 or a network error comes
 *           back on the first try, so a broken backend is still a loud red.
 * History:  MEH-4634 — staging run 49167430298 (13/12): four producer-detail
 *           tests failed «GET /producers must respond 2xx — got 429». The
 *           route allows 120/minute per IP (routers/producers.py) and the whole
 *           suite runs from one runner IP, so a busy minute spends the window.
 */
import type { APIRequestContext, APIResponse } from "@playwright/test";

/** Longest single wait, in seconds: one limiter window plus a margin. */
export const MAX_WAIT_S = 65;
/** Tries in all, the first one included. */
export const MAX_TRIES = 3;

type Getter = Pick<APIRequestContext, "get">;

/** Seconds to wait for a 429, from its Retry-After header (seconds form), else one window. */
export function retryAfterSeconds(res: Pick<APIResponse, "headers">): number {
  const raw = Number.parseInt(res.headers()["retry-after"] ?? "", 10);
  const s = Number.isFinite(raw) && raw > 0 ? raw : 60;
  return Math.min(s, MAX_WAIT_S);
}

export async function getFeed(
  request: Getter,
  path: string,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<APIResponse> {
  let res = await request.get(path);
  for (let attempt = 1; attempt < MAX_TRIES && res.status() === 429; attempt++) {
    const wait = retryAfterSeconds(res);
    // stdout only: the flaky gate does not read it, a reader of the log does.
    console.log(`[feed-get] ${path} answered 429 (try ${attempt}); waiting ${wait}s`);
    await sleep(wait * 1000);
    res = await request.get(path);
  }
  return res;
}
