// @ts-check
/**
 * Module:   use-drag-to-close
 * Purpose:  A phone sheet follows the finger on its handle, and closes on a
 *           long drag or a short quick flick down; otherwise it settles back.
 * Does NOT: replace the visible close button (a drag always needs a non-drag
 *           way out, WCAG 2.2 2.5.7), nor decide what a release means
 *           (lib/drag-release.js).
 * Related:  components/FilterSheet.jsx, components/LocationModal.jsx,
 *           components/ui/Dialog.jsx, components/public/ProductSheet.jsx.
 * History:  MEH-4467.
 */
import { useEffect, useRef } from "react";

import { addDragSample, releaseVelocity, shouldCloseSheet } from "@/lib/drag-release";

const SETTLE = "transform 200ms cubic-bezier(0.32, 0.72, 0, 1)";
const LEAVE_MS = 160;

const prefersStill = () =>
  Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/**
 * Spread the result on the sheet's handle. The panel is moved through its own
 * style, not React state, so a drag renders nothing.
 * @param {{ panelRef: { current: HTMLElement | null }, onClose: () => void }} options
 */
export default function useDragToClose({ panelRef, onClose }) {
  const startY = useRef(/** @type {number | null} */ (null));
  const samples = useRef(/** @type {import("@/lib/drag-release").DragSample[]} */ ([]));
  const leaving = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));

  useEffect(() => () => {
    if (leaving.current) clearTimeout(leaving.current);
    leaving.current = null;
  }, []);

  /** @param {string} transform @param {string} transition */
  const move = (transform, transition) => {
    const panel = panelRef.current;
    if (!panel) return;
    panel.style.transition = transition;
    panel.style.transform = transform;
  };

  // Back to rest leaves no transform behind: it would trap a `fixed` child.
  const settle = () => {
    startY.current = null;
    move("", SETTLE);
  };

  /** @param {import("react").TouchEvent} e */
  const onTouchStart = (e) => {
    if (leaving.current) return;
    if (e.touches.length > 1) {
      // A second finger: whose release is it? Let go and settle.
      if (startY.current != null) settle();
      return;
    }
    startY.current = e.touches[0].clientY;
    samples.current = [{ y: startY.current, t: e.timeStamp }];
  };

  /** @param {import("react").TouchEvent} e */
  const onTouchMove = (e) => {
    if (startY.current == null) return;
    const y = e.touches[0].clientY;
    samples.current = addDragSample(samples.current, { y, t: e.timeStamp });
    // Down only: the sheet has no taller state to go to.
    move(`translateY(${Math.max(0, y - startY.current)}px)`, "none");
  };

  /** @param {import("react").TouchEvent} e */
  const onTouchEnd = (e) => {
    if (startY.current == null) return;
    const dy = e.changedTouches[0].clientY - startY.current;
    const velocity = releaseVelocity(samples.current, e.timeStamp);
    if (!shouldCloseSheet(dy, velocity)) {
      settle();
      return;
    }
    startY.current = null;
    if (prefersStill()) {
      onClose();
      return;
    }
    const panel = panelRef.current;
    move("translateY(100%)", `transform ${LEAVE_MS}ms ease-out`);
    leaving.current = setTimeout(() => {
      leaving.current = null;
      // Closed another way meanwhile (Escape, Back): nothing left to close.
      if (!panelRef.current || panelRef.current !== panel) return;
      onClose();
      // MEH-4467: a close that only steps back (the admin's confirm step) keeps
      // the panel: bring it back, or it stays below the screen's edge.
      requestAnimationFrame(() => {
        if (panel.isConnected) move("", SETTLE);
      });
    }, LEAVE_MS);
  };

  return { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: settle };
}
