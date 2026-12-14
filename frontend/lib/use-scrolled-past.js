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
import { useEffect, useState } from "react";

/**
 * @returns {[(el: Element | null) => void, boolean]} a callback ref for the
 *   element, and true once its bottom is above the header's bottom.
 */
export function useScrolledPast(extraTop = 0) {
  const [el, setEl] = useState(/** @type {Element | null} */ (null));
  const [past, setPast] = useState(false);
  useEffect(() => {
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    const chromeTop =
      (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--chrome-top")) || 0) + extraTop;
    const io = new IntersectionObserver(
      ([entry]) => {
        const top = entry.rootBounds ? entry.rootBounds.top : chromeTop;
        setPast(!entry.isIntersecting && entry.boundingClientRect.bottom <= top);
      },
      { rootMargin: `-${chromeTop}px 0px 0px 0px` },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [el, extraTop]);
  return [setEl, past];
}
