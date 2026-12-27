// @ts-check
"use client";

/**
 * Module:   use-dismiss
 * Purpose:  Closes a small open thing (a menu, a suggestions list, a tooltip)
 *           on a press outside it and on Escape. Listens only while it is open.
 * Does NOT: move focus: `onDismiss` hears why it closed, because focus returns
 *           to the opener on Escape and stays put on a press elsewhere. Not for
 *           a window that covers the page (hooks/useDialogFocus.js), and it
 *           does not answer the phone's Back (lib/use-back-closes.js).
 * Related:  components/ui/Popover.jsx (the first copy of this contract).
 * History:  MEH-4467 (creation: eleven screens had their own copy).
 */

import { useEffect, useEffectEvent } from "react";

/**
 * @param {boolean} active  open now
 * @param {{ current: any }[]} insides  refs of the parts that are not «outside»:
 *   the panel, and its button when the button has its own toggle. A ref may
 *   hold a Set of elements.
 * @param {(why: "outside" | "escape") => void} onDismiss
 * @param {{ press?: "mousedown" | "pointerdown", focusLeaves?: boolean, escape?: boolean }} [options]
 *   focusLeaves: keyboard focus that lands outside closes it too.
 *   escape: false when the field inside already handles Escape itself.
 */
export function useDismiss(active, insides, onDismiss, { press = "mousedown", focusLeaves = false, escape = true } = {}) {
  const pressed = useEffectEvent((/** @type {Event} */ e) => {
    const parts = insides.flatMap(({ current }) => (current instanceof Set ? [...current] : [current]));
    if (!parts.some((part) => part?.contains(e.target))) onDismiss("outside");
  });
  const keyed = useEffectEvent((/** @type {KeyboardEvent} */ e) => {
    if (e.key === "Escape") onDismiss("escape");
  });

  useEffect(() => {
    if (!active) return undefined;
    const onPress = (/** @type {Event} */ e) => pressed(e);
    const onKey = (/** @type {KeyboardEvent} */ e) => keyed(e);
    document.addEventListener(press, onPress);
    if (focusLeaves) document.addEventListener("focusin", onPress);
    if (escape) window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener(press, onPress);
      document.removeEventListener("focusin", onPress);
      window.removeEventListener("keydown", onKey);
    };
  }, [active, press, focusLeaves, escape]);
}
