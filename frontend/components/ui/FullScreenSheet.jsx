// @ts-check
/**
 * Module:   FullScreenSheet
 * Purpose:  The shell of a sheet that fills a phone screen and is a panel
 *           under the top edge from md (Airbnb's search and «Where»): portal
 *           to <body>, scrim that closes on a tap outside the panel from md,
 *           focus trap, Esc and a locked page behind it. A modal opened from
 *           inside it (the location window from the search) takes Esc
 *           and Tab; the page unlocks when the last one closes.
 * Does NOT: draw a heading or a close button (each sheet places its own), or
 *           decide the panel's width and padding from md (`className`).
 * Related:  components/HeaderSearchSheet.jsx, components/LocationModal.jsx (opens over it),
 *           hooks/useDialogFocus.js (the modal contract), ui/Dialog.jsx (the
 *           centred dialog).
 * History:  Sapir 14/12 (shared when the home location screen took the
 *           search sheet's shell).
 */
"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import useDialogFocus from "@/hooks/useDialogFocus";

/** Open sheets, oldest first. The location screen opens from inside the
 *  search sheet, so two can be open: only the newest handles Esc, and the
 *  page stays locked until the last one closes. */
const openSheets = [];
/** The page's own overflow before the first sheet locked it. */
let overflowBefore = "";

const PANEL =
  "h-dvh overflow-y-auto overscroll-contain w-full bg-background px-4 pt-[max(1rem,env(safe-area-inset-top))] " +
  "md:h-auto md:mx-auto md:mt-20 md:rounded-xl md:bg-surface md:shadow-xl";

/**
 * @param {{
 *   open: boolean,
 *   onClose: () => void,
 *   className?: string,
 *   label?: string,
 *   labelledBy?: string,
 *   testId?: string,
 *   children: import("react").ReactNode,
 * }} props
 */
export default function FullScreenSheet({ open, onClose, className = "", label, labelledBy, testId, children }) {
  const ref = useRef(null);
  useDialogFocus(ref, open);
  // Esc closes the newest sheet only, and the page behind stays locked until
  // the last sheet closes (same lock as ui/Dialog.jsx).
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!open) return undefined;
    const me = {};
    openSheets.push(me);
    if (openSheets.length === 1) {
      overflowBefore = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    const onKey = (e) => {
      if (e.key !== "Escape" || openSheets.at(-1) !== me) return;
      // A modal opened on top of this sheet (the location window from the
      // search, later in <body>) takes Esc itself.
      const panel = ref.current;
      const onTop = Array.from(document.querySelectorAll('[aria-modal="true"]')).some(
        (el) => panel && el !== panel && panel.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      if (!onTop) closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      openSheets.splice(openSheets.indexOf(me), 1);
      if (openSheets.length === 0) document.body.style.overflow = overflowBefore;
    };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div
      role="presentation"
      className="fixed inset-0 z-modal md:bg-black/40"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-labelledby={labelledBy}
        data-testid={testId}
        className={`${PANEL} ${className}`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
