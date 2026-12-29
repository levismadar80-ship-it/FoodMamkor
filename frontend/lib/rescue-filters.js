// @ts-check

/**
 * Module:   rescue-filters
 * Purpose:  The /rescue list's filters (Sapir 04/12/2026; drawn by
 *           RescueFilterSheet, the «סינון» panel): pickup day, pickup hours,
 *           kosher, vegan and bag type. Pure: which chips exist, which bag matches which,
 *           and how many bags each chip would show.
 * Touches:  nothing.
 * Does NOT: fetch. The list already holds every bag for today and tomorrow
 *           (`GET /rescue/offers`), so filtering and counting happen on it.
 *           Does not decide which chips are drawn: RescueList passes the
 *           counts to `dropZeroChips` (lib/chip-gate.js, MEH-3128).
 * Related:  components/rescue/RescueList.jsx;
 *           backend/app/services/rescue_reads.py `_public_row` (kosher_verified,
 *           vegan_all, category_slug); lib/category-taxonomy.js (the slugs).
 * History:  rescue-filters (creation, 04/12/2026) · pickup hours (Sapir
 *           27/12/2026, MEH-4467)
 *           A chip added here goes into backend/app/listing_filters.py too
 *           (__tests__/ListingFilters.test.js fails otherwise).
 */
import { toggleInSet } from "@/lib/toggle-in-set";

import SHARED from "./server-constants.json";

import { israelToday } from "@/lib/israel-date";
import { addDays } from "@/lib/order-date";
import { israelTime } from "@/lib/rescue";

/** @typedef {"today" | "tomorrow"} BagDay */
/** @typedef {{ key: string, group: string, match: (o: any, day: BagDay, at: At) => boolean }} FilterDef */
/** The moment the list is read, and the picked pickup days (`YYYY-MM-DD`; empty = any day).
 * @typedef {{ now: Date, dates: Set<string> }} At */

/**
 * Bag type from the business's primary category. A bag has no type of its
 * own, so the business's main category stands for it. A slug not listed
 * (care products, an admin-made category) has no type and is shown only
 * under «הכל». The map is backend/app/listing_filters.py, which the
 * assistants' bag search reads too.
 * @type {Readonly<Record<string, string>>}
 */
const BAG_TYPE_BY_CATEGORY = SHARED.rescue_bag_type_by_category;

/** @param {any} o */
export function bagType(o) {
  const slug = o?.producer?.category_slug;
  return (typeof slug === "string" && BAG_TYPE_BY_CATEGORY[slug]) || null;
}

const DAY_MINUTES = 24 * 60;

/**
 * The pickup-hour choices, in Israel time. A side that is missing is open.
 * The ranges are backend/app/listing_filters.py, as the bag types are.
 * @type {ReadonlyArray<{ key: string, from: string | null, until: string | null }>}
 */
export const PICKUP_HOURS = Object.freeze(
  Object.entries(SHARED.rescue_pickup_hours).map(([key, [from, until]]) => ({ key, from, until })),
);

/** @param {string} time "HH:MM" */
function minutes(time) {
  const [h, m] = time.split(":").map(Number);
  return (h % 24) * 60 + m;
}

/**
 * Whether the bag can still be collected at some moment inside the range: what
 * is left of its window from now overlaps it (not «the window fits inside»), on
 * a picked day when there is one. A window that ends exactly when the range
 * starts does not count. One that crosses midnight is a part on each of its
 * two days, so «היום» with «עד 12:00» is not tomorrow's early morning.
 * @param {any} o
 * @param {{ from: string | null, until: string | null }} range
 * @param {At} at
 */
function pickupInHours(o, { from, until }, { now, dates }) {
  const end = new Date(o?.pickup_end ?? NaN);
  const start = new Date(Math.max(Date.parse(o?.pickup_start), now.getTime()));
  if (!(start < end)) return false; // over, or no window
  const [a, b] = [start, end].map((d) => minutes(israelTime(d.toISOString()) ?? ""));
  const [first, last] = [israelToday(start), israelToday(end)];
  const [lo, hi] = [from ? minutes(from) : 0, until ? minutes(until) : DAY_MINUTES];
  /** @type {[string, number, number][]} */
  const parts = first === last ? [[first, a, b]] : [[first, a, DAY_MINUTES], [last, 0, b]];
  return parts.some(([day, s, e]) => (!dates.size || dates.has(day)) && s < hi && e > lo);
}

/**
 * Chip order = row order. Kosher and vegan are groups of one each, so two
 * of them together mean «כשר וגם טבעוני». Inside a group the chips are OR
 * («היום» or «מחר»; «מאפים» or «מעדנייה»), across groups AND.
 * @type {ReadonlyArray<FilterDef>}
 */
export const RESCUE_FILTERS = Object.freeze([
  { key: "today", group: "day", match: (_o, day) => day === "today" },
  { key: "tomorrow", group: "day", match: (_o, day) => day === "tomorrow" },
  ...PICKUP_HOURS.map((range) => ({
    key: range.key, group: "hours", match: (/** @type {any} */ o, /** @type {BagDay} */ _day, /** @type {At} */ at) => pickupInHours(o, range, at),
  })),
  // Verified certificate only (חוק איסור הונאה בכשרות) — the server sends it.
  { key: "kosher", group: "kosher", match: (o) => o?.producer?.kosher_verified === true },
  { key: "vegan", group: "vegan", match: (o) => o?.producer?.vegan_all === true },
  { key: "meal", group: "type", match: (o) => bagType(o) === "meal" },
  { key: "bakery", group: "type", match: (o) => bagType(o) === "bakery" },
  { key: "deli", group: "type", match: (o) => bagType(o) === "deli" },
  { key: "produce", group: "type", match: (o) => bagType(o) === "produce" },
]);

const BY_KEY = new Map(RESCUE_FILTERS.map((f) => [f.key, f]));

/** The chips with one group's choice replaced by `key`, or cleared without one.
 * @param {Set<string>} active
 * @param {string} group
 * @param {string} [key]
 */
function withChoice(active, group, key) {
  const next = new Set([...active].filter((k) => BY_KEY.get(k)?.group !== group));
  if (key) next.add(key);
  return next;
}

/**
 * The bags the active chips let through. No chip = every bag.
 * @template T
 * @param {T[]} rows
 * @param {Set<string>} active
 * @param {(o: T) => BagDay} dayOf
 * @param {Date} now the moment on screen (`useNow()`): a pickup hour that has passed is no match
 * @returns {T[]}
 */
export function filterBags(rows, active, dayOf, now) {
  if (!active.size) return rows;
  /** @type {Map<string, FilterDef[]>} */
  const byGroup = new Map();
  for (const key of active) {
    const f = BY_KEY.get(key);
    if (f) byGroup.set(f.group, [...(byGroup.get(f.group) || []), f]);
  }
  const today = israelToday(now);
  const at = {
    now,
    dates: new Set([...(active.has("today") ? [today] : []), ...(active.has("tomorrow") ? [addDays(today, 1)] : [])]),
  };
  const groups = [...byGroup.values()];
  return rows.filter((o) => {
    const day = dayOf(o);
    return groups.every((defs) => defs.some((f) => f.match(o, day, at)));
  });
}

/**
 * How many bags each chip would show if it were tapped now: the other
 * groups' choices stay, its own group is replaced by the chip. So a chip
 * that would empty the list counts 0 and the gate hides it.
 * @param {any[]} rows
 * @param {Set<string>} active
 * @param {(o: any) => BagDay} dayOf
 * @param {Date} now as in `filterBags`
 * @returns {Record<string, number>}
 */
export function filterCounts(rows, active, dayOf, now) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const f of RESCUE_FILTERS) {
    counts[f.key] = filterBags(rows, withChoice(active, f.group, f.key), dayOf, now).length;
  }
  // Every bag the other groups leave, whatever its hours: a range that would
  // show all of them narrows nothing (RescueFilterSheet).
  counts.any_hours = filterBags(rows, withChoice(active, "hours"), dayOf, now).length;
  return counts;
}

/**
 * Tap a chip: toggle it. «all» clears every chip.
 * @param {Set<string>} active
 * @param {string} key
 * @returns {Set<string>}
 */
export function toggleFilter(active, key) {
  if (key === "all") return new Set();
  return toggleInSet(active, key);
}

/**
 * Pick one option of a group shown as a single choice (the pickup day, the
 * pickup hours), or «all» for none of them. Too Good To Go filters by both.
 * @param {Set<string>} active
 * @param {"day" | "hours"} group
 * @param {string} key an option of that group, or "all"
 * @returns {Set<string>}
 */
export function pickOne(active, group, key) {
  return withChoice(active, group, key === "all" ? undefined : key);
}
