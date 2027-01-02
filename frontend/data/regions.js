/**
 * MEH-1256: region → cities mapping for the delivery-cities quick-add chips.
 *
 * The towns of each region are written from the server's list
 * (backend/app/data/regions.py) by scripts/shared_constants.py (MEH-4467).
 *
 * Every city name there MUST be an exact member of ISRAEL_CITIES
 * (data/cities.js) — the chips feed CitiesAutocomplete's onChange, and a
 * name outside the canonical list would bypass the free-text-forbidden rule
 * (MEH-213). Neighborhoods are intentionally excluded.
 *
 * UI sugar only: regions are NOT persisted as entities — clicking a chip
 * unions the region's cities into the regular delivery_areas list
 * (Shopify/Intuitive Shipping hierarchical-selection pattern). Groupings are
 * colloquial (delivery-zone intuition), not administrative districts; a city
 * missing here (e.g. אריאל) just has no quick-add and is still typeable.
 *
 * Region display names are Hebrew data (like the city names themselves),
 * locked in MEH-1256's acceptance criteria — not UI copy behind i18n.
 *
 * Related: frontend/components/CitiesAutocomplete.jsx (showRegionChips),
 * MEH-974 (consumer region chips on /map — candidate to share this file),
 * MEH-1204 (programmatic SEO category×region — same mapping).
 */
import { REGION_CITIES } from "./regions-from-server.js";

/**
 * MEH-1487: the region whose cities include `city` (exact, trimmed), or
 * null. Powers the home empty-result region fallback — reuses REGIONS, no
 * duplicated mapping. City names in REGIONS are canonical ISRAEL_CITIES
 * members and the delivery_city value comes from the canonical CitySearch,
 * so an exact match is correct.
 *
 * MEH-3334: a city MAY now appear in two regions, and this returns the FIRST
 * in file order. «עתלית» is the only one — it belongs to מועצה אזורית חוף
 * הכרמל and was already listed under `haifa`, so it is in both; `haifa`
 * precedes `carmel_coast` below, which keeps the pre-existing answer
 * (`haifa`) for it. Moving a region above another therefore changes what this
 * returns for a shared city, not just the chip order. The quick-add chips are
 * unaffected: CitiesAutocomplete unions and removes by membership in the
 * clicked region's own list (MEH-1346), not by a city's single owner.
 */
export function findRegionForCity(city) {
  if (!city) return null;
  const needle = String(city).trim();
  if (!needle) return null;
  return REGIONS.find((r) => r.cities.includes(needle)) || null;
}

/** What the site calls each region; its towns come from the server. */
/** @type {Record<keyof typeof REGION_CITIES, string>} */
const REGION_NAMES = {
  north: "הצפון",
  haifa: "חיפה והקריות",
  carmel_coast: "חוף הכרמל",
  sharon: "השרון",
  hefer_valley: "עמק חפר",
  gush_dan: "גוש דן",
  shfela: "השפלה",
  jerusalem: "ירושלים והסביבה",
  south: "הדרום",
};

export const REGIONS = /** @type {(keyof typeof REGION_CITIES)[]} */ (Object.keys(REGION_CITIES)).map(
  (key) => ({ key, name: REGION_NAMES[key], cities: REGION_CITIES[key] }),
);
