// @ts-check
/**
 * Module:   owner-lists
 * Purpose:  Splits an owner's own list (group buys, workshops, events) into
 *           what is running, nearest date first, and what ended or was
 *           cancelled, newest first. The three routes answer newest-created or
 *           furthest-date first, so a lone open group buy sat under three
 *           finished ones. Same order the customer's group-buy list uses
 *           (backend/app/routers/group_buy_mine.py).
 * Does NOT: read a clock (the page passes it) or decide which buttons show.
 * Related:  components/dashboard/EndedSection.jsx ·
 *           app/[locale]/producer/dashboard/{group-buys,experiences,events}/page.js
 */

import { parseNaiveUtc } from "@/lib/dates";
import { GROUP_BUY_ENDED_STATUSES } from "@/lib/server-lists";

/** @typedef {{ active: any[], ended: any[], hasPast: boolean, hasCancelled: boolean }} OwnerSplit */

/** @param {string} a @param {string} b */
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * An open group buy whose deadline passed: the owner still has to close it.
 * @param {{ status: string, deadline: string }} gb @param {Date} now
 */
export function groupBuyDeadlinePassed(gb, now) {
  return gb.status === "open" && parseNaiveUtc(gb.deadline) < now;
}

/**
 * Running: funded (to hand over) and open past its deadline (to close) come
 * first, then open; nearest deadline first in each.
 * @param {any[]} items @param {Date} now
 * @returns {OwnerSplit}
 */
export function splitOwnerGroupBuys(items, now) {
  const at = (/** @type {any} */ gb) => parseNaiveUtc(gb.deadline).getTime();
  const waits = (/** @type {any} */ gb) => (gb.status === "funded" || groupBuyDeadlinePassed(gb, now) ? 0 : 1);
  const isEnded = (/** @type {any} */ gb) => GROUP_BUY_ENDED_STATUSES.includes(gb.status);
  const ended = items.filter(isEnded).sort((a, b) => at(b) - at(a));
  return {
    active: items.filter((gb) => !isEnded(gb)).sort((a, b) => waits(a) - waits(b) || at(a) - at(b)),
    ended,
    hasPast: ended.some((gb) => gb.status === "fulfilled"),
    hasCancelled: ended.some((gb) => gb.status === "cancelled"),
  };
}

/**
 * The day a workshop happens next, or its last day once all are over. The
 * stored date is the FIRST occasion of a recurring workshop or a course, so a
 * course's meetings and a recurring one's dates are read instead. "" when
 * there is no such day: by arrangement (its date is a placeholder, MEH-4020),
 * or recurring with no dates ahead.
 * @param {any} ex @param {string} today the Israel day, "YYYY-MM-DD"
 * @returns {string}
 */
export function experienceDay(ex, today) {
  if (ex.by_arrangement) return "";
  const days = (ex.is_recurring ? ex.sessions : ex.course_meetings) ?? [];
  const next = days.find((/** @type {any} */ day) => day.date >= today);
  if (next) return next.date;
  if (ex.is_recurring) return ex.event_date >= today ? ex.event_date : "";
  return days.at(-1)?.date ?? ex.event_date;
}

/**
 * Nothing ahead: a one-off after its day, a course after its last meeting. A
 * recurring or by-arrangement workshop is never over by its date. Read by the
 * saved list and the admin panel too (MEH-4467: both moved a course out after
 * its first meeting).
 * @param {any} ex @param {string} today
 */
export function experienceOver(ex, today) {
  const day = experienceDay(ex, today);
  return day !== "" && day < today;
}

/**
 * An approved workshop with nothing ahead. A recurring one never ends by its
 * date, the rule the public list uses (backend/app/routers/experiences.py,
 * MEH-3219 B12); a course ends after its last meeting. One still in review
 * stays with the running ones, because it waits for an answer.
 * @param {any} ex @param {string} today
 */
export function experiencePast(ex, today) {
  return ex.status === "approved" && experienceOver(ex, today);
}

/**
 * A course whose first meeting passed cannot be cancelled from the list: the
 * server cancels sign-ups only for a workshop still ahead or a recurring one
 * (backend/app/services/booking_cancellations.py cancel_item_signups), so its
 * people would not be told.
 * @param {any} ex @param {string} today
 */
export function courseStarted(ex, today) {
  return !ex.is_recurring && !ex.by_arrangement && ex.event_date < today;
}

/** @param {any} ev @param {string} today */
export function eventPast(ev, today) {
  return ev.event_date < today;
}

/**
 * Deleting this event or workshop may mail other people, so it asks first
 * (lib/use-undo-rows.js does the rest with no question). Sign-up on the site
 * is enough: the count here leaves out the waiting list, which is mailed too,
 * and whoever signed up since the list was read.
 * @param {any} item @param {boolean} past
 */
export function deleteMayMail(item, past) {
  return !past && (item.registration_method === "site_form" || (item.registered_count ?? 0) > 0);
}

/**
 * @param {any[]} items
 * @param {(row: any) => boolean} isPast
 * @param {(row: any) => string} dayOf "" sorts after the dated rows
 * @param {string} today a running row whose day passed (a workshop still in
 *   review) sorts after the dated ones too, not above next week's; a rejected
 *   one with its day ahead comes last, because its owner can still fix it
 * @returns {OwnerSplit}
 */
function splitDated(items, isPast, dayOf, today) {
  const at = (/** @type {any} */ row) => `${dayOf(row)} ${row.event_time ?? ""}`;
  const undated = (/** @type {any} */ row) => (dayOf(row) ? 0 : 1);
  // A rejected row is not on the site, so it never sits between running ones.
  const rank = (/** @type {any} */ row) => (row.status === "rejected" ? 2 : dayOf(row) >= today ? 0 : 1);
  const isEnded = (/** @type {any} */ row) => isPast(row) || !row.is_active;
  const ended = items.filter(isEnded).sort((a, b) => undated(a) - undated(b) || compare(at(b), at(a)));
  return {
    active: items.filter((row) => !isEnded(row)).sort((a, b) => rank(a) - rank(b) || compare(at(a), at(b))),
    ended,
    hasPast: ended.some((row) => isPast(row)),
    hasCancelled: ended.some((row) => !isPast(row)),
  };
}

/** @param {any[]} items @param {string} today @returns {OwnerSplit} */
export function splitOwnerExperiences(items, today) {
  // A rejected workshop whose date passed is over as well; its badge stays «נדחתה».
  const isOver = (/** @type {any} */ ex) => experiencePast({ ...ex, status: ex.status === "rejected" ? "approved" : ex.status }, today);
  return splitDated(items, isOver, (ex) => experienceDay(ex, today), today);
}

/** @param {any[]} items @param {string} today @returns {OwnerSplit} */
export function splitOwnerEvents(items, today) {
  return splitDated(items, (ev) => eventPast(ev, today), (ev) => ev.event_date ?? "", today);
}
