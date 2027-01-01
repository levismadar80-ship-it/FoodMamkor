// @ts-check
/**
 * Module:   offer-city-gate-inline
 * Purpose:  /events and /experiences are prerendered without the query, so on
 *           a link with ?city= the row that names the town was drawn only
 *           after hydration and pushed the list down 52px (layout shift 0.114
 *           on a phone). This script, before the page's own markup, marks
 *           <html>; app/globals.css then holds the row's place from the first
 *           paint, and EventsClient calls releaseOfferCityGate() in the commit
 *           that draws the row.
 * Does NOT: hide the default list (it is refreshed in place), or run on a move
 *           inside the site: React does not run a script it inserts, and there
 *           the town is known before the page is drawn.
 * Related:  lib/home-filter-gate-inline.js (home's twin, which also hides).
 */
const ATTR = "data-offer-city";

export const OFFER_CITY_GATE_SCRIPT = `(function(){try{if(new URLSearchParams(window.location.search).get("city"))document.documentElement.setAttribute("${ATTR}","")}catch(e){/*no URLSearchParams: no gate*/}})();`;

export function releaseOfferCityGate() {
  document.documentElement.removeAttribute(ATTR);
}
