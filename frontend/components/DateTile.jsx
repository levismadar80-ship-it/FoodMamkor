import Box from "@/components/ui/Box";
import { surfaceLook } from "@/components/ui/surface-look";
// @ts-check
/**
 * Module:   DateTile
 * Purpose:  The small month/day calendar tile: on a card's photo, and `soft` in
 *           the sign-up window's summary.
 * Does NOT: format the date: callers pass the localised month and day; or
 *           place itself: `className` does.
 * Related:  components/HomeWhatsOn.jsx · components/RegistrationCta.jsx (`soft`)
 * History:  MEH-2989 (creation, in the event page's date row) · MEH-4821 (that
 *           row is a line of the ticket card now; the home card uses this tile
 *           instead of its own copy; `soft`)
 */
/** @param {{ month: string, day: string, soft?: boolean, className?: string, testId?: string }} props
 *   soft: a light green tile, the day above the month (the sign-up window). */
export default function DateTile({ month, day, soft = false, className = "", testId }) {
  if (soft) {
    return (
      <Box as="span" tone="green" corner="card" bare aria-hidden="true" data-testid={testId} className="flex h-14 w-14 shrink-0 flex-col items-center justify-center text-primary">
        <span className="text-xl font-bold leading-6 numeric">{day}</span>
        <span className="text-xs leading-4">{month}</span>
      </Box>
    );
  }
  return (
    <div data-testid={testId} className={`${surfaceLook("white", "field")} w-12 overflow-hidden text-center ${className}`}>
      <span className="block bg-primary py-0.5 text-2xs font-bold text-white">{month}</span>
      <span className="block font-headline-display text-xl font-bold leading-tight text-text numeric">{day}</span>
    </div>
  );
}
