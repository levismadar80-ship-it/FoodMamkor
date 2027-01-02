// @ts-check
/**
 * Module:   request-wait
 * Purpose:  For a request that timed out: where it waited, as far as the
 *           browser can tell, so the Sentry report shows it.
 * Does NOT: change or repeat the request.
 * Why:      on 31/12 the admin's requests waited 15 s while the server's log
 *           shows they never reached it, and nothing recorded whether the tab
 *           was asleep, the browser never sent them, or they were lost on the way.
 * Related:  lib/api.js (the only caller).
 * History:  MEH-4467 (creation, 2/1/2027).
 */

/**
 * `sent` is false when the browser never put the request on the connection, and
 * null when it did not say. `protocol` tells HTTP/3 (which some networks drop) from HTTP/2.
 * @param {any} error what lib/api.js reports; anything but a timeout adds nothing
 */
export function whereItWaited(error) {
  if (error.code !== "ECONNABORTED" || typeof window === "undefined") return {};
  const [path] = String(error.config?.url ?? "").split("?");
  const timings = /** @type {PerformanceResourceTiming[]} */ (performance.getEntriesByType?.("resource") ?? []);
  const last = path && timings.filter((entry) => entry.name.split("?")[0].endsWith(path)).at(-1);
  const connection = last ? { sent: last.requestStart > 0, protocol: last.nextHopProtocol || null } : { sent: null, protocol: null };
  return { waited: { tab: document.visibilityState, online: navigator.onLine, ...connection } };
}
