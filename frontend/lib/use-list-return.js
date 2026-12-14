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
import { useEffect, useRef } from "react";
import { consumeHistoryReturn } from "@/lib/route-memory";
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
  const pending = useRef(/** @type {ReturnType<typeof readSaved>} */ (null));

  useEffect(() => {
    if (consumeHistoryReturn()) {
      pending.current = readSaved(key);
      if (pending.current) latest.current.restore(pending.current.pages);
    }
    // An Activity re-show re-runs this effect without a new mount. A StrictMode
    // replay cancels the old animation frame but may continue the same restore.
    if (!pending.current) return;
    const destination = pending.current;
    return scrollWhenReachable(key, destination.y, () => {
      if (pending.current === destination) pending.current = null;
    });
  }, [key]);

  useEffect(() => {
    const stash = () => writeSaved(key, latest.current);
    // A client-side navigation never fires pagehide: stash on the link click
    // itself, capture phase, before the router moves anything (use-home-page.js).
    const onClick = (/** @type {MouseEvent} */ e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (a && /** @type {HTMLAnchorElement} */ (a).target !== "_blank") stash();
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
    return null;
  }
}

/** Scroll to `y` once the restored rows make it reachable; leave a correct
 *  native restore alone (overriding it moved the card, MEH-2714). Gives up
 *  when the reader scrolls or taps herself, or the list unmounts.
 *  @returns {() => void} cancel */
function scrollWhenReachable(/** @type {string} */ key, /** @type {number} */ y, /** @type {() => void} */ done) {
  let frames = 0;
  let raf = 0;
  const INPUT = ["wheel", "touchstart", "keydown", "pointerdown"];
  const cancel = () => {
    cancelAnimationFrame(raf);
    for (const ev of INPUT) window.removeEventListener(ev, userInput, true);
  };
  const userInput = () => { cancel(); done(); };
  const tick = () => {
    const reachable = document.documentElement.scrollHeight - window.innerHeight >= y;
    if (reachable || frames++ >= REACH_WAIT_FRAMES) {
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
