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
 * History:  creation, ten screens with a colour list each (Refs MEH-4467);
 *           27/12/2026 `inList`: in a list only what stands out is a pill;
 *           MEH-4821 `brand` and `quiet`, for the small labels drawn by hand.
 */
import { STATUS_CLASSES } from "@/lib/dashboard-status-classes";

/** @typedef {keyof typeof STATUS_CLASSES} StatusTone */

// Not a state but a short word beside a name («new», «ours», how many fit).
const WORD_CLASSES = { brand: "bg-primary/10 text-primary-dark", quiet: "border border-border text-fg-muted" };

// The tones that ask for something or say it failed. In a list, only these are
// a pill: a pill on every row marks nothing (docs/DESIGN.md «Status pills»).
const STANDS_OUT = new Set(["warning", "error"]);

/**
 * @param {{ tone?: string, children: import("react").ReactNode, className?: string, testId?: string, inList?: boolean, [key: string]: unknown }} props
 *   `tone` success | warning | error | info | neutral, or brand | quiet for a word that is no state. An unknown one is
 *   neutral, so a state the page has no colour for still reads. `className`
 *   places the pill (a margin), nothing else. `inList`: one row of many; the
 *   usual states (success, info, neutral) are plain muted text there.
 */
export default function StatePill({ tone = "neutral", children, className = "", testId, inList = false, ...rest }) {
  if (inList && !STANDS_OUT.has(tone)) {
    return <span data-testid={testId} className={`text-compact text-fg-muted ${className}`}>{children}</span>;
  }
  const colors = STATUS_CLASSES[/** @type {StatusTone} */ (tone)] ?? WORD_CLASSES[/** @type {keyof typeof WORD_CLASSES} */ (tone)] ?? STATUS_CLASSES.neutral;
  // «quiet» holds a name (a category), which takes two lines when the text is enlarged; a state is one or two words.
  return (
    <span
      {...rest}
      data-testid={testId}
      className={`inline-flex items-center ${tone === "quiet" ? "" : "whitespace-nowrap "}rounded-full px-2 py-0.5 text-compact font-medium ${colors} ${className}`}
    >
      {children}
    </span>
  );
}
