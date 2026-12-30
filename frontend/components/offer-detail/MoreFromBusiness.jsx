// @ts-check
/**
 * Module:   MoreFromBusiness
 * Purpose:  «More from this business» at the end of an event's or a workshop's
 *           page: a heading and the listing rows.
 * Does NOT: fetch, filter or cap the list (each page does), or draw anything
 *           for an empty one.
 * Related:  components/EventEntryRow.jsx
 * History:  MEH-4467 (taken out of the event page, MEH-2548)
 */
import EventEntryRow from "@/components/EventEntryRow";
import SectionHeading from "@/components/ui/SectionHeading";

/** @param {{ title: string, entries: any[], freeLabel: string, headingId: string, testId: string }} props */
export default function MoreFromBusiness({ title, entries, freeLabel, headingId, testId }) {
  if (!entries.length) return null;
  return (
    <section aria-labelledby={headingId} data-testid={testId}>
      <SectionHeading id={headingId} size="content" className="mb-3">{title}</SectionHeading>
      <ul className="border-t border-border">
        {entries.map((entry) => (
          <li key={entry.id}>
            <EventEntryRow entry={entry} freeLabel={freeLabel} />
          </li>
        ))}
      </ul>
    </section>
  );
}
