// @ts-check
"use client";

/**
 * Module:   use-bubble-open
 * Purpose:  When an explanation bubble is open: a mouse over its trigger, focus,
 *           a tap or a click that toggles, and every way out (the mouse leaves,
 *           focus leaves, Escape, a press elsewhere).
 * Does NOT: draw or place the bubble, or own a window (ui/Dialog).
 * Used by:  components/ui/Tooltip.jsx · components/InfoTooltip.jsx
 * History:  MEH-4821 (creation: the two had the same handlers, and a fix made in
 *           one on MEH-2178 reached the other only months later).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useDismiss } from "@/lib/use-dismiss";

// Touch devices synthesize the hover events just before the click.
const isMouse = (/** @type {import("react").PointerEvent} */ e) => e.pointerType === "mouse";

/** @param {import("react").RefObject<HTMLElement | null>} triggerRef */
export function useBubbleOpen(triggerRef) {
  const [open, setOpen] = useState(false);
  // MEH-2178: a tap or click fires hover and focus before it, so it toggles what
  // was open BEFORE them; reading the current value shut what they had opened.
  const openBeforeRef = useRef(false);
  const close = useCallback(() => {
    openBeforeRef.current = false;
    setOpen(false);
  }, []);
  const toggle = () => {
    openBeforeRef.current = !openBeforeRef.current;
    setOpen(openBeforeRef.current);
  };

  useDismiss(open, [triggerRef], close, { press: "pointerdown", escape: false });

  // MEH-3271 (WCAG 1.4.13): capture and stop, so inside a window the first
  // Escape closes only the bubble and not the window.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, close]);

  return {
    open,
    close,
    toggle,
    triggerProps: {
      onPointerEnter: (/** @type {import("react").PointerEvent} */ e) => {
        if (!isMouse(e)) return;
        openBeforeRef.current = open;
        setOpen(true);
      },
      onPointerLeave: (/** @type {import("react").PointerEvent} */ e) => {
        if (isMouse(e)) close();
      },
      onFocus: () => setOpen(true),
      onBlur: close,
      onClick: toggle,
    },
  };
}
