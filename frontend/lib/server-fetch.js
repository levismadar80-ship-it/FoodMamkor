// @ts-check
import "server-only";
import { asSiteServer } from "@/lib/site-server-headers";
import { captureException } from "@/lib/sentry-capture";

/**
 * Module:   server-fetch
 * Purpose:  Resilient wrapper around `fetch` for server-side App Router data
 *           loads (generateMetadata / RSC page fetches) against the Railway
 *           backend. Adds an explicit timeout and a bounded backoff retry on
 *           transient socket errors.
 * Touches:  Railway backend over HTTP (no DB, no third party).
 * Does NOT: handle client/browser requests — that's `lib/api.js` (axios).
 *           This file is `server-only`; importing it from a client bundle is
 *           a build error.
 * Related:  app/[locale]/[slug]/page.js, app/[locale]/map/page.js,
 *           app/sitemap.js — the call-sites routed through serverFetch.
 * History:  MEH-977 (creation) — Vercel→Railway "fetch failed" resilience;
 *           MEH-4467: a read that fails for good is reported here, once, so
 *           the callers falling back to null no longer hide it.
 */

// MEH-977: Vercel→Railway server fetches intermittently throw
// `TypeError: fetch failed` whose `cause.code` is one of these — a dropped
// connection (Railway cold-start) or a stale undici keep-alive socket the
// Railway edge already closed. Both clear on an immediate retry against a
// warm container / fresh socket. We retry ONLY these; a non-transient error
// (DNS, TLS, abort) and any HTTP response (incl. 4xx/5xx) are NOT retried.
const TRANSIENT_CODES = new Set(["ECONNRESET", "UND_ERR_SOCKET"]);

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_RETRIES = 2;
const DEFAULT_BACKOFF_MS = 250; // 250ms → 500ms (≈2x backoff between attempts)

function transientCode(err) {
  // undici wraps the low-level error in `cause`; some paths set `code` directly.
  return err?.code ?? err?.cause?.code;
}

function isTransient(err) {
  return TRANSIENT_CODES.has(transientCode(err));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * `work`, or the signal's own error the moment it aborts. Passing a signal to
 * `fetch` is not enough: inside "use cache", Next refreshes a stored answer that
 * went stale WITHOUT it (next/dist/server/lib/patch-fetch.js, doOriginalFetch
 * with isStale), so a server that hung held the read for minutes and the build
 * failed on /sitemap.xml (30/12/2026).
 * @template T
 * @param {Promise<T>} work
 * @param {AbortSignal} signal
 * @returns {Promise<T>}
 */
async function untilAborted(work, signal) {
  let stop = () => {};
  const aborted = new Promise((_resolve, reject) => {
    stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
  try {
    return await Promise.race([work, aborted]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

/**
 * The caller's time limit covers the body too: headers can arrive and the rest hang.
 * @param {Response} res
 * @param {AbortSignal} signal
 */
function boundBody(res, signal) {
  for (const read of /** @type {const} */ (["json", "text"])) {
    const original = res[read];
    if (typeof original === "function") res[read] = () => untilAborted(original.call(res), signal);
  }
  return res;
}

/**
 * Every caller falls back to «nothing there» (null, an empty list), so this is
 * the one place a read that failed for good is still known as a failure. A read
 * its caller cancelled is not one. Only the first path segment goes out: later
 * ones can hold a preview code or a token. Of the query, only the names.
 *
 * MEH-4467: the numbers tell apart the causes of one and the same AbortError.
 * Many reads in flight: this page queued behind itself. elapsed_ms far past
 * timeout_ms: the function was frozen or busy, not the backend. Neither: the
 * backend's own log for that second says whether the request arrived.
 * @param {string|URL} url
 * @param {AbortSignal | null | undefined} callerSignal
 * @param {unknown} err
 * @param {{ elapsed_ms: number, timeout_ms: number, attempt: number, in_flight: number }} timing
 */
function reportFailedRead(url, callerSignal, err, timing) {
  if (callerSignal?.aborted) return;
  const { pathname, searchParams } = new URL(String(url), "http://x");
  captureException(err, {
    tags: { server_fetch: `/${pathname.split("/")[1] ?? ""}` },
    contexts: { server_fetch: { ...timing, params: [...new Set(searchParams.keys())].sort().join(",") } },
  });
}

/** Reads this process is waiting for right now. */
let inFlight = 0;

/**
 * Drop-in replacement for `fetch` on the server. Returns the `Response` (so
 * callers keep their existing `res.ok` / `res.json()` handling). Throws on a
 * timeout (AbortError) or after retries are exhausted — callers already wrap
 * in try/catch and fall back to null, so behaviour on permanent failure is
 * unchanged; the win is bounding the hang and absorbing transient blips.
 *
 * @param {string|URL} url
 * @param {RequestInit} [init]                fetch options (e.g. next.revalidate);
 *                                            a caller `signal` is composed with
 *                                            the internal timeout via AbortSignal.any
 * @param {object} [opts]
 * @param {number} [opts.timeoutMs=8000]      per-attempt timeout
 * @param {number} [opts.retries=2]           retries AFTER the first attempt
 * @param {number} [opts.backoffMs=250]       base backoff, doubled per retry
 * @returns {Promise<Response>}
 */
export async function serverFetch(
  url,
  init = {},
  { timeoutMs = DEFAULT_TIMEOUT_MS, retries = DEFAULT_RETRIES, backoffMs = DEFAULT_BACKOFF_MS } = {},
) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    // performance.now, not Date.now: a prerender may not read the clock.
    const startedAt = performance.now();
    inFlight += 1;
    const inFlightAtStart = inFlight;
    try {
      // MEH-977 (review): compose the timeout signal with any caller-provided
      // signal so serverFetch stays a true drop-in for fetch (a caller can
      // still cancel). AbortSignal.any is available on Node 18.17+ / 20+.
      const signal = init.signal
        ? AbortSignal.any([controller.signal, init.signal])
        : controller.signal;
      const res = await untilAborted(fetch(url, { ...asSiteServer(url, init), signal }), signal);
      return init.signal ? boundBody(res, init.signal) : res;
    } catch (err) {
      lastErr = err;
      // Only transient socket errors are worth retrying, and only if we have
      // attempts left. Everything else (incl. our own timeout AbortError)
      // propagates immediately.
      if (attempt < retries && isTransient(err)) {
        await sleep(backoffMs * 2 ** attempt);
        continue;
      }
      reportFailedRead(url, init.signal, err, {
        elapsed_ms: Math.round(performance.now() - startedAt),
        timeout_ms: timeoutMs,
        attempt: attempt + 1,
        in_flight: inFlightAtStart,
      });
      throw err;
    } finally {
      inFlight -= 1;
      clearTimeout(timer);
    }
  }
  // Unreachable (the loop either returns or throws), but keeps control-flow honest.
  throw lastErr;
}
