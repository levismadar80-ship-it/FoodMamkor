// @ts-check
/**
 * Module:   phone-sheet
 * Purpose:  The frame of every window that opens from the bottom of a phone:
 *           one ground, one corner, one shadow, one handle to pull it down by.
 *           ui/Dialog `mobileSheet` draws it; a window whose inside is its own
 *           (the filters' fixed buttons, the product's photo, an assistant that
 *           leaves the page lit) takes the frame from here and nothing else.
 * Does NOT: open, trap focus or close. A new window is ui/Dialog.
 * Related:  lib/use-drag-to-close.js (the handle's touch handlers),
 *           __tests__/DialogContractGuard.test.js (who may use it, and why).
 * History:  MEH-4821 (creation: nine sheets, three grounds, two corners).
 */

/** From which width the window stops being a sheet, and its handle goes. */
const UNTIL = { md: "md:hidden", lg: "lg:hidden", always: "" };

/** The same top corners for a sheet that is part of the page and never floats over it (the map's list). */
export const PHONE_SHEET_STILL = "rounded-t-xl border-t border-border bg-background";

/** A sheet that comes down from the top of a phone (search). */
export const PHONE_SHEET_TOP = "rounded-b-xl shadow-xl";

/** The veil behind a window, on the whole screen. */
export const SCRIM = "fixed inset-0 bg-black/40 enter-scrim";

export const PHONE_SHEET = "vv-pin enter-sheet rounded-t-xl bg-surface shadow-xl";

/**
 * The line at the top. Give it the panel's own padding as negative margins, so
 * the finger has the whole strip; touch-none keeps the browser from scrolling.
 * @param {{ drag: Record<string, any>, until?: keyof typeof UNTIL, over?: "sheet" | "picture", className?: string, testId?: string }} props
 */
export function SheetHandle({ drag, until = "md", over = "sheet", className = "", testId }) {
  return (
    <span className={`flex shrink-0 justify-center cursor-grab touch-none ${UNTIL[until]} ${className}`.trim()} data-testid={testId} data-sheet-handle="" {...drag} aria-hidden="true">
      <span className={`block w-11 h-[5px] rounded-full ${over === "picture" ? "bg-surface shadow-sm" : "bg-border"}`} />
    </span>
  );
}
