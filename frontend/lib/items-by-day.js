// @ts-check
/**
 * Module:   items-by-day
 * Purpose:  Groups dated items by their own day, for a month grid.
 * Does NOT: build a Date. A bare day is text: `new Date("2027-01-05")` is
 *           midnight in UTC, which is still the 4th in New York, so the event
 *           stood a day early there.
 * Related:  components/CalendarView.jsx
 * History:  MEH-4467 (creation, 26/12/2026)
 */

const BARE_DAY = /^\d{4}-\d{2}-\d{2}/;

/**
 * @template {{ event_date?: string | null, by_arrangement?: boolean | null, [key: string]: any }} T
 * @param {T[]} items
 * @returns {Map<string, T[]>} YYYY-MM-DD → that day's items
 */
export function itemsByDay(items) {
  const map = new Map();
  for (const it of items) {
    // MEH-4020: a by-arrangement workshop's date is a placeholder.
    const day = it.by_arrangement ? undefined : BARE_DAY.exec(it.event_date ?? "")?.[0];
    if (!day) continue;
    if (!map.has(day)) map.set(day, []);
    map.get(day).push(it);
  }
  return map;
}
