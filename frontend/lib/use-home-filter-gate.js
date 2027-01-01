// @ts-check
/**
 * Module:   use-home-filter-gate
 * Purpose:  MEH-3887 — the browser half of lib/home-filter-gate-inline.js.
 *           While html[data-home-filtered] is set, the default grid and the
 *           sections under it are hidden and a skeleton holds one screen. This
 *           hook removes the flag in the commit that ends the first filtered
 *           load (an insertion effect: the list is on screen in the same frame,
 *           and a card's layout effect already measures a visible list. As a
 *           layout effect it ran after the cards', so useBadgesThatFit read a
 *           width of 0 and dropped a badge a frame later).
 *           The skeleton slot itself is pure CSS (shown only under the flag), so
 *           a default load pays no extra render.
 * Does NOT: decide whether the URL is filtered. The inline script did, from the
 *           same taxonomy readHomeUrl reads (HomeFilterGate.test.jsx).
 * Related:  lib/use-home-page.js (calls it with producersLoading),
 *           app/[locale]/home/HomeProducersGrid.jsx (the skeleton slot),
 *           app/globals.css (`[data-home-filtered]` rules).
 * History:  MEH-3887 (creation).
 */
import { useEffect, useInsertionEffect, useRef } from "react";
import { HOME_FILTER_GATE_ATTR, releaseHomeFilterGate } from "@/lib/home-filter-gate-inline";

/** A filtered load that never ends (a hung request) still shows the page. */
export const HOME_FILTER_GATE_CAP_MS = 8000;

/**
 * @param {boolean} producersLoading the home feed's loading flag
 */
export function useHomeFilterGate(producersLoading) {
  const sawLoadRef = useRef(false);

  useInsertionEffect(() => {
    const flagged = document.documentElement.hasAttribute(HOME_FILTER_GATE_ATTR);
    if (producersLoading) sawLoadRef.current = true;
    // Not flagged: a default load (or the failsafe already fired). Flagged:
    // wait for the filtered load to start and end.
    if (!flagged || (sawLoadRef.current && !producersLoading)) {
      releaseHomeFilterGate({ reserveResults: true });
    }
  }, [producersLoading]);

  useEffect(() => {
    // The list may still come after the cap: its box keeps one screen then too,
    // or a short list pulls the next section up under her eyes (CLS 0.29, 31/12).
    const cap = setTimeout(() => releaseHomeFilterGate({ reserveResults: true }), HOME_FILTER_GATE_CAP_MS);
    return () => {
      clearTimeout(cap);
      // Leaving home never keeps the flag (it only matches home markup, but
      // a later visit must start clean). In dev, StrictMode's simulated
      // unmount drops it at once, so the gate shows only in a production build.
      releaseHomeFilterGate();
    };
  }, []);
}
