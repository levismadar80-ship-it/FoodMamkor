// @ts-check
/**
 * Module:   PricingStep
 * Purpose:  One part of the pricing calculator (MEH-4124 v2): a
 *           native <details> card whose closed row shows the part's values in
 *           one line, so five parts fit on a phone screen. No number: the parts can be
 *           filled in any order.
 * Does NOT: hold values or math (components/PricingCalculator.jsx,
 *           lib/pricing-calculator.js).
 * Related:  components/FaqRow.jsx — the same <details>/<summary> pattern.
 */
import { CaretDown } from "@phosphor-icons/react";

/**
 * @param {{ title: string, summary: string, open?: boolean,
 *   testId: string, children: import("react").ReactNode }} props
 */
export default function PricingStep({ title, summary, open = false, testId, children }) {
  return (
    <details open={open} data-testid={testId} className="group rounded-lg border border-border bg-surface">
      {/* REUSES: components/FaqRow.jsx — summary row look + focus ring */}
      <summary className="flex min-h-touch cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
        {/* The summary, the price itself, goes under the title when the two do
            not fit on one line: at 320px it was cut (MEH-4467), and at 200% text
            neither may push the other to a letter a line. */}
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-2">
          <span className="min-w-0 font-semibold text-text">{title}</span>
          <span className="min-w-0 text-sm text-primary" data-testid={`${testId}-summary`}>{summary}</span>
        </span>
        <CaretDown aria-hidden="true" className="h-4 w-4 shrink-0 text-fg-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="grid gap-3 px-3 pb-3 sm:grid-cols-2">{children}</div>
    </details>
  );
}
