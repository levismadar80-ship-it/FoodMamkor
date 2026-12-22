// @ts-check
"use client";
/**
 * Module:   use-scrolled-past
 * Purpose:  Says whether an element has scrolled up out of view, past the
 *           sticky header (`--chrome-top`), so a sticky bar can take over
 *           what the element showed (the home category row, Wolt-style).
 * Does NOT: say anything about an element below the viewport (false there),
 *           or scroll. First render (server and client) is false.
 *           A callback ref, not a RefObject: the element can mount after the
 *           first render (the category row renders null until its tiles
 *           arrive), and a `[ref]` effect would never see it.
 * History:  MEH-3080 follow-up (Sapir 11/12): one category row on home.
 */
import { useLayoutEffect, useState } from "react";

/**
 * @returns {[(el: Element | null) => void, boolean]} a callback ref for the
 *   element, and true once its bottom is above the header's bottom.
 */
export function useScrolledPast(extraTop = 0, { mobileToolbar = false, clearance = 0 } = {}) {
  const [el, setEl] = useState(/** @type {Element | null} */ (null));
  const [past, setPast] = useState(false);
  useLayoutEffect(() => {
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    const header = document.querySelector("[data-chrome-track]");
    const mobile = window.matchMedia?.("(max-width: 767px)");
    let watcher;
    let topInset = 0;
    let frame = 0;
    const check = () => setPast(el.getBoundingClientRect().bottom <= topInset);
    // A history restore or jump can carry a marker from below to above the
    // viewport in one frame. It never intersects, so IO alone can miss it.
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        check();
      });
    };
    const watch = () => {
      watcher?.disconnect();
      const headerHeight = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--chrome-top")) || 0;
      topInset = headerHeight + (mobileToolbar && mobile?.matches ? 0 : extraTop) + clearance;
      watcher = new IntersectionObserver(
        // The LAST entry is the current state; a fast scroll can queue several.
        (entries) => {
          const entry = entries.at(-1);
          const top = entry.rootBounds ? entry.rootBounds.top : topInset;
          setPast(!entry.isIntersecting && entry.boundingClientRect.bottom <= top);
        },
        { rootMargin: `-${topInset}px 0px 0px 0px` },
      );
      watcher.observe(el);
      if (el.getClientRects().length) check();
    };
    const resize = header && typeof ResizeObserver !== "undefined" ? new ResizeObserver(watch) : null;
    if (resize && header) resize.observe(header);
    mobile?.addEventListener?.("change", watch);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("popstate", onScroll);
    window.addEventListener("pageshow", onScroll);
    watch();
    return () => {
      watcher?.disconnect();
      resize?.disconnect();
      mobile?.removeEventListener?.("change", watch);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("popstate", onScroll);
      window.removeEventListener("pageshow", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [el, extraTop, mobileToolbar, clearance]);
  return [setEl, past];
}
