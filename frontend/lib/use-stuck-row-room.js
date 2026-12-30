// @ts-check
"use client";

/**
 * Module:   use-stuck-row-room
 * Purpose:  Keeps a control that takes focus above a row stuck to the bottom of
 *           a window's scroll, and says when that row is too tall to stick.
 * Does NOT: place the window above the phone's keyboard; useKeyboardRoom does
 *           (lib/use-visual-viewport-box.js).
 * Related:  components/ui/DialogFooter.jsx, components/public/DishChoiceBlock.jsx,
 *           e2e/flows/103-window-above-keyboard.spec.ts
 */

import { useEffect, useState } from "react";

const MAX_STUCK_SHARE = 0.5;

/**
 * Room for a row that sticks to the bottom of a window's scroll (MEH-4467).
 * The browser's own scroll to a control that takes focus («Next» on the phone's
 * keyboard, Tab, a refused send) stopped with the control under the row (WCAG
 * 2.4.11), so while the row sticks the scroller gets a scroll padding of its
 * height. A page that scrolls as a whole has its own padding (globals.css).
 *
 * @param {import("react").RefObject<HTMLElement | null>} ref the row
 * @returns {boolean} true when the row is over half the scroller, and should not stick
 */
export function useStuckRowRoom(ref) {
  const [tall, setTall] = useState(false);
  useEffect(() => {
    const row = ref.current;
    const scroller = scrollerOf(row);
    if (!row || !scroller || typeof ResizeObserver === "undefined") return undefined;
    // Sticking or not changes neither height, so this cannot loop.
    const seen = new ResizeObserver(() => {
      const inFlow = row.offsetHeight > scroller.clientHeight * MAX_STUCK_SHARE;
      setTall(inFlow);
      // Asked of the row itself: a caller may un-stick it on a low screen.
      const stuck = !inFlow && getComputedStyle(row).position !== "static";
      scroller.style.scrollPaddingBottom = stuck ? `${row.offsetHeight}px` : "";
    });
    seen.observe(row);
    seen.observe(scroller);
    return () => { seen.disconnect(); scroller.style.scrollPaddingBottom = ""; };
  }, [ref, tall]); // `tall` changes how the row stands: measured again after it
  return tall;
}

/** The nearest window part that scrolls; null when the page itself does. @param {HTMLElement | null} el */
function scrollerOf(el) {
  let box = el?.parentElement ?? null;
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
  return box === document.body || box === document.documentElement ? null : box;
}
