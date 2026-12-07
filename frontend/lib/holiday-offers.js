// @ts-check
/**
 * Module:   holiday-offers
 * Purpose:  Which events and group buys belong on a holiday page: the ones
 *           dated from three weeks before the holiday's first day to a week
 *           after it (Hanukkah runs 8 days). No tag is stored; the date
 *           decides, so a business does nothing extra to appear.
 * Does NOT: fetch (app/[locale]/producers/holiday/[holidaySlug]/HolidayOffers.jsx).
 * Related:  lib/holiday-pages.js (nextHolidayDay) · lib/israel-date.js.
 */
import { israelToday } from "@/lib/israel-date";

export const OFFERS_BEFORE_DAYS = 21;
export const OFFERS_AFTER_DAYS = 8;
export const OFFERS_MAX = 6;

const DAY_MS = 86400000;

/** @param {string} isoDay @param {number} n */
function plusDays(isoDay, n) {
  // guard-ok: a stored calendar day plus n, not a clock read.
  return new Date(Date.parse(`${isoDay}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/**
 * @param {string} holidayDay first day "YYYY-MM-DD"
 * @returns {{ from: string, to: string }}
 */
export function holidayWindow(holidayDay) {
  return { from: plusDays(holidayDay, -OFFERS_BEFORE_DAYS), to: plusDays(holidayDay, OFFERS_AFTER_DAYS) };
}

/**
 * The Israel calendar day of a group buy: pickup start, else the deadline.
 * The API sends naive UTC datetimes.
 * @param {{ pickup_starts_at?: string | null, deadline?: string | null }} gb
 * @returns {string | null}
 */
export function groupBuyDay(gb) {
  const raw = gb.pickup_starts_at || gb.deadline;
  if (!raw) return null;
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw}Z`;
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return null;
  return israelToday(when);
}

/**
 * Events and group buys inside the window, soonest first, at most OFFERS_MAX.
 * @param {Array<{ id: string, title: string, event_date: string, producer_name?: string | null }>} events
 * @param {Array<{ id: string, title: string, producer_name?: string | null, pickup_starts_at?: string | null, deadline?: string | null }>} groupBuys
 * @param {{ from: string, to: string }} window
 * @param {string} today Israel day; nothing before it is shown
 */
export function pickHolidayOffers(events, groupBuys, window, today) {
  const from = window.from > today ? window.from : today;
  const inside = (/** @type {string | null} */ day) => !!day && day >= from && day <= window.to;
  const rows = [
    ...events
      .filter((e) => inside(e.event_date))
      .map((e) => ({ kind: "event", id: e.id, title: e.title, business: e.producer_name || "", day: e.event_date, href: `/events/${e.id}` })),
    ...groupBuys
      .map((g) => ({ g, day: groupBuyDay(g) }))
      .filter(({ day }) => inside(day))
      .map(({ g, day }) => ({ kind: "group_buy", id: g.id, title: g.title, business: g.producer_name || "", day: /** @type {string} */ (day), href: `/group-buys/${g.id}` })),
  ];
  rows.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  return rows.slice(0, OFFERS_MAX);
}
