// @ts-check
/**
 * Module:   use-inside-screen
 * Purpose:  Moves an explanation bubble sideways by as much as it takes to stay
 *           on the screen. The bubble is placed by CSS, centred on its button;
 *           near the edge of a phone, or with enlarged text, its words ran off
 *           (MEH-4467, /admin/settings at 390).
 * Does NOT: place it up or down, or handle a panel with measured coordinates
 *           (lib/panel-position.js).
 * Used by:  components/InfoTooltip.jsx · components/ui/Tooltip.jsx (anchored)
 * Tests:    __tests__/InfoTooltip.test.jsx · e2e/flows/96 (text at 200%)
 */
import { useLayoutEffect } from "react";
import { clamp, MENU_PAD_PX } from "@/lib/panel-position";

/**
 * @param {import("react").RefObject<HTMLElement | null>} ref the bubble, a child of the box it is
 *   placed in, mounted while `open`
 * @param {boolean} open
 * @param {unknown} content what the bubble says: a new text is placed again
 * @param {"center" | "start"} [align] how CSS places it: centred on its box, or from the box's start edge
 */
export function useInsideScreen(ref, open, content, align = "center") {
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement;
    if (!open || !el || !box) return undefined;
    const place = () => {
      // Never laid out past the edge, not even to be measured: that widens the
      // page, and a phone then zooms out and stays so.
      el.style.position = "fixed";
      el.style.translate = "";
      const width = el.offsetWidth;
      const from = box.getBoundingClientRect();
      const rtl = getComputedStyle(el).direction === "rtl";
      const start = rtl ? from.right - width : from.left;
      const left = align === "center" ? from.left + (from.width - width) / 2 : start;
      // From the page's own edge, which moves when the page is scrolled sideways.
      const root = document.documentElement;
      const edge = root.getBoundingClientRect().left;
      const fits = clamp(edge + MENU_PAD_PX, left, edge + root.clientWidth - width - MENU_PAD_PX);
      if (fits !== left) el.style.translate = `${fits - left}px`;
      el.style.position = "";
    };
    place();
    // A phone turned sideways, or the text size changed, with the bubble open.
    if (typeof ResizeObserver === "undefined") return undefined;
    const sized = new ResizeObserver(place);
    sized.observe(el);
    sized.observe(document.documentElement);
    return () => sized.disconnect();
  }, [ref, open, content, align]);
}
