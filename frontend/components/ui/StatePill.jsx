// @ts-check
/**
 * Module:   ui/StatePill
 * Purpose:  The state of one thing in a word (approved, waiting, failed), in a
 *           small coloured pill that looks the same on every screen. The page
 *           says what the state means (`tone`), never which colour it is.
 * Does NOT: own the words, or count things waiting (the number badges of the
 *           admin menu). Not a business's trust badge (TrustBadge, BadgeRow),
 *           nor an order's state with its dot (dashboard/orders/OrderCard, whose own
 *           StatusPill has the other name).
 * Related:  lib/dashboard-status-classes.js (the five colour sets and which
 *           meaning takes which) · eslint-rules/design-system.mjs
 *           `no-html-status-pill` · docs/DESIGN.md «Status pills».
 * History:  creation, ten screens with a colour list each (Refs MEH-4467).
 */
import { STATUS_CLASSES } from "@/lib/dashboard-status-classes";

/** @typedef {keyof typeof STATUS_CLASSES} StatusTone */

/**
 * @param {{ tone?: string, children: import("react").ReactNode, className?: string, testId?: string }} props
 *   `tone` success | warning | error | info | neutral. An unknown one is
 *   neutral, so a state the page has no colour for still reads. `className`
 *   places the pill (a margin), nothing else.
 */
export default function StatePill({ tone = "neutral", children, className = "", testId }) {
  const colors = STATUS_CLASSES[/** @type {StatusTone} */ (tone)] ?? STATUS_CLASSES.neutral;
  return (
    <span
      data-testid={testId}
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-compact font-medium ${colors} ${className}`}
    >
      {children}
    </span>
  );
}
