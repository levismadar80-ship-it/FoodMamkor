// @ts-check
/**
 * Module:   hub-landing
 * Purpose:  Where «הזדמנויות» in the phone's bottom bar leads. The hub is four
 *           routes under one tab row (ListingHubTabs); a link that always
 *           opened one of them showed an empty page whenever the supply was in
 *           another (MEH-2975).
 * Touches:  nothing — a pure function of the four supply-gate answers the
 *           caller already holds (BottomNav.jsx).
 * Does NOT: decide whether the tab exists (lib/use-opportunities-tab.js), and
 *           does not fetch.
 * Related:  components/ListingHubTabs.jsx (HUB_TABS — the same order).
 * History:  MEH-2975 (creation); MEH-3125 (two groups in the tab row);
 *           MEH-4467 (one bar tab for all four).
 */

// Tab order, first to last. A second copy of ListingHubTabs' HUB_TABS order,
// kept here so this module stays a pure function with no component import;
// `__tests__/HubLanding.test.js` pins the two to each other.
//
// MEH-3125: the four routes are TWO groups in the tab row, events +
// experiences and group buys + rescue bags.
export const HUB_GROUPS = Object.freeze({ whatsOn: "whatsOn", opportunities: "opportunities" });
export const HUB_LANDING_ORDER = Object.freeze([
  { gate: "events", href: "/events", group: HUB_GROUPS.whatsOn },
  { gate: "experiences", href: "/experiences", group: HUB_GROUPS.whatsOn },
  { gate: "groupBuys", href: "/group-buys", group: HUB_GROUPS.opportunities },
  { gate: "rescue", href: "/rescue", group: HUB_GROUPS.opportunities },
]);

/**
 * The first page that has something to show: group buys and surprise bags
 * before events and experiences, as the tab's own word says. When no gate is
 * open it is /experiences: that gate alone waits for three
 * (EXPERIENCES_NAV_THRESHOLD), so one or two can still be there.
 *
 * @param {{events?: boolean, experiences?: boolean, groupBuys?: boolean, rescue?: boolean}} supply
 * @returns {string}
 */
export function opportunitiesHref(supply) {
  const own = HUB_LANDING_ORDER.filter(({ group }) => group === HUB_GROUPS.opportunities);
  const others = HUB_LANDING_ORDER.filter(({ group }) => group !== HUB_GROUPS.opportunities);
  return ([...own, ...others].find(({ gate }) => supply[/** @type {keyof typeof supply} */ (gate)]) ?? HUB_LANDING_ORDER[1]).href;
}

/** The group a hub tab value belongs to, or null for a value outside the hub. */
export function hubGroupOf(gate) {
  return HUB_LANDING_ORDER.find((entry) => entry.gate === gate)?.group ?? null;
}

/**
 * True on any of the four hub routes and their sub-routes. Segment boundary,
 * not a bare prefix: `/eventsx` is a business slug, not the hub (the MEH-1971
 * lesson in Header.jsx).
 *
 * @param {string|null|undefined} pathname locale-stripped pathname
 * @returns {boolean}
 */
export function isHubPath(pathname) {
  if (!pathname) return false;
  return HUB_LANDING_ORDER.some(({ href }) => pathname === href || pathname.startsWith(`${href}/`));
}
