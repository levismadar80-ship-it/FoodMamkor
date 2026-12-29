// @ts-check
"use client";

import { acquireScrollLock } from "@/lib/scroll-lock";
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import useDialogFocus, { useDialogEscape } from "@/hooks/useDialogFocus";
import useBackCloses from "@/lib/use-back-closes";
import useDragToClose from "@/lib/use-drag-to-close";
import Heading from "./Heading";

/**
 * Dialog — the one centred modal of the site (MEH-3096).
 *
 * Module:   Dialog
 * Purpose:  Overlay + panel + the modal contract in one place, so every
 *           confirm / form dialog looks and behaves the same: black/40 overlay,
 *           rounded-xl panel with shadow-xl, focus moves in and stays in
 *           (useDialogFocus), focus returns to the opener, Escape and a click
 *           on the overlay close it unless `dismissible` is false.
 * Does NOT: render buttons or a close X — the caller owns them and its copy.
 *           Bottom sheets, the lightbox, the filter sheet and popovers keep
 *           their own shells (different anatomy), and still meet the contract
 *           (DialogContractGuard).
 * Related:  hooks/useDialogFocus.js, __tests__/DialogContractGuard.test.js.
 * History:  MEH-3093 (the contract, per dialog); MEH-3096 (this shell —
 *           13/11/2026, 28 hand-built overlays before it); MEH-4467 (the
 *           title is drawn here, so every window has one heading and one gap).
 *
 * `title` draws the window's heading and names the dialog by it: one size, and
 * 12px to whatever comes next, whatever margin or `space-y-*` that carries.
 * The heading's id is `labelledBy` when the caller needs a known one, else a
 * generated one. `titleTestId` lands on the heading. `titleEnd` stands beside
 * it (a close ×) without making the title row taller. A window with no
 * heading of this kind passes `label`, or `labelledBy` for its own.
 *
 * `fallbackFocus` returns the element to focus on close when the opener is
 * gone (e.g. its row was removed). The page behind does not scroll while open.
 *
 * `interrupt`: a question that must sit above an ordinary dialog and above
 * whatever box opened it (the sign-in prompt, opened from a heart inside the
 * photo gallery). Drawn on <body>: inside a box with its own stacking order a
 * higher z number still loses to the page's header (MEH-2215).
 *
 * Mark the safe button `data-autofocus` («ביטול»), so Enter never confirms a
 * destructive action by accident.
 *
 * @param {{
 *   open?: boolean,
 *   onClose: () => void,
 *   dismissible?: boolean,
 *   title?: any,
 *   titleTestId?: string,
 *   titleEnd?: any,
 *   labelledBy?: string,
 *   label?: string,
 *   size?: "sm" | "md" | "lg",
 *   as?: "div" | "form",
 *   onSubmit?: (e: any) => void,
 *   noValidate?: boolean,
 *   className?: string,
 *   testId?: string,
 *   id?: string,
 *   mobileSheet?: boolean,
 *   interrupt?: boolean,
 *   fallbackFocus?: () => HTMLElement | null | undefined,
 *   closeOnBackdrop?: boolean,
 *   children?: any,
 * }} props
 */
export default function Dialog({
  open = true,
  onClose,
  dismissible = true,
  title,
  titleTestId,
  titleEnd,
  labelledBy,
  label,
  size = "md",
  as = "div",
  onSubmit,
  noValidate,
  className = "",
  testId,
  id,
  mobileSheet = false,
  interrupt = false,
  fallbackFocus,
  closeOnBackdrop = true,
  children,
}) {
  const ref = useRef(null);
  const ownTitleId = useId();
  const titleId = title ? (labelledBy ?? ownTitleId) : labelledBy;
  useDialogFocus(ref, open, fallbackFocus);
  const dragHandle = useDragToClose({ panelRef: ref, onClose });
  useDialogEscape(open && dismissible, onClose);
  // Sapir 22/12: the phone's own Back closes the dialog, not the page.
  useBackCloses(open && dismissible, onClose);
  // The page behind a modal does not scroll (same as Radix / Headless UI).
  useEffect(() => {
    if (!open) return undefined;
    return acquireScrollLock(document.body);
  }, [open]);
  if (!open) return null;

  const dismiss = () => {
    if (dismissible) onClose();
  };
  const Panel = as;
  // !m-0: drawn in place, a parent that spaces its children (`[&>*]:mb-4`,
  // `space-y-*`) gives the overlay a margin, and it stops short of the edge.
  const overlay = (
    <div
      role="presentation"
      className={[
        mobileSheet
          ? "fixed inset-0 !m-0 flex items-end md:items-center justify-center bg-black/40 enter-scrim md:p-4"
          : "fixed inset-0 !m-0 flex items-center justify-center bg-black/40 enter-scrim p-[min(1rem,5vw)]",
        interrupt ? "z-modal-interrupt" : "z-modal",
      ].join(" ")}
      onClick={(e) => {
        // A dialog holding typed text passes closeOnBackdrop={false}: a stray
        // click (or a text-selection drag ending on the scrim) must not discard it.
        if (closeOnBackdrop && e.target === e.currentTarget) dismiss();
      }}
    >
      <Panel
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-label={titleId ? undefined : label}
        id={id}
        data-testid={testId}
        data-clarity-mask="true" // a form or an order; see PrivateScreen.jsx
        onSubmit={onSubmit}
        noValidate={noValidate}
        className={`w-full ${mobileSheet && size === "sm" ? SMALL_SHEET : (SIZES[size] ?? SIZES.md)} max-h-[90dvh] overflow-y-auto ${mobileSheet ? "vv-pin enter-sheet md:enter-dialog rounded-t-xl md:rounded-xl [--dialog-end:max(1.5rem,env(safe-area-inset-bottom))] pb-[var(--dialog-end)]" : "enter-dialog rounded-xl"} bg-surface py-6 px-[min(1.5rem,7.5vw)] text-start shadow-xl ${className}`.trim()}
      >
        {(title || (mobileSheet && dismissible)) && (
          // One box for the handle and the title: a `space-y-*` on the panel
          // then has nothing to push between them, and `[&+*]` takes its margin
          // off what follows, so the heading's 12px is the only gap.
          <div className={title ? "[&+*]:!mt-0" : undefined}>
            {mobileSheet && dismissible && (
              // MEH-4467: the phone sheet follows the finger, as FilterSheet does.
              // The negative margin with the same padding gives the finger the top
              // strip; touch-none keeps the browser from scrolling instead.
              <div
                className="flex justify-center -mx-[min(1.5rem,7.5vw)] -mt-6 pt-3 pb-4 cursor-grab touch-none md:hidden"
                data-testid="dialog-sheet-handle"
                {...dragHandle}
                aria-hidden="true"
              >
                <div className="w-11 h-[5px] rounded-full bg-border" />
              </div>
            )}
            {title && (
              <div className={titleEnd ? "flex items-start justify-between gap-3" : undefined}>
                <Heading level={2} size={3} id={titleId} data-testid={titleTestId} className="mb-3 min-w-0 [overflow-wrap:anywhere]">
                  {title}
                </Heading>
                {/* -my-2: a 44px × beside a 28px line must not add to the gap. */}
                {titleEnd && <div className="-my-2 -me-2 shrink-0">{titleEnd}</div>}
              </div>
            )}
          </div>
        )}
        {children}
        {/* A phone sheet covers the toasts whole; Toaster writes the error here too (MEH-4467). */}
        {/* Wide is not enough to do without it: a phone held sideways is 844×390, and the toast is under the dialog there. */}
        {mobileSheet && <div data-sheet-error="" data-testid="sheet-error-place" className="[@media(min-width:768px)_and_(min-height:500px)]:hidden" />}
      </Panel>
    </div>
  );
  // `open` starts in the browser; a server render with it open stays in place.
  return interrupt && typeof document !== "undefined" ? createPortal(overlay, document.body) : overlay;
}

const SIZES = { sm: "max-w-sm", md: "max-w-md", lg: "max-w-lg" };
// A small sheet (384px) would leave thin strips beside it on a 390px phone.
const SMALL_SHEET = "max-w-md md:max-w-sm";
