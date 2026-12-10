// @ts-check
/**
 * Module:   back-first-frame
 * Purpose:  MEH-4167 — the field metric «Back to first frame». Times each Back
 *           (popstate) from the event to the first animation frame after it:
 *           how long the page stayed frozen before it painted again. The iOS
 *           simulator measured 366–504 ms on /producers before the Intl cache
 *           (PR #6246); this tells us what real phones see, and whether a
 *           release brings it back.
 * Does NOT: run on a bfcache restore (no JS work to time) or a first load.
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
      if (ms < 0 || ms > MAX_MS || sent >= MAX_REPORTS) return;
      sent += 1;
      report({ ms });
    });
  };
  win.addEventListener("popstate", onPop);
  return () => win.removeEventListener("popstate", onPop);
}
