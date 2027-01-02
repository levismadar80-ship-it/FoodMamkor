// @ts-check
/**
 * Module:   one-tab
 * Purpose:  Run something while no other tab of this browser runs it under the
 *           same name (Web Locks).
 * Does NOT: know what is run. Callers: lib/send-once.js (the key of an order)
 *           and lib/api.js (renewing the sign-in).
 * Related:  Auth0's and Supabase's browser SDKs hold the same kind of lock
 *           around a token refresh.
 * History:  MEH-4467 (out of lib/send-once.js, 2/1/2027).
 */

/**
 * A browser without Web Locks, or one that refuses them, runs it unguarded.
 * With `waitMs` a tab gives up waiting for its turn and rejects like a request
 * that timed out; once its turn came, `run` takes as long as it takes.
 * @template T
 * @param {string} name @param {() => T | Promise<T>} run @param {number} [waitMs]
 * @returns {Promise<T>}
 */
export async function oneTabAtATime(name, run, waitMs) {
  if (typeof navigator === "undefined" || !navigator.locks) return run();
  let started = false;
  const turn = () => {
    started = true;
    return run();
  };
  const waiting = new AbortController();
  const timer = waitMs ? setTimeout(() => waiting.abort(), waitMs) : undefined;
  try {
    return await navigator.locks.request(name, { signal: waiting.signal }, turn);
  } catch (err) {
    if (started) throw err; // `run` itself failed
    if (waiting.signal.aborted) {
      throw Object.assign(new Error(`timeout of ${waitMs}ms exceeded`), { code: "ECONNABORTED" });
    }
    return run();
  } finally {
    clearTimeout(timer);
  }
}
