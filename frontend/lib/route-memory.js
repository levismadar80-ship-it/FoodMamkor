// @ts-check
"use client";

/**
 * Module:   route-memory
 * Purpose:  Small facts about client-side navigation that the page
 *           components cannot learn on their own, and one use of them:
 *           1. useRevealSkip() — has the reader already been on this route in
 *              this tab? Entrance animations (fade + slide) play on the first
 *              visit only; coming BACK to a list shows it as it was.
 *           2. consumeHistoryReturn() — is this mount a return through the
 *              browser history (back / forward / reload), as opposed to a fresh
 *              arrival through a link (e.g. the logo)?
 *           3. useShownAgain() — is this run of a data effect only the page
 *              being shown again (Back to a page Next kept alive), with the
 *              same inputs it already loaded? Then refresh quietly.
 * History:  MEH-2714 — on the homepage, back from a business card replayed the
 *           card entrance (cards at opacity 0 for ~0.5s), which read as "the
 *           whole page rendered again"; and a scroll position stashed by an
 *           earlier reload was restored on a plain logo click, landing the
 *           reader mid-page instead of at the top.
 *
 * Module state lives for the life of the JS document: a full reload starts
 * fresh, a client-side navigation keeps it. That is exactly the boundary we
 * want — a reload is a new visit, a back-navigation is not.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

// A reveal is also rendered on the server; React 18 warns about a
// layout effect there (same pattern as components/ui/Tooltip.jsx).
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const leftPaths = new Set();
let popPath = null;
let documentEntryConsumed = false;

/**
 * Route-level: records a path as LEFT when the pathname actually changes.
 * Mounted once, in the root layout (SmoothScrollProvider), so a block that
 * unmounts while the reader stays on the route (a conditional section, a
 * skeleton→content swap) never marks it — only leaving the route does.
 */
export function useTrackRouteLeaves() {
  const pathname = usePathname();
  const prev = useRef(null);
  // Compared against the previous path, not done in a cleanup: StrictMode's
  // dev mount→cleanup→mount would otherwise mark the route the reader is on.
  useEffect(() => {
    if (prev.current !== null && prev.current !== pathname) {
      leftPaths.add(prev.current);
      // A history step that was for another route (e.g. a hash step on /) and
      // was never consumed must not count for a later arrival.
      if (popPath !== null && popPath !== pathname) popPath = null;
    }
    prev.current = pathname;
  }, [pathname]);
}

/**
 * True when the reader has already been on — and left — the current route in
 * this document, by ANY way back (browser back, the logo, the bottom nav): the
 * entrance animation is a first-visit effect, so a second visit in the same
 * tab never replays it. Sections that mount late on the first visit (after their data
 * arrives) still animate, because the route is marked only on leave. Always
 * false on the server and on the first hydration render, so server and client
 * markup agree.
 */
export function useRevealSkip() {
  const pathname = usePathname();
  const [skip, setSkip] = useState(() => typeof window !== "undefined" && leftPaths.has(pathname));
  // MEH-3987: a page that is kept alive while another one is open is not
  // mounted again on the way back, so the line above never runs a second
  // time; its effects do, and framer-motion then played the entrance again
  // from the hidden pose. Leaving is recorded here instead: the cleanup runs
  // as the page is hidden, before it can be shown again.
  useIsomorphicLayoutEffect(() => () => setSkip(true), []);
  return skip;
}

/** A producer-card background tap uses router.push; its buttons are local. */
export function isListDepartureClick(/** @type {MouseEvent} */ event) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  const target = event.target;
  if (!(target instanceof Element)) return false;
  const link = target.closest("a[href]");
  if (link) return /** @type {HTMLAnchorElement} */ (link).target !== "_blank";
  return !target.closest("button") && !!target.closest('[data-testid="producer-card"]');
}

const entryPath = typeof window !== "undefined" ? window.location.pathname : null;

if (typeof window !== "undefined") {
  // popstate fires before the App Router renders the restored route, and
  // location already points at the destination — so the path identifies which
  // route the history step was FOR (a back to /a must not count for /b).
  window.addEventListener("popstate", () => {
    popPath = window.location.pathname;
  });
}

/**
 * Call once per mount, from an effect (behind a ref guard — the call consumes
 * module state, so a second StrictMode run must not call it again). A pending
 * back step for a route that never asks (e.g. /about) stays set until the next
 * call, which compares paths and drops it. Returns true when this mount is a
 * history return to the current route:
 *  - a client-side back/forward (popstate) that landed on this path, or
 *  - the document's own entry route, loaded by reload or back_forward.
 * A link click (push navigation) returns false.
 */
export function consumeHistoryReturn() {
  if (typeof window === "undefined") return false;
  const here = window.location.pathname;
  if (popPath !== null) {
    const hit = popPath === here;
    popPath = null;
    if (hit) {
      documentEntryConsumed = true;
      return true;
    }
  }
  if (!documentEntryConsumed && here === entryPath) {
    documentEntryConsumed = true;
    const nav = /** @type {PerformanceNavigationTiming | undefined} */ (
      window.performance?.getEntriesByType?.("navigation")?.[0]
    );
    const type = nav?.type;
    return type === "reload" || type === "back_forward";
  }
  documentEntryConsumed = true;
  return false;
}

/**
 * MEH-2863: a page Next keeps alive (`cacheComponents`, React Activity) keeps
 * its state while hidden, but React cleans up its effects then and runs them
 * again when the page is shown. A data effect that sets its loading flag on
 * every run therefore swaps the list for a skeleton on Back, although the
 * list on screen is the one the reader left (measured on /events with a city
 * filter, 11/12). React has no API that says "this run is a re-show"; the
 * test here is the one that holds: an effect runs again with the inputs it
 * already ran with only when its component was hidden and shown (or, in
 * development, by StrictMode's double run, where a quiet load is harmless).
 *
 * Returns `shownAgain(key)`: true when `key` equals the key of the previous
 * call from this component. Call it once per effect run, before any early
 * return that should not count as a run, with the effect's inputs joined
 * into a string.
 * @returns {(key: string) => boolean}
 */
export function useShownAgain() {
  const lastKey = useRef(/** @type {string | null} */ (null));
  // Stable, so it is safe in a dependency list.
  return useCallback((key) => {
    const again = lastKey.current === key;
    lastKey.current = key;
    return again;
  }, []);
}
