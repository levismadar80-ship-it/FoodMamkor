// @ts-check
/**
 * Module:   Timeline
 * Purpose:  The steps of something that happens in order (an order's
 *           messages, what happens after a business approves), drawn as one
 *           vertical line with a dot per step, so the reader sees the order
 *           and not a list of equal rows.
 * Does NOT: number the steps in text, open or close a step (the caller puts a
 *           ShowMore inside when it needs one), or fetch anything. Works in a
 *           server component: no hooks, no "use client".
 * Related:  app/[locale]/join/orders/page.js. The dashboard card «מה הלקוחות
 *           מקבלים» draws the same line by hand (PR #5856, not on staging when
 *           this was written); it moves onto this component once it lands.
 * History:  MEH-4034 (04/12/2026: the second timeline moved the shape to ui/,
 *           Stripe and Shopify draw an order's life as one vertical line)
 */

// Each step but the last draws the line from its dot down to the next dot
// (gap-5 = 20px, so it reaches -20px below the step): the line runs through the
// centre of the 20px dots, 9px from the start edge, and ends at the last dot
// however long the last step's text is.
const LINE = "flex flex-col gap-5";
const SEGMENT =
  "after:absolute after:start-[9px] after:top-6 after:-bottom-5 after:w-0.5 after:bg-primary/30 last:after:hidden";
const DOT = "absolute start-0 top-1 h-5 w-5 rounded-full border-2 border-primary bg-background";

/** `compact`: 14px, for a history inside a card.
 * @param {{ children: import("react").ReactNode, testId?: string, compact?: boolean, className?: string }} props */
export default function Timeline({ children, testId, compact = false, className = "" }) {
  return (
    <ol className={`${LINE} ${compact ? "text-sm " : ""}${className}`} data-testid={testId}>
      {children}
    </ol>
  );
}

/**
 * One step. `side` draws a dashed dot: a step that happens only sometimes.
 * @param {{ title: import("react").ReactNode, children?: import("react").ReactNode, side?: boolean, testId?: string }} props
 */
export function TimelineStep({ title, children, side = false, testId }) {
  return (
    <li className={`relative flex flex-col gap-1.5 ps-8 ${SEGMENT}`} data-testid={testId}>
      <span aria-hidden="true" className={`${DOT} ${side ? "border-dashed" : ""}`} />
      <p className="font-semibold leading-snug text-text">{title}</p>
      {children}
    </li>
  );
}
