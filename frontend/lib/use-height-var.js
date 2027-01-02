// @ts-check
"use client";

/**
 * Module:   use-height-var
 * Purpose:  Publish a sticky bar's live height as a CSS variable on the page,
 *           so a second bar can stick right under it. Cleared when the bar
 *           leaves, and then the variable's fallback (0) holds.
 * Related:  components/Header.jsx (--chrome-top, the site header) ·
 *           components/SectionAnchorNav.jsx (--section-nav-h) ·
 *           app/[locale]/producer/dashboard/DashboardLayoutClient.jsx
 *           (--dash-nav-h) · components/dashboard/orders/OrdersBoard.jsx (reads it)
 * History:  MEH-4821 (creation)
 */
import { useCallback } from "react";

/** @param {string} name e.g. "--dash-nav-h" @returns a ref for the bar */
export default function useHeightVar(name) {
  return useCallback((/** @type {HTMLElement | null} */ bar) => {
    if (!bar || typeof ResizeObserver === "undefined") return undefined;
    const root = document.documentElement;
    const publish = () => root.style.setProperty(name, `${bar.offsetHeight}px`);
    publish();
    const watch = new ResizeObserver(publish);
    watch.observe(bar);
    return () => {
      watch.disconnect();
      root.style.removeProperty(name);
    };
  }, [name]);
}
