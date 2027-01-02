// @ts-check

/**
 * Module:   nav-supply-rules
 * Purpose:  MEH-4060 — turn the four hub counts into the four yes/no answers
 *           the conditional nav links need («אירועים», «חוויות», «קבוצות
 *           רכישה», «סלי הפתעה»), with one threshold per link, read by the
 *           server (lib/listing-supply.js) and by the browser hooks alike.
 * Does NOT: fetch anything, and has no "use client" / "server-only" line on
 *           purpose: a constant exported from a client module reaches a server
 *           component as a reference, not as its value.
 * Related:  lib/nav-supply-context.js (hands the answers to the hooks),
 *           lib/use-events-nav-gate.js, lib/use-experiences-nav-gate.js,
 *           lib/use-hub-nav-gate.js.
 * History:  MEH-4060 (creation; the experiences threshold moved here from
 *           lib/use-experiences-nav-gate.js, which still re-exports it).
 */

/**
 * MEH-1918: fewer than three upcoming experiences reads as an empty shelf, so
 * the link waits for three. Events, group buys and rescue bags show from one.
 */
export const EXPERIENCES_NAV_THRESHOLD = 3;
const ONE = 1;

/**
 * @typedef {{ events: boolean | null, experiences: boolean | null, groupBuys: boolean | null, rescue: boolean | null, opportunitiesTab: boolean | null }} NavSupply
 * `null` = the server could not tell (backend error, timeout, or a feed paused
 * after a failure). The link then starts hidden and the browser's own read
 * decides, as before MEH-4060. With an answer the browser still reads, to
 * confirm or correct it.
 * `opportunitiesTab` is no hub's supply: it says whether «הזדמנויות» has joined the
 * phone's bottom bar and the computer's header for good (lib/use-opportunities-tab.js).
 */

/** @type {NavSupply} */
export const NAV_SUPPLY_UNKNOWN = Object.freeze({ events: null, experiences: null, groupBuys: null, rescue: null, opportunitiesTab: null });

/**
 * @param {number | null} count
 * @param {number} threshold
 * @returns {boolean | null}
 */
function atLeast(count, threshold) {
  return typeof count === "number" ? count >= threshold : null;
}

/**
 * @param {{ eventsUpcoming: number | null, experiences: number | null, groupBuys: number | null, rescue: number | null }} counts
 * @returns {Omit<NavSupply, "opportunitiesTab">}
 */
export function supplyFromCounts(counts) {
  return {
    events: atLeast(counts.eventsUpcoming, ONE),
    experiences: atLeast(counts.experiences, EXPERIENCES_NAV_THRESHOLD),
    groupBuys: atLeast(counts.groupBuys, ONE),
    rescue: atLeast(counts.rescue, ONE),
  };
}
