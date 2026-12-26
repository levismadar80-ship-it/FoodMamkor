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
 *           The same when the row itself is tall: with enlarged text a stuck
 *           row covered most of the sheet and cut the heading (MEH-4467), so
 *           a row over half the panel is an ordinary last row too.
 * Does NOT: hold the buttons or copy — the caller passes them as children.
 * Related:  components/ui/Dialog.jsx (the p-6 panel the negative margins
 *           reach), components/public/OrderSheet.jsx,
 *           components/public/CustomRequestSheet.jsx,
 *           e2e/flows/57-order-journey.spec.ts (the landscape check).
 * History:  09/12/2026 (creation, from the two copies of MEH-4002's row).
 */

import { useEffect, useRef, useState } from "react";

const MAX_STUCK_SHARE = 0.5;

/**
 * The negative margins reach the panel's p-6 edges, and the negative bottom pins
 * the row to the panel's edge, not 24px above it (sticky measures from the
 * padding edge, so at bottom-0 the form showed through underneath). A phone
 * sheet's bottom padding also clears the iPhone home bar, so the panel hands
 * its real size down in --dialog-end.
 *
 * @param {{ children: import("react").ReactNode, testId?: string }} props
 */
export default function DialogFooter({ children, testId }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [tall, setTall] = useState(false);
  useEffect(() => {
    const row = ref.current;
    const panel = row?.parentElement;
    if (!row || !panel || typeof ResizeObserver === "undefined") return undefined;
    // Sticking or not changes neither height, so this cannot loop.
    const seen = new ResizeObserver(() => setTall(row.offsetHeight > panel.clientHeight * MAX_STUCK_SHARE));
    seen.observe(row);
    seen.observe(panel);
    return () => seen.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className={`${tall ? "static" : "sticky [@media(max-height:500px)]:static"} -bottom-[var(--dialog-end,1.5rem)] -mx-[min(1.5rem,7.5vw)] -mb-[var(--dialog-end,1.5rem)] mt-5 px-[min(1.5rem,7.5vw)] pt-3 pb-[var(--dialog-end,1.5rem)] bg-surface border-t border-border-subtle`}
      data-testid={testId}
    >
      {children}
    </div>
  );
}
