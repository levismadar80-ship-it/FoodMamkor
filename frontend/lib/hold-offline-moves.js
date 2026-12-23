// @ts-check

/**
 * Module:   hold-offline-moves
 * Purpose:  With no internet, keeps the reader on the page she is on when a
 *           link needs one we do not have. Without it the router hands the
 *           address to the browser, whose own error page replaces the site and
 *           whatever she had typed.
 * Touches:  the browser's Navigation API, a `navigate` listener on window.
 * Does NOT: act while the browser says it is online (a weak connection still
 *           ends as before), stop a page we already hold from opening (that
 *           move never reaches the browser), touch Back, a reload, a download,
 *           a form post or another site, or do anything in a browser without
 *           the API.
 * Why not `experimental.useOffline`: when only the page's request fails and the
 *           server answers, it retries with no pause (measured 23/12: about 30
 *           requests a second, for as long as the page is open).
 * Related:  components/OfflineNotice.jsx (says why nothing opened).
 * History:  MEH-4467 (creation).
 */

/** @param {any} event a NavigateEvent */
function leavesForAPageOfOurs(event) {
  if (!event.cancelable || event.destination.sameDocument) return false;
  if (event.navigationType !== "push" && event.navigationType !== "replace") return false;
  if (event.formData || (event.downloadRequest ?? null) !== null) return false;
  return new URL(event.destination.url).origin === window.location.origin;
}

/**
 * @param {() => void} onHeld called when a move was stopped
 * @returns {() => void} stops listening
 */
export function holdOfflineMoves(onHeld) {
  const navigation = /** @type {any} */ (window).navigation;
  if (!navigation) return () => {};
  const onNavigate = (/** @type {any} */ event) => {
    if (navigator.onLine !== false || !leavesForAPageOfOurs(event)) return;
    event.preventDefault();
    // The router asks for the move while React renders it. A state update made
    // right here joins that render, which never ends, and is never drawn.
    setTimeout(onHeld, 0);
  };
  navigation.addEventListener("navigate", onNavigate);
  return () => navigation.removeEventListener("navigate", onNavigate);
}
