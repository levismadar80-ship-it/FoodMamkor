// @ts-check
/**
 * Module:   ListDivider
 * Purpose:  The heading of one stretch of a date-ordered list: a month on
 *           /events and /experiences, a day («היום» / «מחר») on /rescue.
 * Does NOT: group the rows; the list does.
 * Related:  ui/SectionHeading.jsx (the heading itself)
 * History:  MEH-4467 (taken out of EventsClient when the bags needed it).
 */
import SectionHeading from "@/components/ui/SectionHeading";

/**
 * @param {{ children: import("react").ReactNode, aside?: import("react").ReactNode, action?: import("react").ReactNode, as?: "h2" | "h3", testId?: string }} props
 *   aside: a second, golden word beside the heading (the year).
 */
export default function ListDivider({ children, aside = null, action = null, as = "h2", testId = undefined }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 pt-6 pb-1.5" data-testid={testId}>
      <SectionHeading as={as} size="content" className="leading-none">{children}</SectionHeading>
      {aside && <span dir="ltr" className="font-headline-display text-headline-md font-bold text-text numeric">{aside}</span>}
      {action}
    </div>
  );
}
