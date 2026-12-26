// @ts-check
/**
 * Module:   JoinFaqRow
 * Purpose:  One closed question of the FAQ list on /join.
 * Touches:  nothing: a native <details>.
 * Does NOT: own any words, or the FAQ on /about/for-businesses.
 * Related:  app/[locale]/join/page.js · components/FaqRow.jsx (/join/compare uses that one)
 * History:  MEH-4574 (moved here from join/page.js, 24/12/2026).
 */
import { CaretDown } from "@phosphor-icons/react/ssr";
import Heading from "@/components/ui/Heading";

/**
 * One closed row of the FAQ list. Native <details>: keyboard, screen reader and
 * no-JS for free. REUSES: app/[locale]/about/for-businesses/page.js:183
 * @param {{ title: string, testId: string, open?: boolean, children: import("react").ReactNode }} props
 */
export default function JoinFaqRow({ title, testId, open = false, children }) {
  return (
    <details data-testid={testId} open={open || undefined} className="group rounded-lg border border-border bg-surface-card">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-4 rounded-lg px-5 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        <Heading level={3} size={3}>{title}</Heading>
        <CaretDown
          aria-hidden="true"
          size={20}
          className="mt-1 shrink-0 text-primary transition-transform motion-reduce:transition-none group-open:rotate-180"
        />
      </summary>
      <div className="px-5 pb-5">{children}</div>
    </details>
  );
}
