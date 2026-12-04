// @ts-check
/**
 * Module:   use-home-filter-gate
 * Purpose:  MEH-3887 — the browser half of lib/home-filter-gate-inline.js.
 *           While html[data-home-filtered] is set, the default grid and the
 *           sections under it are hidden and a skeleton holds one screen. This
 *           hook removes the flag in the commit that ends the first filtered
 *           load (a layout effect, so the list is on screen in the same frame),
 *           and returns whether the skeleton is still needed.
 * Does NOT: decide whether the URL is filtered. The inline script did, from the
 *           same taxonomy readHomeUrl reads (HomeFilterGate.test.js).
 * Related:  lib/use-home-page.js (calls it with producersLoading),
 *           app/[locale]/home/HomeProducersGrid.jsx (the skeleton slot),
 *           app/globals.css (`[data-home-filtered]` rules).
 * History:  MEH-3887 (creation).
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { HOME_FILTER_GATE_ATTR, releaseHomeFilterGate } from "@/lib/home-filter-gate-inline";

const useIsomorphicLayoutEffect = globalThis.window === undefined ? useEffect : useLayoutEffect;

/** A filtered load that never ends (a hung request) still shows the page. */
export const HOME_FILTER_GATE_CAP_MS = 8000;

/**
 * @param {boolean} producersLoading the home feed's loading flag
 * @returns {boolean} true while the gate holds (server render included)
 */
export function useHomeFilterGate(producersLoading) {
  // The server cannot know the query, so it always renders the skeleton slot
  // (hidden by CSS unless the flag is set); the first client render matches.
  const [pending, setPending] = useState(true);
  const sawLoadRef = useRef(false);

  useIsomorphicLayoutEffect(() => {
    const flagged = document.documentElement.hasAttribute(HOME_FILTER_GATE_ATTR);
    if (producersLoading) sawLoadRef.current = true;
    // Not flagged: a default load (or the failsafe already fired). Flagged:
    // wait for the filtered load to start and end.
    if (!flagged || (sawLoadRef.current && !producersLoading)) {
      releaseHomeFilterGate();
      setPending(false);
    }
  }, [producersLoading]);

  useEffect(() => {
    const cap = setTimeout(() => {
      releaseHomeFilterGate();
      setPending(false);
    }, HOME_FILTER_GATE_CAP_MS);
    return () => {
      clearTimeout(cap);
      // Leaving home never keeps the flag (it only matches home markup, but
      // a later visit must start clean).
      releaseHomeFilterGate();
    };
  }, []);

  return pending;
}
