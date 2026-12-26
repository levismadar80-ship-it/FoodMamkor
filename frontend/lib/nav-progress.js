// @ts-check

/**
 * Module:   nav-progress
 * Purpose:  The one record of "a navigation to another page has started and
 *           not yet arrived", for the top bar (components/NavigationProgress).
 * Touches:  nothing outside this module; written by instrumentation-client.js
 *           (Next's documented `onRouterTransitionStart`, every Link click,
 *           router.push and router.replace), read by the bar, which
 *           also moves the focus on arrival (lib/focus-new-page.js).
 * Does NOT: count a Back/Forward step (a kept page comes back at once) or a
 *           navigation that changes only the query or hash (the pathname,
 *           which is what ends the bar, would never change).
 * History:  MEH-2109 (the route loading.js files were removed).
 */

/** @type {string | null} the pathname a pending navigation is going to */
let target = null;
/** @type {Set<() => void>} */
const listeners = new Set();

function notifyListeners() {
  for (const fn of listeners) fn();
}

/**
 * @param {string} url the destination, as Next passes it
 * @param {"push" | "replace" | "traverse"} type
 */
export function navigationStarted(url, type) {
  if (typeof window === "undefined") return;
  const to = new URL(url, window.location.href).pathname;
  const next = type === "traverse" || to === window.location.pathname ? null : to;
  if (next === target) return;
  target = next;
  notifyListeners();
}

/** The pending destination arrived, was abandoned, or timed out. */
export function navigationSettled() {
  if (target === null) return;
  target = null;
  notifyListeners();
}

/** @param {() => void} fn */
export function subscribeNavProgress(fn) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function pendingTarget() {
  return target;
}

export function serverPendingTarget() {
  return null;
}
