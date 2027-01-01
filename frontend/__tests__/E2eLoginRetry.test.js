import { describe, it, expect, vi } from "vitest";
import {
  withRateLimitRetry,
  retryDelayMs,
  MAX_ATTEMPTS,
  FALLBACK_WAIT_MS,
  MAX_WAIT_MS,
  loginFailureMessage,
} from "../e2e/login-retry";

// MEH-2895 — global-setup's login survives the per-IP rate limit.
//
// `/auth/login` is 5/minute per client IP. A second suite in the same minute
// from the same IP got a 429 on its first login, global-setup threw, and the
// run executed 0 tests. The retry is the whole fix; it is pure apart from the
// injected sleep, so it is tested here without a backend or a real clock.

const NOW = 1_757_000_000_000;

/** A response-like object with the two methods the module reads. */
const res = (status, headers = {}) => ({
  status: () => status,
  headers: () => headers,
});

/** An attempt function that returns `statuses` in order, recording each call. */
function sequence(...responses) {
  const queue = [...responses];
  const fn = vi.fn(async () => {
    if (queue.length === 0) throw new Error("attempt called more often than scripted");
    return queue.shift();
  });
  return fn;
}

const noSleep = () => {
  const waits = [];
  return { waits, sleep: async (ms) => void waits.push(ms) };
};

describe("withRateLimitRetry (MEH-2895)", () => {
  it("429 then 200 → returns the 200 after one fallback wait", async () => {
    const attempt = sequence(res(429), res(200));
    const { waits, sleep } = noSleep();
    const { response, attempts } = await withRateLimitRetry(attempt, { sleep, now: () => NOW });
    expect(response.status()).toBe(200);
    expect(attempts).toBe(2);
    expect(attempt).toHaveBeenCalledTimes(2);
    expect(waits).toEqual([FALLBACK_WAIT_MS]);
  });

  it("429 on every attempt → stops at MAX_ATTEMPTS and hands back the 429", async () => {
    const attempt = sequence(...Array.from({ length: MAX_ATTEMPTS }, () => res(429)));
    const { waits, sleep } = noSleep();
    const { response, attempts } = await withRateLimitRetry(attempt, { sleep, now: () => NOW });
    expect(response.status()).toBe(429);
    expect(attempts).toBe(MAX_ATTEMPTS);
    expect(attempt).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    // One wait between each pair of attempts, none after the last.
    expect(waits).toHaveLength(MAX_ATTEMPTS - 1);
    // The waits must add up to at least one full limiter window (60 s), or the
    // last attempt can land in the window that refused the first.
    expect(waits.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(60_000);
  });

  it.each([200, 401, 422, 500, 502, 503])(
    "%i on the first attempt → returned at once, no wait, no second call",
    async (status) => {
      const attempt = sequence(res(status));
      const { waits, sleep } = noSleep();
      const { response, attempts } = await withRateLimitRetry(attempt, { sleep, now: () => NOW });
      expect(response.status()).toBe(status);
      expect(attempts).toBe(1);
      expect(waits).toEqual([]);
    },
  );

  // MEH-4467: staging answered GET /producers and a login with this at
  // 02:23:42Z on 29/12/2026, while several CI runs held every place it has.
  it("503 with Retry-After (a full server) → waits what it says, then tries again", async () => {
    const attempt = sequence(res(503, { "retry-after": "2" }), res(200));
    const { waits, sleep } = noSleep();
    const { response, attempts } = await withRateLimitRetry(attempt, { sleep, now: () => NOW });
    expect(response.status()).toBe(200);
    expect(attempts).toBe(2);
    expect(waits).toEqual([2_000]);
  });

  it("503 with Retry-After on every attempt → the 503 comes back", async () => {
    const attempt = sequence(...Array.from({ length: MAX_ATTEMPTS }, () => res(503, { "retry-after": "2" })));
    const { sleep } = noSleep();
    const { response, attempts } = await withRateLimitRetry(attempt, { sleep, now: () => NOW });
    expect(response.status()).toBe(503);
    expect(attempts).toBe(MAX_ATTEMPTS);
  });

  it("429 then 401 → the 401 comes back (a wrong password is not retried)", async () => {
    const attempt = sequence(res(429), res(401), res(200));
    const { sleep } = noSleep();
    const { response, attempts } = await withRateLimitRetry(attempt, { sleep, now: () => NOW });
    expect(response.status()).toBe(401);
    expect(attempts).toBe(2);
  });

  // The sign-in renewal goes through here too: when its answer is lost on the
  // way, the server may have done it, so nothing is sent again.
  it("an answer lost on the way → the error comes back, nothing is sent again", async () => {
    const attempt = vi.fn(async () => {
      throw new Error("socket hang up");
    });
    const { waits, sleep } = noSleep();
    await expect(withRateLimitRetry(attempt, { sleep, now: () => NOW })).rejects.toThrow("socket hang up");
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(waits).toEqual([]);
  });

  it("uses Retry-After when the backend sends one", async () => {
    const attempt = sequence(res(429, { "retry-after": "7" }), res(200));
    const { waits, sleep } = noSleep();
    await withRateLimitRetry(attempt, { sleep, now: () => NOW });
    expect(waits).toEqual([7_000]);
  });

  it("reports each retry to onRetry with the wait it is about to take", async () => {
    const attempt = sequence(res(429), res(429), res(200));
    const { sleep } = noSleep();
    const seen = [];
    await withRateLimitRetry(attempt, { sleep, now: () => NOW, onRetry: (i) => seen.push(i) });
    expect(seen).toEqual([
      { attempt: 1, waitMs: FALLBACK_WAIT_MS, status: 429 },
      { attempt: 2, waitMs: FALLBACK_WAIT_MS, status: 429 },
    ]);
  });
});

describe("retryDelayMs (MEH-2895)", () => {
  it("reads delta-seconds", () => {
    expect(retryDelayMs("30", NOW)).toBe(30_000);
  });

  it("reads an HTTP date relative to now", () => {
    const at = new Date(NOW + 12_000).toUTCString();
    // toUTCString drops milliseconds, so allow the sub-second remainder.
    const ms = retryDelayMs(at, NOW);
    expect(ms).toBeGreaterThan(11_000);
    expect(ms).toBeLessThanOrEqual(12_000);
  });

  it.each([undefined, null, "", "   ", "soon", "-5"])(
    "falls back on %j",
    (value) => {
      expect(retryDelayMs(value, NOW)).toBe(FALLBACK_WAIT_MS);
    },
  );

  it("caps a huge header at MAX_WAIT_MS and floors 0 / past dates at 1 s", () => {
    expect(retryDelayMs("3600", NOW)).toBe(MAX_WAIT_MS);
    expect(retryDelayMs("0", NOW)).toBe(1_000);
    expect(retryDelayMs(new Date(NOW - 60_000).toUTCString(), NOW)).toBe(1_000);
  });
});

describe("loginFailureMessage (MEH-2895)", () => {
  const args = ["producer", "demo-owner@example.com", "http://localhost:3000"];

  it("a final 429 names the rate limit, not the seed", () => {
    const msg = loginFailureMessage(...args, 429, MAX_ATTEMPTS);
    expect(msg).toContain("HTTP 429");
    expect(msg).toContain(`after ${MAX_ATTEMPTS} attempt(s)`);
    expect(msg).toContain("rate-limited");
    expect(msg).not.toContain("--sync-users");
  });

  it("a 401 points at the seed, not the rate limit", () => {
    const msg = loginFailureMessage(...args, 401, 1);
    expect(msg).toContain("HTTP 401");
    expect(msg).toContain("--sync-users");
    expect(msg).not.toContain("rate-limited");
  });
});
