// @ts-check
/**
 * Module:   back-first-frame
 * Purpose:  MEH-4167 — the field metric «Back to first frame». Times each Back
 *           (popstate) from the event to the first animation frame after it:
 *           how long the page stayed frozen before it painted again. The iOS
 *           simulator measured 366–504 ms on /producers before the Intl cache
 *           (PR #6246); this tells us what real phones see, and whether a
 *           release brings it back.
 * Does NOT: run on a bfcache restore or a cross-document Back (no popstate),
 *           a Back before hydration, or time async work after the first frame
 *           (a transition, Suspense data). A Forward is counted too: it is the
 *           same traversal, and so is a same-page Back that only undoes a
 *           pushed history entry (the category pick on /producers): read the
 *           heavy case (Back from a business page) by $pathname together with
 *           the previous page. A reading whose frame started before the event
 *           (negative) is dropped, so the data leans slow. The first reading
 *           of a page load waits for the lazy PostHog import, so its
 *           $current_url can already be the next page.
 *           Sends nothing by itself: `report` decides (trackEvent, consent-gated).
 */

/** At most this many readings per page load, so a long session of Backs does
 *  not flood PostHog. */
export const MAX_REPORTS = 20;
/** A reading over this is not a frozen frame but a tab in the background or
 *  a clock mismatch. */
const MAX_MS = 10000;

/**
 * @param {any} win the window (injected for tests)
 * @param {(props: {ms: number}) => void} report
 * @returns {() => void} uninstall
 */
export function installBackFirstFrame(win, report) {
  let sent = 0;
  /** @param {Event} e */
  const onPop = (e) => {
    if (sent >= MAX_REPORTS) return;
    if (win.document?.visibilityState === "hidden") return;
    const t0 = e.timeStamp;
    // Both are DOMHighResTimeStamp on the same time origin: the frame's start
    // time minus the event's is the freeze.
    win.requestAnimationFrame((/** @type {number} */ ts) => {
      const ms = Math.round(ts - t0);
      // Hidden between the event and the frame: the frame waited for the tab,
      // not for the page.
      if (win.document?.visibilityState === "hidden") return;
      if (ms < 0 || ms > MAX_MS || sent >= MAX_REPORTS) return;
      sent += 1;
      report({ ms });
    });
  };
  win.addEventListener("popstate", onPop);
  return () => win.removeEventListener("popstate", onPop);
}
