// @ts-check
/**
 * Module:   store-open-status
 * Purpose:  MEH-4622 — is the business's SHOP open right now, for the one line
 *           on the business picked on the phone map: «פתוח עכשיו · עד 19:00»,
 *           «נסגר בקרוב · עד 19:00» in its last hour, «סגור · נפתח מחר
 *           ב־09:00». Pure: the caller passes the moment and owns the words.
 * Does NOT: parse hours or read the Israel clock (lib/hours.js parseHours +
 *           computeStatus own both), pick which hours string counts
 *           (lib/hours.js resolveStoreHours), or say anything about ORDERS —
 *           the order window is ProducerCard's line (resolveHeaderStatus),
 *           a different fact: a shop can be open while orders are closed.
 * States:   no readable hours, outside the hours read while part of the text was not, no physical place, on vacation, a date marked
 *           closed («סגורים בחג», MEH-4821), or not open yet (opening_date ahead) → null, and the card shows no line, rather than a guess.
 *           A range past midnight («18:00-02:00», «-00:00») counts into the
 *           next day, and a 24/7 week is open with no closing time (review
 *           12/12: «פתוח עד חצות» read «נסגר בקרוב» all evening). A tapped
 *           pickup point or market stand reads its own hours, never the shop's.
 */
import { closedDates, closedToday } from "@/lib/extra-hours";
import { DAY_KEYS, parseHours, readsWholeWeek, resolveStoreHours, clockToMinutes } from "@/lib/hours";
import { israelNowParts } from "@/lib/order-window-status";
import { isOnVacation, isOpeningSoon } from "@/lib/availability";
import { israelToday } from "@/lib/israel-date";
import { addDays } from "@/lib/order-date";

/** The last stretch before closing that reads «נסגר בקרוב». */
const CLOSING_SOON_MIN = 60;
const DAY_MIN = 1440;
const WEEK_MIN = 7 * DAY_MIN;
const SECONDARY_KINDS = new Set(["pickup", "market_stand"]);

/**
 * @typedef {{ kind: "open" | "closing_soon", until: string | null }
 *   | { kind: "closed", when: "today" | "tomorrow" | "day" | "next_week", dayKey?: string, time: string }} StoreOpenStatus
 * `until` is null when the place never closes (24/7).
 */

/**
 * The hours that count for the pin she tapped: a pickup point or a market
 * stand has its own (review 12/12: a stall showed the shop's hours), and
 * without its own hours it gets no line; any other pin reads the shop's.
 * @param {any} producer @param {any} location
 */
export function visitHoursFor(producer, location) {
  if (location && SECONDARY_KINDS.has(location.kind)) {
    const own = typeof location.opening_hours === "string" ? location.opening_hours.trim() : "";
    return own || null;
  }
  // «פתוח» names a place to walk into; a business with none (delivery only)
  // gets no line, so it cannot be read as «taking orders» (cold read 11/12).
  if (producer.has_physical_location === false || producer.by_arrangement) return null;
  return resolveStoreHours(producer);
}

/**
 * The week as minute intervals [start, end) from Sunday 00:00, merged, with a
 * range that runs past midnight («18:00-02:00», «18:00-00:00») carried into
 * the next day, so a late shop is open after midnight and 24/7 is one span.
 * @param {Record<string, any>} map parseHours output (day index → ranges)
 * @returns {Array<[number, number]>}
 */
function weekSpans(map) {
  /** @type {Array<[number, number]>} */
  const raw = [];
  for (const [day, ranges] of Object.entries(map)) {
    for (const r of ranges || []) {
      const open = clockToMinutes(r.open);
      let close = clockToMinutes(r.close);
      if (close < open) close += DAY_MIN;
      const base = Number(day) * DAY_MIN;
      raw.push([base + open, base + close]);
    }
  }
  raw.sort((a, b) => a[0] - b[0]);
  /** @type {Array<[number, number]>} */
  const merged = [];
  for (const [a, b] of raw) {
    const last = merged.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  // A Saturday-night range can join several Sunday ranges, extending the
  // same opening each time. Keep merging until the next gap.
  const last = merged.at(-1);
  while (last && merged.length > 1 && last[1] >= WEEK_MIN + merged[0][0]) {
    const first = merged.shift();
    if (!first) break;
    last[1] = Math.max(last[1], WEEK_MIN + first[1]);
  }
  return merged;
}

/** @param {number} m minutes from a day's start (any day) */
function clock(m) {
  const t = ((m % DAY_MIN) + DAY_MIN) % DAY_MIN;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/**
 * While closed: the next opening, this week or wrapping into the next, and
 * never on a date marked closed. None within a week = no line.
 * @param {any} producer @param {Date} now @param {Array<[number, number]>} spans
 * @param {number} nowW minutes since Sunday 00:00
 * @returns {StoreOpenStatus | null}
 */
function nextOpening(producer, now, spans, nowW) {
  const dayIndex = Math.floor(nowW / DAY_MIN);
  const shut = new Set(closedDates(producer, now));
  const next = spans
    .map(([a]) => (a > nowW ? a : a + WEEK_MIN))
    .filter((at) => !shut.has(addDays(israelToday(now), Math.floor(at / DAY_MIN) - dayIndex)))
    .sort((x, y) => x - y)[0];
  if (next === undefined) return null;
  const time = clock(next);
  const dayDiff = Math.floor(next / DAY_MIN) - dayIndex;
  const dayKey = DAY_KEYS.at(Math.floor(next / DAY_MIN) % 7);
  if (dayDiff === 0) return { kind: "closed", when: "today", time };
  if (dayDiff === 1) return { kind: "closed", when: "tomorrow", time };
  if (dayDiff === 7) return { kind: "closed", when: "next_week", dayKey, time };
  return { kind: "closed", when: "day", dayKey, time };
}

/**
 * @param {any} producer a serialized business (list payload is enough)
 * @param {Date} [now]
 * @param {any} [location] the pin she tapped, if any
 * @returns {StoreOpenStatus | null}
 */
export function storeOpenStatus(producer, now = new Date(), location = null) {
  if (!producer || isOnVacation(producer) || isOpeningSoon(producer, israelToday(now))) return null;
  // Only a closed date is read: the hours of any other special date are of
  // orders and say nothing of the shop (lib/order-window-status.js).
  if (closedToday(producer.special_hours, now)) return null;
  const raw = visitHoursFor(producer, location);
  const map = raw ? parseHours(raw, { allowOvernight: true }) : null;
  if (!map || Object.keys(map).length === 0) return null;
  const spans = weekSpans(map);
  if (spans.length === 0) return null;
  if (spans.some(([a, b]) => b - a >= WEEK_MIN)) return { kind: "open", until: null };

  const { dayIndex, minutes } = israelNowParts(now);
  if (dayIndex < 0) return null;
  const nowW = dayIndex * DAY_MIN + minutes;
  const open = spans.find(([a, b]) => (nowW >= a && nowW < b) || (nowW + WEEK_MIN >= a && nowW + WEEK_MIN < b));
  if (open) {
    const end = nowW >= open[0] && nowW < open[1] ? open[1] : open[1] - WEEK_MIN;
    return { kind: end - nowW <= CLOSING_SOON_MIN ? "closing_soon" : "open", until: clock(end) };
  }
  // «Fri by phone» was skipped: inside a time it read, open is a fact; outside,
  // «closed» would be a guess. The assistant answers the same (store_hours.py).
  if (!readsWholeWeek(raw, { allowOvernight: true })) return null;
  return nextOpening(producer, now, spans, nowW);
}
