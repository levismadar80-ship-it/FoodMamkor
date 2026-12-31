// @ts-check
/**
 * Module:   map-scope
 * Purpose:  The search scope of the map: the shared one (filter-url.js) and a
 *           region, which only the map can filter by.
 * Why here: the region → cities table is about 1.5 KB of JavaScript, and
 *           filter-url.js is in the first load of every list
 *           (e2e/flows/60-first-load-js-budget.spec.ts).
 * Related:  lib/region-pages.js (the regions) · lib/filter-url.js.
 * History:  MEH-4467 (creation, taken out of filter-url.js).
 */
import { discoveryApiScope, readDiscoveryScope } from "@/lib/filter-url";
import { getRegion, regionCities } from "@/lib/region-pages";

/** A city is narrower than a region, so it wins. @param {URLSearchParams | null} query */
export function readMapScope(query) {
  const scope = readDiscoveryScope(query, { nearby: true });
  const region = scope.city ? "" : (getRegion(query?.get("region") ?? "")?.key ?? "");
  return { ...scope, region };
}

/** @param {Parameters<typeof discoveryApiScope>[0] & { region?: string }} scope */
export function mapApiScope(scope) {
  return {
    ...(!scope.city && scope.region ? { cities: regionCities(scope.region) } : {}),
    ...discoveryApiScope(scope),
  };
}
