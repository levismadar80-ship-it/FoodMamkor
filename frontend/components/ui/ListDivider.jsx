// @ts-check
/**
 * Module:   ListDivider
 * Purpose:  The heading of one stretch of a date-ordered list, with a line that
 *           runs to the end of the row: a month on /events and /experiences, a
 *           day («היום» / «מחר») on /rescue.
 * Does NOT: group the rows; the list does.
 * Related:  ui/SectionHeading.jsx (the heading itself)
 * History:  MEH-4467 (taken out of EventsClient when the bags needed it).
 */
import SectionHeading from "@/components/ui/SectionHeading";

/**
 * @param {{ children: import("react").ReactNode, aside?: import("react").ReactNode, as?: "h2" | "h3", testId?: string }} props
 *   aside: a second, golden word beside the heading (the year).
 */
export default function ListDivider({ children, aside = null, as = "h2", testId = undefined }) {
  return (
    <div className="flex items-baseline gap-2.5 pt-6 pb-1.5" data-testid={testId}>
      <SectionHeading as={as} size="content" className="leading-none">{children}</SectionHeading>
      {aside && <span dir="ltr" className="font-headline-display text-base font-semibold text-accent numeric">{aside}</span>}
      <span className="flex-1 h-px bg-border" />
    </div>
  );
}
