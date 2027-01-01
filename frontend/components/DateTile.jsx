// @ts-check
/**
 * Module:   DateTile
 * Purpose:  The small month/day calendar tile on a card's photo.
 * Does NOT: format the date: callers pass the localised month and day; or
 *           place itself: `className` does.
 * Related:  components/HomeWhatsOn.jsx
 * History:  MEH-2989 (creation, in the event page's date row) · MEH-4821 (that
 *           row is a line of the ticket card now; the home card uses this tile
 *           instead of its own copy)
 */
/** @param {{ month: string, day: string, className?: string, testId?: string }} props */
export default function DateTile({ month, day, className = "", testId }) {
  return (
    <div data-testid={testId} className={`w-12 overflow-hidden rounded-sm border border-border bg-surface-card text-center ${className}`}>
      <span className="block bg-primary py-0.5 text-2xs font-bold text-white">{month}</span>
      <span className="block font-headline-display text-xl font-bold leading-tight text-text numeric">{day}</span>
    </div>
  );
}
