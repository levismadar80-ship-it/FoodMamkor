// @ts-check
/**
 * Module:   FullScreenSheet
 * Purpose:  The shell of a sheet that fills a phone screen and is a panel
 *           under the top edge from md (Airbnb's search and «Where»): portal
 *           to <body>, scrim that closes on a tap outside the panel from md,
 *           focus trap, Esc and a locked page behind it.
 * Does NOT: draw a heading or a close button (each sheet places its own), or
 *           decide the panel's width and padding from md (`className`).
 * Related:  components/HeaderSearchSheet.jsx, app/[locale]/home/HomeLocationSheet.jsx,
 *           hooks/useDialogFocus.js (the modal contract), ui/Dialog.jsx (the
 *           centred dialog).
 * History:  Sapir 14/12 (shared when the home location screen took the
 *           search sheet's shell).
 */
"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import useDialogFocus, { useDialogEscape } from "@/hooks/useDialogFocus";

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
  useDialogEscape(open, onClose);
  // The page behind a modal does not scroll (same as ui/Dialog.jsx).
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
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
