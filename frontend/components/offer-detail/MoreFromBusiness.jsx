// @ts-check
/**
 * Module:   MoreFromBusiness
 * Purpose:  «More from this business» at the end of an offer's page (event,
 *           workshop, group buy, bag): a heading and the listing rows.
 * Does NOT: fetch, filter or cap the list (each page does), or draw anything
 *           for an empty one.
 * Related:  lib/use-more-from-business.js (the read)
 * History:  MEH-4467 (taken out of the event page, MEH-2548)
 */
import SectionHeading from "@/components/ui/SectionHeading";

/** @param {{ title: string, items: any[], renderRow: (item: any) => import("react").ReactNode, headingId: string, testId: string, className?: string }} props */
export default function MoreFromBusiness({ title, items, renderRow, headingId, testId, className }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby={headingId} data-testid={testId} className={className}>
      <SectionHeading id={headingId} size="content" className="mb-3">{title}</SectionHeading>
      <ul className="md:border-t border-border">
        {items.map((item) => <li key={item.id}>{renderRow(item)}</li>)}
      </ul>
    </section>
  );
}
