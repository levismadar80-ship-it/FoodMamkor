// @ts-check
/**
 * Module:   existence-lookup
 * Purpose:  The shared fetch the middleware's existence checks go through
 *           (middleware.js producerExists / entityExists / dietPageExists,
 *           lib/middleware-exists.js). Two things on top of a plain fetch:
 *           1. A short cache of ANSWERED lookups, per warm instance, with
 *              in-flight sharing: the same slug asked twice at once costs one
 *              backend GET, and asked again within LOOKUP_TTL_MS costs none.
 *           2. A breaker: once lookups time out or cannot connect twice
 *              within 10 s, every
 *              existence check fails open at once for BREAKER_OPEN_MS instead
 *              of each request waiting its own 3 s for a backend that is down.
 * Does NOT: decide what a status means — the callers keep their own mapping
 *           (404 → absent, 410 → gone, anything else → fail open).
 * Contract: fail OPEN. Only an answer the caller marks cacheable is kept; a
 *           5xx, a 429, a timeout or a throw is never cached.
 * History:  MEH-4605 #1 (11/12/2026) — Vercel runtime errors, 7 days:
 *           `[middleware/producerExists] fetch threw … TimeoutError` × 65,
 *           in bursts of the same slug (/pri-teva 4× in 3 s on 7/12) and
 *           during the 6–7/12 backend outage. `next: { revalidate }` is not
 *           honoured in middleware (see middleware.js producerExists), so
 *           nothing cached these lookups before.
 */

import { asSiteServer } from "@/lib/site-server-headers";

/** How long an answered lookup is reused (the same 60 s the hint asked for). */
export const LOOKUP_TTL_MS = 60_000;
/** How long existence checks are skipped once the breaker opens. */
export const BREAKER_OPEN_MS = 30_000;
/**
 * It opens on the second timeout or failed connect within BREAKER_WINDOW_MS,
 * so one slow GET (say a single /categories read) does not pause every check.
 */
export const BREAKER_THRESHOLD = 2;
const BREAKER_WINDOW_MS = 10_000;
/**
 * The cache is keyed by URL, and the URL space is reachable by anyone (every
 * slug-shaped path is a key). On reaching the cap the cache is cleared, as
 * middleware.js does for its reported-5xx set.
 */
const LOOKUP_CACHE_CAP = 1000;
/** Per-request bound, unchanged from MEH-1521. */
const EXISTENCE_TIMEOUT_MS = 3000;

/** The error a skipped fetch throws while the breaker is open. */
class ExistenceBreakerOpen extends Error {
  constructor() {
    super("existence checks paused after a backend timeout — failing open");
    this.name = "ExistenceBreakerOpen";
  }
}

/** @type {Map<string, { at: number, value: unknown }>} */
const cache = new Map();
/** @type {Map<string, Promise<unknown>>} */
const inflight = new Map();
let breakerOpenUntil = 0;
/** @type {number[]} times of the recent throws, newest last */
let recentThrows = [];

/** Test hook (called from __tests__/setup.js before every test). */
export function _resetExistenceLookup() {
  cache.clear();
  inflight.clear();
  breakerOpenUntil = 0;
  recentThrows = [];
}

/** @param {number} [now] */
function isBreakerOpen(now = Date.now()) {
  return now < breakerOpenUntil;
}

/**
 * fetch with the 3 s bound. While the breaker is open it throws
 * ExistenceBreakerOpen without a request; a throw from fetch itself (timeout,
 * refused connection) is re-thrown, and the second one within
 * BREAKER_WINDOW_MS opens the breaker. An HTTP answer of
 * any status is returned as is — a 5xx is an answer, not an outage of reach.
 * @param {string} url
 * @param {RequestInit & { next?: unknown }} [init]
 * @returns {Promise<Response>}
 */
export async function existenceFetch(url, init = {}) {
  if (isBreakerOpen()) throw new ExistenceBreakerOpen();
  try {
    return await fetch(url, { ...asSiteServer(url, init), signal: AbortSignal.timeout(EXISTENCE_TIMEOUT_MS) });
  } catch (err) {
    const now = Date.now();
    recentThrows = [...recentThrows.filter((t) => now - t < BREAKER_WINDOW_MS), now];
    if (recentThrows.length >= BREAKER_THRESHOLD) {
      breakerOpenUntil = now + BREAKER_OPEN_MS;
      recentThrows = [];
    }
    throw err;
  }
}

/**
 * Runs `run` once per key at a time, and reuses its value for LOOKUP_TTL_MS
 * when it says the value may be kept.
 * @template T
 * @param {string} key — the backend URL asked
 * @param {() => Promise<{ value: T, keep: boolean }>} run
 * @returns {Promise<T>}
 */
export async function cachedLookup(key, run) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < LOOKUP_TTL_MS) return /** @type {T} */ (hit.value);
  if (hit) cache.delete(key);
  const pending = inflight.get(key);
  if (pending) return /** @type {Promise<T>} */ (pending);
  const p = (async () => {
    try {
      const { value, keep } = await run();
      if (keep) {
        if (cache.size >= LOOKUP_CACHE_CAP) cache.clear();
        cache.set(key, { at: Date.now(), value });
      }
      return value;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}
