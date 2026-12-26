// @ts-check
/**
 * Module:   PricingStep
 * Purpose:  One numbered step of the pricing calculator (MEH-4124 v2): a
 *           native <details> card whose closed row shows the step's values in
 *           one line, so five steps fit on a phone screen.
 * Does NOT: hold values or math (components/PricingCalculator.jsx,
 *           lib/pricing-calculator.js).
 * Related:  components/FaqRow.jsx — the same <details>/<summary> pattern.
 */
import { CaretDown } from "@phosphor-icons/react";

/**
 * @param {{ n: number, title: string, summary: string, open?: boolean,
 *   testId: string, children: import("react").ReactNode }} props
 */
export default function PricingStep({ n, title, summary, open = false, testId, children }) {
  return (
    <details open={open} data-testid={testId} className="group rounded-lg border border-border bg-surface">
      {/* REUSES: components/FaqRow.jsx — summary row look + focus ring */}
      <summary className="flex min-h-touch cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-compact font-semibold text-primary-dark">
          {n}
        </span>
        {/* The title wraps only when it alone is wider than the row (200% text);
            the summary takes what is left. */}
        <span className="min-w-0 font-semibold text-text">{title}</span>
        <span className="min-w-0 flex-1 truncate text-end text-sm text-primary" data-testid={`${testId}-summary`}>{summary}</span>
        <CaretDown aria-hidden="true" className="h-4 w-4 shrink-0 text-fg-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="grid gap-3 px-3 pb-3 sm:grid-cols-2">{children}</div>
    </details>
  );
}
