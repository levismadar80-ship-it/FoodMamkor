// @ts-check
"use client";

/**
 * Module:   nav-supply-context
 * Purpose:  MEH-4060 — carry the server's answer to "does this hub have
 *           anything to show?" down to the nav gate hooks, so the Header, the
 *           BottomNav, the Footer and the hub tab row draw their conditional
 *           links in the server HTML and in the first client frame. Before it,
 *           each hook started hidden and asked the API from the browser; on a
 *           slow phone the link landed 6-7 s after the page (prod, 30/11).
 *           The server's answer is the FIRST frame, not the last word: each
 *           hook still reads for itself (session cache, then one request), so
 *           an answer rendered into a page an hour or a day ago is corrected
 *           in the browser. When the two agree, which is almost always,
 *           nothing moves.
 * Does NOT: fetch, cache or decide a threshold (lib/nav-supply-rules.js), and
 *           holds nothing personal: the four answers are the same for every
 *           visitor, which is why the server may render them into a cached page.
 * Related:  app/[locale]/layout.js (the provider), lib/listing-supply.js
 *           getNavSupply (the read), the three lib/use-*-nav-gate.js hooks.
 * History:  MEH-4060 (creation).
 */

import { createContext, useContext } from "react";

import { NAV_SUPPLY_UNKNOWN } from "@/lib/nav-supply-rules";

/** @typedef {import("@/lib/nav-supply-rules").NavSupply} NavSupply */

const NavSupplyContext = createContext(/** @type {NavSupply} */ (NAV_SUPPLY_UNKNOWN));

/** @param {{ supply: NavSupply, children: import("react").ReactNode }} props */
export function NavSupplyProvider({ supply, children }) {
  return <NavSupplyContext.Provider value={supply}>{children}</NavSupplyContext.Provider>;
}

/**
 * @param {keyof NavSupply} gate
 * @returns {boolean | null} the server's answer, or null when it had none (or
 * no provider is mounted, as in a unit test of one nav component).
 */
export function useServerNavSupply(gate) {
  return useContext(NavSupplyContext)[gate] ?? null;
}

/**
 * The state a gate hook starts from.
 * @param {boolean | null} server
 * @returns {{ visible: boolean, settled: boolean }}
 */
export function initialGateState(server) {
  return server === null ? { visible: false, settled: false } : { visible: server, settled: true };
}

/**
 * A state updater that settles a gate on `visible`, and hands back the SAME
 * object when nothing changes — the browser's own read usually agrees with
 * the server's answer, and an equal new object would re-render the Header,
 * the BottomNav and the Footer for nothing.
 * @param {boolean} visible
 * @returns {(prev: { visible: boolean, settled: boolean }) => { visible: boolean, settled: boolean }}
 */
export function settleTo(visible) {
  return (prev) => (prev.settled && prev.visible === visible ? prev : { visible, settled: true });
}
