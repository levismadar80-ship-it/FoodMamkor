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
 */

import { israelTime } from "@/lib/rescue";

/** @typedef {"today" | "tomorrow"} BagDay */
/** @typedef {{ key: string, group: string, match: (o: any, day: BagDay) => boolean }} FilterDef */

/**
 * Bag type from the business's primary category. A bag has no type of its
 * own, so the business's main category stands for it. A slug not listed
 * here (care products, an admin-made category) has no type and is shown
 * only under «הכל».
 * @type {Readonly<Record<string, "meal" | "bakery" | "deli" | "produce">>}
 */
const BAG_TYPE_BY_CATEGORY = Object.freeze({
  prepared: "meal",
  "cooked-to-order": "meal",
  bread: "bakery",
  "cakes-desserts": "bakery",
  chocolate: "bakery",
  dairy: "deli",
  eggs: "deli",
  meat: "deli",
  fish: "deli",
  ferments: "deli",
  oil: "deli",
  spices: "deli",
  honey: "deli",
  drinks: "deli",
  coffee: "deli",
  veg: "produce",
  fruit: "produce",
});

/** @param {any} o */
export function bagType(o) {
  const slug = o?.producer?.category_slug;
  return (typeof slug === "string" && BAG_TYPE_BY_CATEGORY[slug]) || null;
}

const DAY_MINUTES = 24 * 60;

/**
 * The pickup-hour choices, in Israel time. A side that is missing is open.
 * @type {ReadonlyArray<{ key: string, from: string | null, until: string | null }>}
 */
export const PICKUP_HOURS = Object.freeze([
  { key: "until_12", from: null, until: "12:00" },
  { key: "12_to_16", from: "12:00", until: "16:00" },
  { key: "16_to_20", from: "16:00", until: "20:00" },
  { key: "from_20", from: "20:00", until: null },
]);

/** @param {string} time "HH:MM" */
function minutes(time) {
  const [h, m] = time.split(":").map(Number);
  return (h % 24) * 60 + m;
}

/**
 * Whether the bag can be collected at some moment inside the range: the two
 * overlap, not «the window fits inside». A window that ends exactly when the
 * range starts does not count. One that crosses midnight is its two parts.
 * @param {any} o
 * @param {{ from: string | null, until: string | null }} range
 */
export function pickupInHours(o, { from, until }) {
  const start = israelTime(o?.pickup_start);
  const end = israelTime(o?.pickup_end);
  if (!start || !end) return false;
  const [a, b] = [minutes(start), minutes(end)];
  const [lo, hi] = [from ? minutes(from) : 0, until ? minutes(until) : DAY_MINUTES];
  const parts = b > a ? [[a, b]] : [[a, DAY_MINUTES], [0, b]];
  return parts.some(([s, e]) => s < hi && e > lo);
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
    key: range.key, group: "hours", match: (/** @type {any} */ o) => pickupInHours(o, range),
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

/**
 * Whether a bag passes the active chips, leaving out one group (for counts).
 * @param {any} o
 * @param {BagDay} day
 * @param {Set<string>} active
 * @param {string | null} skipGroup
 */
function passes(o, day, active, skipGroup = null) {
  /** @type {Map<string, FilterDef[]>} */
  const byGroup = new Map();
  for (const key of active) {
    const f = BY_KEY.get(key);
    if (!f || f.group === skipGroup) continue;
    byGroup.set(f.group, [...(byGroup.get(f.group) || []), f]);
  }
  for (const defs of byGroup.values()) {
    if (!defs.some((f) => f.match(o, day))) return false;
  }
  return true;
}

/**
 * The bags the active chips let through. No chip = every bag.
 * @template T
 * @param {T[]} rows
 * @param {Set<string>} active
 * @param {(o: T) => BagDay} dayOf
 * @returns {T[]}
 */
export function filterBags(rows, active, dayOf) {
  if (!active.size) return rows;
  return rows.filter((o) => passes(o, dayOf(o), active));
}

/**
 * How many bags each chip would show if it were tapped now: the other
 * groups' choices stay, its own group is replaced by the chip. So a chip
 * that would empty the list counts 0 and the gate hides it.
 * @param {any[]} rows
 * @param {Set<string>} active
 * @param {(o: any) => BagDay} dayOf
 * @returns {Record<string, number>}
 */
export function filterCounts(rows, active, dayOf) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const f of RESCUE_FILTERS) {
    counts[f.key] = rows.filter((o) => {
      const day = dayOf(o);
      return f.match(o, day) && passes(o, day, active, f.group);
    }).length;
  }
  // Every bag the other groups leave, whatever its hours: a range that would
  // show all of them narrows nothing (RescueFilterSheet).
  counts.any_hours = rows.filter((o) => passes(o, dayOf(o), active, "hours")).length;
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
  const next = new Set(active);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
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
  const next = new Set([...active].filter((k) => BY_KEY.get(k)?.group !== group));
  if (key !== "all") next.add(key);
  return next;
}
