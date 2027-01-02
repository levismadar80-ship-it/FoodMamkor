// @ts-check
"use client";

/**
 * Module:   use-list-return
 * Purpose:  Back from a card on an infinite-scroll list returns the reader to
 *           the pages she had loaded and to her place in them, the way the big
 *           sites do (Etsy, Airbnb, Wolt).
 * Touches:  sessionStorage key `list-return:<key>` (this tab only).
 * Does NOT: decide whether a mount is a history return — that is
 *           consumeHistoryReturn() in lib/route-memory.js; and it does not
 *           fetch: the pages come back from what was already loaded.
 * Related:  lib/use-home-page.js (the homepage's own MEH-23/MEH-2714 restore of
 *           a "load more" count, the same click-capture stash),
 *           components/ProducersClient.jsx (the first caller),
 *           e2e/flows/manual/nav-throttled.spec.ts (the guard).
 * History:  MEH-3810 — on /producers, scrolling loaded a second page; Back
 *           remounted the list with the server's first page only, so the card
 *           the reader opened no longer existed and she landed ~750 px away
 *           (staging, 25/11, 3 of 3 runs).
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { consumeHistoryReturn, isListDepartureClick } from "@/lib/route-memory";
import { restoreScrollTo } from "@/lib/restore-scroll";

const PREFIX = "list-return:";
/** Above this many loaded rows nothing is saved: the list starts over. */
export const MAX_RESTORED_ITEMS = 240;
const RESTORE_TOLERANCE_PX = 2;
/** A stash older than this is another visit: the list starts over (the same
 *  bound as `meh_order_again`, docs/SYSTEM_MAP.md). */
const MAX_AGE_MS = 30 * 60 * 1000;
/** Frames to wait for the restored rows to make the page tall enough. */
const REACH_WAIT_FRAMES = 120;
// Layout effects do not run on the server; on the client they run before paint.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * @typedef {{ items: any[], nextPage: number, hasMore: boolean, total: number }} ListPages
 * @param {{
 *   key: string,
 *   enabled: boolean,
 *   pages: ListPages,
 *   rememberFirstPage?: boolean,
 *   restore: (saved: ListPages) => void,
 * }} opts
 *  `enabled` false (a filter or a non-default sort is on) clears the stash, so
 *  a filtered list is never restored as the plain one.
 */
export function useListReturn({ key, enabled, pages, restore, rememberFirstPage = false }) {
  const latest = useRef({ enabled, pages, restore, rememberFirstPage, href: "" });
  // Read by the click stash, which runs after every render that matters.
  useEffect(() => {
    latest.current = { enabled, pages, restore, rememberFirstPage, href: window.location.pathname + window.location.search };
  });
  const ran = useRef(false);
  /** The offset to restore, set on a history return until the commit that
   *  renders the restored rows (or the timeout below) takes it. */
  const pendingY = useRef(/** @type {number | null} */ (null));
  const cancelWait = useRef(/** @type {(() => void) | null} */ (null));

  // MEH-4605: both steps are layout effects, as on the home page (MEH-3983).
  // They used to run in a useEffect and requestAnimationFrame, so the list
  // painted once at the browser's restore (on an iPhone, clamped by the
  // shorter page being left) and jumped a frame later. restore() sets state
  // from a layout effect, which React renders before the browser paints; the
  // effect after it scrolls in that same frame.
  // DO NOT move these back to useEffect / requestAnimationFrame.
  useIsomorphicLayoutEffect(() => {
    // consumeHistoryReturn() consumes module state; StrictMode runs this twice.
    if (ran.current) return;
    ran.current = true;
    if (!consumeHistoryReturn()) return;
    const saved = readSaved(key);
    if (!saved) return;
    pendingY.current = saved.y;
    latest.current.restore(saved.pages);
    // No commit made the offset reachable (restore changed nothing, or the
    // rows are still too short): wait for it frame by frame, as before.
    const timer = setTimeout(() => {
      if (pendingY.current === null) return;
      const y = pendingY.current;
      pendingY.current = null;
      cancelWait.current = scrollWhenReachable(key, y);
    }, 0);
    return () => {
      clearTimeout(timer);
      cancelWait.current?.();
    };
  }, [key]);

  useIsomorphicLayoutEffect(() => {
    const y = pendingY.current;
    if (y === null || !reachable(y)) return;
    pendingY.current = null;
    if (Math.abs(window.scrollY - y) > RESTORE_TOLERANCE_PX) restoreScrollTo(key, y);
  });

  useEffect(() => {
    const stash = () => writeSaved(key, latest.current);
    // A client-side navigation never fires pagehide: stash on the link click
    // itself, capture phase, before the router moves anything (use-home-page.js).
    const onClick = (/** @type {MouseEvent} */ e) => {
      if (isListDepartureClick(e)) stash();
    };
    // popstate: Back/Forward away from the list fires before the router
    // renders the next route, so the offset is still the list's.
    window.addEventListener("pagehide", stash);
    window.addEventListener("popstate", stash);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("pagehide", stash);
      window.removeEventListener("popstate", stash);
      document.removeEventListener("click", onClick, true);
    };
  }, [key]);
}

/** @param {string} key @param {{ enabled: boolean, pages: ListPages, rememberFirstPage?: boolean, href: string }} cur */
function writeSaved(key, { enabled, pages, rememberFirstPage, href }) {
  try {
    if (!enabled || (!rememberFirstPage && pages.items.length === 0) || pages.items.length > MAX_RESTORED_ITEMS) {
      window.sessionStorage.removeItem(PREFIX + key);
      return;
    }
    const entry = { href, search: href.slice(href.indexOf("?") < 0 ? href.length : href.indexOf("?")), y: window.scrollY, at: Date.now(), pages };
    window.sessionStorage.setItem(PREFIX + key, JSON.stringify(entry));
  } catch {
    // private mode or a full quota — Back then starts the list over, as before.
  }
}

/** @param {string} key @returns {{ y: number, pages: ListPages } | null} */
function readSaved(key) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- restores the list and scroll on Back only, the state the visitor left (MEH-3810)
    const raw = window.sessionStorage.getItem(PREFIX + key);
    const e = raw ? JSON.parse(raw) : null;
    // Another query (a filter, ?page=N) is another list.
    if (!e || (e.href ? e.href !== window.location.pathname + window.location.search : e.search !== window.location.search)) return null;
    if (!Number.isFinite(e.at) || Date.now() - e.at > MAX_AGE_MS) return null;
    const p = e.pages;
    const ok =
      Array.isArray(p?.items) && Number.isFinite(p.nextPage) && typeof p.hasMore === "boolean" &&
      Number.isFinite(p.total) && Number.isFinite(e.y);
    return ok ? { y: e.y, pages: p } : null;
  } catch {
    // garbled saved position: the list opens at the top
    return null;
  }
}

/** True when the page is tall enough to scroll to `y`. @param {number} y */
function reachable(y) {
  return document.documentElement.scrollHeight - window.innerHeight >= y;
}

/** Scroll to `y` once the restored rows make it reachable; leave a correct
 *  native restore alone (overriding it moved the card, MEH-2714). Gives up
 *  when the reader scrolls or taps herself, or the list unmounts.
 *  @returns {() => void} cancel */
function scrollWhenReachable(/** @type {string} */ key, /** @type {number} */ y, /** @type {() => void} */ done = () => {}) {
  let frames = 0;
  let raf = 0;
  const INPUT = ["wheel", "touchstart", "keydown", "pointerdown"];
  const cancel = () => {
    cancelAnimationFrame(raf);
    for (const ev of INPUT) window.removeEventListener(ev, userInput, true);
  };
  const userInput = () => { cancel(); done(); };
  const tick = () => {
    if (reachable(y) || frames++ >= REACH_WAIT_FRAMES) {
      cancel();
      if (Math.abs(window.scrollY - y) > RESTORE_TOLERANCE_PX) restoreScrollTo(key, y);
      done();
      return;
    }
    raf = requestAnimationFrame(tick);
  };
  for (const ev of INPUT) window.addEventListener(ev, userInput, { capture: true, passive: true });
  raf = requestAnimationFrame(tick);
  return cancel;
}
