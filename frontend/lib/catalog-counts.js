// @ts-check
/**
 * Module:   catalog-counts
 * Purpose:  How many businesses each category, each region, each category in a
 *           region and each diet has, counted from ONE read of the catalog. Every page
 *           that links to or is gated by such a count asks here.
 * Touches:  GET /producers through readWholeCatalog, kept under the
 *           "producers" tag, so all those pages share one stored answer.
 * Does NOT: list businesses (lib/landing-listing.js fetchListing), hold the
 *           thresholds (lib/region-pages.js) or decide what an unknown count
 *           means: null is "the catalog was not read", and each caller says.
 * Related:  lib/landing-listing.js · app/sitemap.js ·
 *           app/[locale]/producers/{[category],region/[region]}
 * History:  MEH-4467 (creation, 02/01/2027): a region page asked the server
 *           ~20 counts at once. The server builds lists one at a time, so they
 *           queued for 4 s and every other page waited behind them.
 */
import "server-only";
import { cache } from "react";
import { readWholeCatalog } from "@/lib/all-producers";
import { GATED_AXIS_PREDICATES } from "@/lib/producer-filters";
import { REGION_KEYS, regionCities } from "@/lib/region-pages";
import { townKey, townKeys } from "@/lib/town-key";

/** Region key → the keys of its towns. */
const REGION_TOWNS = REGION_KEYS.map((key) => ({ key, towns: new Set(regionCities(key).map((city) => townKey(city))) }));

/**
 * The regions a business is IN: its own town or the town of any of its
 * branches, a neighbourhood («יפו») counting as its town. The rule of
 * `?cities=` (backend _located_in_city_condition, places_within).
 * @param {{ city?: string | null, locations?: Array<{ city?: string | null }> | null }} producer
 */
function regionsOf(producer) {
  const towns = [producer.city, ...(producer.locations ?? []).map((l) => l?.city)].flatMap((city) => townKeys(city));
  return REGION_TOWNS.filter((region) => towns.some((town) => region.towns.has(town))).map((region) => region.key);
}

/**
 * Pure: the counts of a whole catalog.
 * @param {any[]} producers
 */
export function countCatalog(producers) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  const add = (/** @type {string} */ key) => counts.set(key, (counts.get(key) ?? 0) + 1);
  for (const producer of producers) {
    const categories = new Set((producer?.categories ?? []).map((/** @type {any} */ c) => String(c?.id)));
    const regions = regionsOf(producer ?? {});
    for (const id of categories) add(`c:${id}`);
    for (const region of regions) {
      add(`r:${region}`);
      for (const id of categories) add(`c:${id}|r:${region}`);
    }
  }
  return {
    /** @param {number | string | null | undefined} id */
    category: (id) => counts.get(`c:${id}`) ?? 0,
    /** @param {string} region */
    region: (region) => counts.get(`r:${region}`) ?? 0,
    /** @param {number | string | null | undefined} id @param {string} region */
    cell: (id, region) => counts.get(`c:${id}|r:${region}`) ?? 0,
    /** The chip's own rule, the twin of `?<axis>=true`. @param {keyof typeof GATED_AXIS_PREDICATES} axis */
    diet: (axis) => producers.filter((producer) => producer && GATED_AXIS_PREDICATES[axis](producer)).length,
  };
}

/** @typedef {ReturnType<typeof countCatalog>} CatalogCounts */

/**
 * The counts, or null when the whole catalog could not be read: unknown is
 * never 0. Counted once per render.
 * @type {() => Promise<CatalogCounts | null>}
 */
export const readCatalogCounts = cache(async function readCatalogCounts() {
  const producers = await readWholeCatalog();
  return producers && countCatalog(producers);
});
