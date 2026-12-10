// @ts-check
"use client";

/**
 * Module:   restore-scroll
 * Purpose:  The one place a list moves the page itself on a history return,
 *           and counts it.
 * Why:      MEH-4167. On iOS, a scroll offset set from code can flash the
 *           whole screen white for one frame (WebKit bug 253171, open since
 *           2023). The common Back never comes here: the list stays alive
 *           (next.config.js `cacheComponents`, e2e spec 58) and the browser
 *           keeps its place. This runs only when the list was built again
 *           (after a reload, or a return from another app) and the browser's
 *           own restore fell short. `list_restore_scroll` in PostHog says how
 *           often that is on real phones, before anything else changes.
 * Related:  lib/use-list-return.js (/producers), lib/use-home-page.js (home),
 *           docs/analytics-events.tsv.
 */
import { trackEvent } from "@/lib/analytics";

/**
 * @param {string} list "producers", "home", or another list's key
 * @param {number} y the saved offset
 */
export function restoreScrollTo(list, y) {
  trackEvent("list_restore_scroll", { list, delta_px: Math.round(Math.abs(y - window.scrollY)) });
  window.scrollTo(0, y);
}
