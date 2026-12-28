// @ts-check
"use client";

/**
 * Module:   PlaceNamesProvider
 * Purpose:  Hand the English town names from the server layout to every client
 *           component (useCityLabel).
 * Does NOT: import data/place-names-en.json. A client import puts the list in
 *           the layout's script, which /he loads too (measured 23/12: +21 KB
 *           compressed on every page). The layout passes it as a prop on /en
 *           and null on /he.
 * Related:  lib/place-names-context.js, lib/city-label-server.js.
 * History:  MEH-4467 (creation).
 */

import { PlaceNamesContext } from "@/lib/place-names-context";

/** @param {{ names: import("@/lib/city-label").PlaceNames, children: import("react").ReactNode }} props */
export default function PlaceNamesProvider({ names, children }) {
  return <PlaceNamesContext.Provider value={names}>{children}</PlaceNamesContext.Provider>;
}
