// @ts-check
/**
 * Module:   holiday-order-by
 * Purpose:  «הזמנה עד ד׳ 10.2» on the cards of a holiday page (MEH-4870):
 *           reads the closing moments with the page, and words one card's line.
 * Touches:  GET /producers/holiday-order-by (server side, cached a minute).
 * Does NOT: compute a deadline (backend/app/services/holiday_order_by.py does),
 *           and never fails the page: a failed read means no lines.
 * Related:  app/[locale]/producers/holiday/[holidaySlug]/page.js ·
 *           components/ProducerCard.jsx (`orderByLine`)
 * History:  MEH-4870 (creation, 26/12/2026)
 */
import { isDefaultLocale } from "../i18n/languages.js";
import { API_URL } from "@/lib/env";
import { formatDate, formatEventDate } from "@/lib/format-date";
import { israelNowParts } from "@/lib/order-window-status";
import { serverFetch } from "@/lib/server-fetch";
import { humanTime } from "@/lib/time-format";

/** @typedef {{ open_until: string | null }} OrderBy */

const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const LAST_MINUTE_OF_DAY = 1439;

/**
 * @param {Array<{ id: string }>} items the cards @param {string} holidayDay
 * @returns {Promise<Record<string, OrderBy>>} {} when the read fails
 */
export async function loadHolidayOrderBy(items, holidayDay) {
  if (items.length === 0) return {};
  const query = new URLSearchParams({ holiday: holidayDay });
  items.forEach((p) => query.append("id", p.id));
  try {
    const res = await serverFetch(`${API_URL}/producers/holiday-order-by?${query}`, { next: { revalidate: 60 } });
    if (!res.ok) return {};
    const body = await res.json();
    return body && typeof body === "object" && !Array.isArray(body) ? withoutPassed(body) : {};
  } catch {
    // The last-day line is left out; the businesses still show.
    return {};
  }
}

/**
 * The cached answer can be older than its minute (stale-while-revalidate), so a
 * moment that has passed since is dropped. Not «closed»: another place of the
 * same business may still take orders, and only the server knows.
 * @param {Record<string, OrderBy>} body
 */
function withoutPassed(body) {
  const now = Date.now();
  return Object.fromEntries(
    Object.entries(body).filter(([, entry]) => !entry?.open_until || new Date(entry.open_until).getTime() > now),
  );
}

/** @param {Date} when @param {string} locale */
function orderByDay(when, locale) {
  if (!isDefaultLocale(locale)) return formatEventDate(when, locale, { weekday: "short", day: "numeric", month: "short" });
  return `${formatEventDate(when, locale, { weekday: "narrow" })} ${formatDate(when, locale, "dayMonthShort")}`;
}

/**
 * One card's line, or null when there is nothing to say. A closing at 00:00 or
 * 23:59 is the end of a day: that day, with no hour (00:00 belongs to the day
 * before it).
 * @param {OrderBy | undefined} entry
 * @param {string} locale
 * @param {(key: string, values?: Record<string, string>) => string} t `holiday_pages`
 * @returns {{ text: string, closed: boolean } | null}
 */
export function holidayOrderByLine(entry, locale, t) {
  if (!entry) return null;
  if (!entry.open_until) return { text: t("order_closed"), closed: true };
  const when = new Date(entry.open_until);
  if (Number.isNaN(when.getTime())) return null;
  return { text: openText(when, locale, t), closed: false };
}

/** @param {Date} when @param {string} locale @param {(key: string, values?: Record<string, string>) => string} t */
function openText(when, locale, t) {
  const { minutes } = israelNowParts(when);
  if (minutes === 0) return t("order_by", { date: orderByDay(new Date(when.getTime() - MINUTE_MS), locale) });
  if (minutes === LAST_MINUTE_OF_DAY) return t("order_by", { date: orderByDay(when, locale) });
  const hour = Math.floor(minutes / HOUR_MINUTES);
  const time = humanTime(`${hour}:${String(minutes % HOUR_MINUTES).padStart(2, "0")}`);
  return t("order_by_time", { date: orderByDay(when, locale), time });
}
