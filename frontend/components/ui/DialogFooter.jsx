// @ts-check
"use client";

/**
 * Module:   DialogFooter
 * Purpose:  The send row at the bottom of a form Dialog: it sticks to the
 *           bottom of the sheet's scroll, so the main button shows without
 *           scrolling past the form (MEH-4002) — except on a short screen.
 *           Below 500px of height (a phone turned sideways, ~320–430px) a
 *           stuck row covered about half the sheet and hid the name and
 *           phone fields, so there it is an ordinary last row of the form
 *           (W3C WCAG technique C34, «un-fix sticky headers / footers» with a
 *           height media query; Ahmad Shadeed, «vertical media queries»).
 * Does NOT: hold the buttons or copy — the caller passes them as children.
 * Related:  components/ui/Dialog.jsx (the p-6 panel the negative margins
 *           reach), components/public/OrderSheet.jsx,
 *           components/public/CustomRequestSheet.jsx,
 *           e2e/flows/57-order-journey.spec.ts (the landscape check).
 * History:  09/12/2026 (creation, from the two copies of MEH-4002's row).
 */

// Enlarged text is a short screen too: at 200% the stuck row covered most of
// the sheet. 500px of height is 31.25rem at the usual text size; below that
// many rem the row sinks out of the way, which makes it an ordinary last row.
const STICKS = { bottom: "min(-1.5rem, (100dvh - 31.25rem) * 10)" };

/**
 * The negative margins reach the panel's p-6 edges, and bottom -1.5rem pins the
 * row to the panel's edge, not 24px above it (sticky measures from the
 * padding edge, so at bottom-0 the form showed through underneath).
 *
 * @param {{ children: import("react").ReactNode, testId?: string }} props
 */
export default function DialogFooter({ children, testId }) {
  return (
    <div
      style={STICKS}
      className="sticky [@media(max-height:500px)]:static -mx-6 -mb-6 mt-5 px-6 pt-3 pb-6 bg-surface border-t border-border-subtle"
      data-testid={testId}
    >
      {children}
    </div>
  );
}
