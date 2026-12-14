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
 * States:   no readable hours, no physical place, on vacation, or not open
 *           yet (opening_date ahead) → null, and the card shows no line, rather than a guess.
 */
import { DAY_KEYS, computeStatus, parseHours, resolveStoreHours, clockToMinutes } from "@/lib/hours";
import { israelNowParts } from "@/lib/order-window-status";
import { isOnVacation, isOpeningSoon } from "@/lib/availability";
import { israelToday } from "@/lib/israel-date";

/** The last stretch before closing that reads «נסגר בקרוב». */
const CLOSING_SOON_MIN = 60;

/**
 * @typedef {{ kind: "open" | "closing_soon", until: string }
 *   | { kind: "closed", when: "today" | "tomorrow" | "day" | "next_week", dayKey?: string, time: string }} StoreOpenStatus
 */

/**
 * The shop's weekly hours, parsed, or null when there is nothing to read or
 * nothing honest to say (vacation, not open yet).
 * @param {any} producer @param {Date} now
 */
function readableHours(producer, now) {
  if (!producer || isOnVacation(producer) || isOpeningSoon(producer, israelToday(now))) return null;
  // «פתוח» names a place to walk into; a business with none (delivery only)
  // gets no line, so it cannot be read as «taking orders» (cold read 11/12).
  if (producer.has_physical_location === false || producer.by_arrangement) return null;
  const raw = resolveStoreHours(producer);
  const map = raw ? parseHours(raw) : null;
  return map && Object.keys(map).length > 0 ? map : null;
}

/**
 * @param {{ nextDayKey: string, nextTime: string, nextIsTomorrow?: boolean }} next
 * @param {Date} now
 * @returns {StoreOpenStatus}
 */
function closedStatus(next, now) {
  const { dayIndex, minutes } = israelNowParts(now);
  // A one-day-a-week shop, after today's closing, reopens on the same
  // weekday a week on: computeStatus reports today's key then too, so
  // «today» also needs the opening to be still ahead.
  if (next.nextDayKey === DAY_KEYS.at(dayIndex)) {
    return clockToMinutes(next.nextTime) > minutes
      ? { kind: "closed", when: "today", time: next.nextTime }
      : { kind: "closed", when: "next_week", dayKey: next.nextDayKey, time: next.nextTime };
  }
  if (next.nextIsTomorrow) return { kind: "closed", when: "tomorrow", time: next.nextTime };
  return { kind: "closed", when: "day", dayKey: next.nextDayKey, time: next.nextTime };
}

/**
 * @param {any} producer a serialized business (list payload is enough)
 * @param {Date} [now]
 * @returns {StoreOpenStatus | null}
 */
export function storeOpenStatus(producer, now = new Date()) {
  const map = readableHours(producer, now);
  if (!map) return null;
  const status = computeStatus(map, now);
  if (status.isOpen && status.closeTime) {
    const left = clockToMinutes(status.closeTime) - israelNowParts(now).minutes;
    return { kind: left <= CLOSING_SOON_MIN ? "closing_soon" : "open", until: status.closeTime };
  }
  const nextTime = status.nextTime;
  const nextDayKey = status.nextDayKey;
  if (nextTime && nextDayKey) {
    return closedStatus({ nextTime, nextDayKey, nextIsTomorrow: Boolean(status.nextIsTomorrow) }, now);
  }
  return null;
}
