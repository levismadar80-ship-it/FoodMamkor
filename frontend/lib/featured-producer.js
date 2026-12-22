// @ts-check
// §10 "Meet a Producer" selector — extracted from use-home-page.js for unit
// testability (MEH-542). Reuses the existing is_recommended flag (no schema).

import { producerPath } from "./producer-path";
import { israelToday } from "./israel-date";

const DAY_MS = 86_400_000;
const WEEK_DAYS = 7;
// 1970-01-01 was a Thursday: +4 makes each week start on Sunday, the
// Israeli week.
const SUNDAY_OFFSET = 4;

/**
 * Number of the Israel calendar week (Sunday to Saturday) that holds `now`.
 * @param {Date} now
 * @returns {number}
 */
export function israelWeekNumber(now) {
  const days = Math.floor(Date.parse(`${israelToday(now)}T00:00:00Z`) / DAY_MS);
  return Math.floor((days + SUNDAY_OFFSET) / WEEK_DAYS);
}

/**
 * MEH-4406: with no editor's pick, the block still shows a business, and a
 * different one each week, so it never waits for someone to mark one.
 * Order is by id, so every caller (server seed, client) gets the same one.
 * @param {Array<object>} eligible rows with a short_description
 * @param {Date} now
 * @returns {?object}
 */
function weeklyPick(eligible, now) {
  const pool = eligible
    .filter((producer) => producer.images?.[0])
    .sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1)); // byte order: same on server and browser
  if (pool.length === 0) return null;
  return pool[israelWeekNumber(now) % pool.length];
}

/** @param {Array<object>} candidates recommended rows */
function newestPick(candidates) {
  // Stable sort: equal keys keep load order; nulls sink to the end (oldest).
  return [...candidates].sort((a, b) => {
    const da = a.days_since_created;
    const db = b.days_since_created;
    if (da == null && db == null) return 0;
    if (da == null) return 1;
    if (db == null) return -1;
    return da - db; // ascending — fewer days since creation = newer = first
  })[0];
}

const PICKUP_KINDS = new Set(["pickup", "market_stand"]);

/**
 * How a buyer gets the food, for the band's one line (22/12/2026, Sapir's
 * decision card). Facts only: a business that set neither gets null.
 * The pickup city is read off the pickup rows, never off the business's own
 * city: on 22/12 a third of the businesses with pickup hand over elsewhere.
 * The visitor's city wins, then the business's own, then the first listed.
 * @param {any} source a /producers row
 * @param {string|null} city the visitor's city, when known
 * @returns {{ delivery: "nationwide"|"some"|null, pickupCity: string|null, morePickup: boolean }}
 */
function reachOf(source, city) {
  const cities = [
    ...new Set(
      (source.locations ?? [])
        .filter((/** @type {any} */ l) => PICKUP_KINDS.has(l?.kind) && l.city)
        .map((/** @type {any} */ l) => l.city),
    ),
  ];
  const everywhere = source.delivery_nationwide && !source.delivery_excluded_cities?.length;
  const reach = everywhere ? "nationwide" : "some";
  return {
    delivery: source.delivers ? reach : null,
    pickupCity: [city, source.city, cities[0]].find((c) => c && cities.includes(c)) ?? null,
    morePickup: cities.length > 1,
  };
}

/** @param {any} row the visitor can get the food: it delivers or has pickup */
export function canHandOver(row) {
  return Boolean(row?.delivers || row?.offers_pickup);
}

/**
 * Newest recommended producer with a usable short_description, mapped to the
 * §10 editorial shape; null ⇒ section self-hides (HomeStaticBlocks.jsx:199).
 * attribution is omitted — it duplicates the component's meta line.
 *
 * MEH-1484: the module rotates through curation — the most recently added
 * recommended producer surfaces, instead of freezing on the first one loaded.
 * Recency key is `days_since_created` (smaller = newer), the recency proxy the
 * homepage payload already carries — `ProducerListOut` exposes it but NOT raw
 * `created_at`, so no schema/serializer change is needed. Ties (same day) and
 * rows missing the value fall back to stable load order.
 *
 * MEH-4406: with no recommended business (the mark now expires after a year,
 * services/editor_pick_expiry.py), the block rotates weekly through the
 * businesses with a short description and a photo.
 * @param {Array<object>} producers loaded /producers list
 * @param {Date} [now] clock, for tests
 * @param {string|null} [city] the visitor's city, for the pickup line
 * @returns {?object} editorial object, or null when nothing is featurable
 */
export function selectFeaturedProducer(producers, now = undefined, city = null) {
  const eligible = (producers || []).filter((producer) => (producer.short_description || "").trim());
  const recommended = eligible.filter((producer) => producer.is_recommended);
  const source = recommended.length > 0 ? newestPick(recommended) : weeklyPick(eligible, now ?? new Date());
  if (!source) return null;
  return {
    // 22/12/2026 (Sapir's decision card): the band loads three of the
    // business's products by id, and shows its logo beside the photo.
    id: source.id,
    logo: source.logo_url || null,
    name: source.name,
    city: source.city,
    category: source.categories?.[0]?.name,
    // MEH-3076: the slug picks the shown name (category_names.<slug>).
    categorySlug: source.categories?.[0]?.slug,
    photo: source.images?.[0],
    quote: source.short_description.trim(),
    // MEH-2441: no `story` — the green band shows one line (the quote); the
    // producer page owns the long description.
    // slug → pretty URL, else the UUID fallback (producerPath, MEH-3707).
    href: producerPath(source),
    handover: reachOf(source, city),
  };
}
