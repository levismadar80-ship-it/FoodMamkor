// @ts-check
import { isOnVacation, isOpeningSoon } from "./availability.js";
import { closedDates } from "./extra-hours.js";
import { israelToday } from "./israel-date";

/**
 * MEH-4821: the days the weekly hours do not hold, in the form Google reads as
 * closed (00:00-00:00 with dates). Null = state no hours at all: the business
 * has not opened yet, or is on a break with no return date.
 * @param {any} producer @param {Date} now
 */
export function closuresForGoogle(producer, now) {
  const today = israelToday(now);
  const away = isOnVacation(producer);
  const back = producer.vacation_until; // guard-ok: the date itself, asked only while away
  if (isOpeningSoon(producer, today) || (away && !back)) return null;
  const closed = (/** @type {string} */ from, /** @type {string} */ through) => ({
    "@type": "OpeningHoursSpecification",
    opens: "00:00",
    closes: "00:00",
    validFrom: from,
    validThrough: through,
  });
  const vacation = away ? [closed(today, back)] : [];
  return [...vacation, ...closedDates(producer, now).map((day) => closed(day, day))];
}
