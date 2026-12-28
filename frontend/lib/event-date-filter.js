// @ts-check
/**
 * Module:   event-date-filter
 * Purpose:  MEH-3118 — the three date shortcuts on /events and /experiences
 *           («היום», «מחר», «סוף השבוע»), as Eventbrite and Meetup offer them.
 *           Pure date arithmetic on the Israel calendar; no fetch.
 * Does NOT: fetch or change the list request — the page filters the rows it
 *           already has. It does not render anything.
 *           A recurring workshop happens on each of its coming dates, not only
 *           the first: the assistants' search follows the same rule
 *           (services/mcp_listing_args.py on_a_day), both held to
 *           tests/fixtures/workshop_dates_cases.json.
 * Related:  lib/israel-date.js (the clock), lib/event-when.js (the card's
 *           «היום / מחר / השבוע» label uses the same day arithmetic),
 *           app/[locale]/events/EventsClient.jsx (the only caller)
 * History:  MEH-3118 (creation; copy approved by Sapir 14/11, rows 7–9)
 */
import { israelToday } from "@/lib/israel-date";
import { MARKET } from "@/lib/site-region";

const DAY_MS = 86_400_000;
const ISO_DATE_LEN = 10;

export const WHEN_KEYS = /** @type {const} */ (["today", "tomorrow", "weekend"]);
/** Chip keys carry a prefix so they can never collide with a category key. */
export const WHEN_CHIP_PREFIX = "when:";

/**
 * Days from today (0 = today) of the next run of weekend days: the first
 * weekend day on or after today, and the weekend days right after it.
 * @param {number} dow today's `getDay()` (0 = Sunday)
 * @returns {number[]}
 */
function upcomingWeekend(dow) {
  const off = (k) => MARKET.weekend.includes((dow + k) % 7);
  let start = 0;
  while (start < 7 && !off(start)) start += 1;
  const run = [];
  for (let k = start; k < 7 && off(k); k += 1) run.push(k);
  return run;
}

/** @param {string} iso `YYYY-MM-DD…` → UTC-midnight ms of that calendar day, or NaN */
const dayMs = (iso) => Date.parse(`${String(iso).slice(0, ISO_DATE_LEN)}T00:00:00Z`);

/**
 * Whether `date` falls in the window `when` names, counted from `today`
 * (both Israel calendar dates, `YYYY-MM-DD`).
 *
 * «סוף השבוע» = the next run of the market's weekend days (MARKET.weekend),
 * starting today or later: in Israel the Friday and Saturday of this week. On
 * a Saturday that is today only; the Friday that has passed is in the past and
 * the list never carries it. A Saturday–Sunday market gets both days from a
 * Saturday (MEH-4443).
 *
 * @param {string} date
 * @param {string | null} when  one of WHEN_KEYS; anything else matches all
 * @param {string} [today]
 * @returns {boolean}
 */
export function matchesWhen(date, when, today = israelToday()) {
  if (!when) return true;
  const a = dayMs(date);
  const b = dayMs(today);
  if (Number.isNaN(a) || Number.isNaN(b)) return false;
  const diff = Math.round((a - b) / DAY_MS);
  if (when === "today") return diff === 0;
  if (when === "tomorrow") return diff === 1;
  if (when === "weekend") {
    return diff >= 0 && upcomingWeekend(new Date(b).getUTCDay()).includes(diff);
  }
  return true;
}

/** @param {{ event_date?: string, event_time?: string | null }} row */
const whenOf = (row) => `${String(row.event_date).slice(0, ISO_DATE_LEN)} ${row.event_time || "99"}`;

/**
 * A row dated by the first of its own date and its coming dates that `fits`;
 * null when none does. A row that keeps its own date is returned as it is.
 * A moved row drops the sessions before its new date, so dating it again (the
 * card does) lands on the same one.
 * @param {any} row @param {(date: string) => boolean} fits
 */
function datedBy(row, fits) {
  const dates = [row, ...(row.sessions ?? []).map((s) => ({ event_date: s.date, event_time: s.time }))];
  const [hit] = dates
    .filter((d) => d.event_date && fits(d.event_date))
    .sort((a, b) => whenOf(a).localeCompare(whenOf(b)));
  if (!hit) return null;
  if (hit === row) return row;
  const sessions = (row.sessions ?? []).filter((s) => whenOf({ event_date: s.date, event_time: s.time }) >= whenOf(hit));
  return { ...row, event_date: hit.event_date, event_time: hit.event_time, sessions };
}

/**
 * A row as of today: a recurring workshop carries its next coming date and
 * time, not its first one. With no coming date known (or «by arrangement»)
 * the row stays as it is.
 * @param {any} row
 * @param {string} [today] `YYYY-MM-DD` in Israel
 */
export function comingDate(row, today = israelToday()) {
  if (row.by_arrangement) return row;
  return datedBy(row, (date) => date.slice(0, ISO_DATE_LEN) >= today) ?? row;
}

/** «By arrangement» last, then by day and time. @param {any} a @param {any} b */
const bySoonest = (a, b) =>
  Number(Boolean(a.by_arrangement)) - Number(Boolean(b.by_arrangement)) || whenOf(a).localeCompare(whenOf(b));

/**
 * The list's rows, soonest first, each dated by the date the reader should
 * see: the next coming one, or the one that matched the shortcut. With a
 * shortcut, «by arrangement» has no date to match (MEH-4020). With none, rows
 * whose dates all stand are returned as they came.
 * @param {any[]} rows
 * @param {string | null} when
 * @param {string} [today] `YYYY-MM-DD` in Israel
 * @returns {any[]}
 */
export function rowsWhen(rows, when, today = israelToday()) {
  if (!when) {
    const dated = rows.map((row) => comingDate(row, today));
    return dated.every((row, i) => row === rows[i]) ? rows : dated.sort(bySoonest);
  }
  return rows
    .flatMap((row) => {
      if (row.by_arrangement) return [];
      const hit = datedBy(row, (date) => matchesWhen(date, when, today));
      return hit ? [hit] : [];
    })
    .sort(bySoonest);
}
