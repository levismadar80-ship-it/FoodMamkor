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
import DisclosureRow from "@/components/ui/DisclosureRow";

/**
 * @param {{ title: string, summary: string, open?: boolean,
 *   testId: string, children: import("react").ReactNode }} props
 */
export default function PricingStep({ title, summary, open = false, testId, children }) {
  return (
    <DisclosureRow
      look="box"
      defaultOpen={open}
      testId={testId}
      label={
        // The summary, the price itself, goes under the title when the two do
        // not fit on one line: at 320px it was cut (MEH-4467), and at 200% text
        // neither may push the other to a letter a line.
        <span className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2">
          <span className="min-w-0">{title}</span>
          <span className="min-w-0 text-sm font-normal text-primary" data-testid={`${testId}-summary`}>{summary}</span>
        </span>
      }
    >
      <div className="grid gap-3 px-3 pb-3 sm:grid-cols-2">{children}</div>
    </DisclosureRow>
  );
}
