// @ts-check
/** Purpose: Whether a phone rail hides: on a scroll down yes, on a scroll up it is back. */
"use client";

import { useState } from "react";
import { useScroll, useMotionValueEvent } from "framer-motion";

/**
 * Module:   useHideOnScrollDown
 * Status:   Nothing uses it since 31/12/2026, when Sapir asked for the rail to stay pinned.
 * Purpose:  The phone category rail of /producers left on a scroll down and
 *           came back on a scroll up (Sapir 15/12, «נעלמת למטה, חוזרת
 *           למעלה»; Smashing Magazine «Designing Sticky Menus», 2023: reveal on
 *           scroll-up). Returns `hidden`; the caller moves the rail with a
 *           transform only, so nothing below it shifts (rule: layout chrome
 *           animates with transform, spec 74).
 * Does NOT: hide anything near the top of the page (`topZone`), or while focus
 *           is inside the rail (`containerRef`), so a keyboard user never tabs
 *           into a rail that is off screen.
 * Existing solution: framer-motion's documented `useScroll` +
 *           `useMotionValueEvent` (already in every page bundle, layout.js
 *           MotionConfig); headroom.js does the same and was not added.
 */
const TOP_ZONE_PX = 120; // near the top the rail always shows
const JITTER_PX = 8; // smaller moves (momentum, rubber band) change nothing

/** @param {{ topZone?: number, threshold?: number, containerRef?: import("react").RefObject<HTMLElement | null> }} [options] */
export function useHideOnScrollDown({ topZone = TOP_ZONE_PX, threshold = JITTER_PX, containerRef } = {}) {
  const { scrollY } = useScroll();
  const [hidden, setHidden] = useState(false);

  useMotionValueEvent(scrollY, "change", (y) => {
    const prev = scrollY.getPrevious() ?? 0;
    const delta = y - prev;
    if (y <= topZone) return setHidden(false);
    if (Math.abs(delta) < threshold) return;
    if (delta > 0 && containerRef?.current?.contains(document.activeElement)) return;
    setHidden(delta > 0);
  });

  return hidden;
}
