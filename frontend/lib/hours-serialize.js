// @ts-check
/**
 * Module:   hours-serialize
 * Purpose:  The inverse of lib/hours.parseHours — turn the structured 7-day
 *           opening-hours editor model into the canonical backend string
 *           ("Sun-Thu 09:00-18:00, Fri 09:00-14:00"), compressing consecutive
 *           identical days into ranges, and seed the editor model back from an
 *           existing string. Pure functions, no React.
 * Does NOT: render, fetch, or change the storage format. The API and the parser
 *           (lib/hours.js) are untouched; this only builds the string HoursCard
 *           persists and prefills the editor from what the API already returns.
 * Related:  frontend/lib/hours.js (DAY_ABBR + parseHours + clockToMinutes — the read
 *           axis this mirrors), frontend/app/[locale]/producer/dashboard/edit/
 *           HoursEditor.jsx (the only UI consumer).
 * History:  MEH-1276 — structured Hebrew hours editor replaces the free-text
 *           HoursCard field (MEH-1242 PR5); serializer keeps the stored string
 *           byte-compatible so DB/API/parseHours never change.
 */
import { dayRangeRules } from "./day-ranges";
import { DAY_ABBR, parseHours, readsWholeWeek } from "./hours";

// Sensible defaults for a freshly-opened day row (editor UX only — never
// persisted unless the row is toggled open).
export const DEFAULT_OPEN = "09:00";
export const DEFAULT_CLOSE = "17:00";

// One editor row: an open flag plus two "HH:MM" strings. `<input type="time">`
// always yields zero-padded 24h values, which is exactly what parseHours'
// /\d{2}:\d{2}/ axis expects — so the serialized output round-trips.
export function emptyDay() {
  return { open: false, ranges: [emptyRange()] };
}

/**
 * MEH-1870: a day carries a LIST of ranges (lunch break, or Friday morning +
 * מוצ"ש). Capped so the editor stays a form rather than a scheduler.
 */
const MAX_RANGES_PER_DAY = 3;

/** A single editor range carrying the defaults. */
function emptyRange() {
  return { from: DEFAULT_OPEN, to: DEFAULT_CLOSE };
}

// «24:00» is a legal close here («until midnight», lib/hours.js), so the shape is all that is checked.
const HHMM_RE = /^\d{2}:\d{2}$/;

export const { nextRange, canAddRange, dayIssues } = dayRangeRules({
  max: MAX_RANGES_PER_DAY,
  clock: HHMM_RE,
  firstRange: emptyRange,
});

// Build the 7-row editor model (index 0=Sun … 6=Sat) from an existing
// opening_hours string. Unparseable / empty → all-closed rows. Callers detect
// the "existing value could not be parsed" case separately (parseHours(raw)
// === null on a non-empty string) so they can warn without discarding the
// original value until an explicit save.
export function daysFromString(raw) {
  const map = parseHours(raw); // null when empty or unparseable
  return DAY_ABBR.map((_, i) => {
    const slots = map?.[i];
    if (!slots?.length) return emptyDay();
    return {
      open: true,
      ranges: slots
        .slice(0, MAX_RANGES_PER_DAY)
        .map((slot) => ({ from: slot.open, to: slot.close })),
    };
  });
}

/**
 * Do the day rows hold everything this text says? False when the parser skipped
 * a group («Fri 9:00-14:00») or a day has more ranges than the rows can show.
 * @param {string} raw
 */
export function rowsHoldAll(raw) {
  const map = parseHours(raw);
  return (
    map !== null &&
    readsWholeWeek(raw) &&
    Object.values(map).every((slots) => slots.length <= MAX_RANGES_PER_DAY)
  );
}

// Per-day validity. Returns the indices of the offending rows (empty = valid).
export function invalidDayIndices(days) {
  return dayIssues(days).map((issue) => issue.index);
}

/** The range list of one editor row, rendered as "09:00-13:00 16:00-19:00". */
function rangesToString(day) {
  return day.ranges.map((r) => `${r.from}-${r.to}`).join(" ");
}

// Serialize the editor model into the canonical string. Consecutive open days
// (no week-wrap) sharing identical from/to collapse into a single range
// ("Sun-Thu 09:00-18:00"); a lone open day or a break in the run emits a single
// day ("Fri 09:00-14:00"). Closed days are omitted; all-closed → "".
export function serializeHours(days) {
  const parts = [];
  let i = 0;
  while (i < days.length) {
    const d = days[i];
    if (!d.open) {
      i += 1;
      continue;
    }
    // MEH-1870: days collapse only when their WHOLE range list matches. Two
    // days sharing a morning block but differing in the evening are different
    // schedules, and merging them would silently drop one day's second range.
    const signature = rangesToString(d);
    let j = i;
    while (
      j + 1 < days.length &&
      days[j + 1].open &&
      rangesToString(days[j + 1]) === signature
    ) {
      j += 1;
    }
    const label = i === j ? DAY_ABBR[i] : `${DAY_ABBR[i]}-${DAY_ABBR[j]}`;
    parts.push(`${label} ${signature}`);
    i = j + 1;
  }
  return parts.join(", ");
}
