// @ts-check
"use client";
/**
 * Module:   SavedCityOffer
 * Purpose:  The city of an earlier visit, offered as «חיפה?» wherever a page
 *           shows its empty city button; one tap applies it (MEH-3080, Sapir
 *           23/12). Shared by the search bar (DiscoverySearchBar) and the
 *           desktop city row (DiscoveryEntryRow), so both widths offer the
 *           same thing in the same way.
 * Does NOT: apply a city by itself, or read storage: the page passes the saved
 *           city and what a tap does (MEH-3857: offered, never filled in).
 * Related:  lib/use-user-city.js · lib/prehydration-flags-inline.js ·
 *           app/globals.css (data-saved-city)
 */
import { useEffect, useState } from "react";
import { useHydrated } from "@/lib/use-client-store";

/** @typedef {{ city: string | null, ready: boolean, onPick: (city: string) => void }} SavedCity */

/**
 * What a page passes as `savedCity`. Call it after the code that reads the
 * page's own city from the URL: `ready` is set in a mount effect, so it commits
 * together with that read and the offer never flashes over a chosen city.
 * @param {string | null} city @param {(city: string) => void} onPick
 * @returns {SavedCity}
 */
export function useSavedCityOffer(city, onPick) {
  const [ready, setReady] = useState(useHydrated());
  // eslint-disable-next-line react-hooks/set-state-in-effect -- must commit with the page's own mount effect
  useEffect(() => { setReady(true); }, []);
  return { city, ready, onPick };
}

/** @param {SavedCity | undefined} savedCity @param {unknown} chosen a place the page already has */
export function savedCityOffer(savedCity, chosen) {
  if (chosen || !savedCity) return { offered: null, pending: false };
  return { offered: savedCity.ready ? savedCity.city : null, pending: !savedCity.ready };
}

/**
 * The button's text. While `pending` (server HTML, hydration) it holds the
 * empty label, and for a visitor with a saved city globals.css hides it and
 * draws the offer from the first frame. The name and the «?» are the two
 * pseudo-elements of ONE element (data-saved-city-slot): the HTML arrives in
 * pieces, and with an element each, a piece that ended between them painted
 * «חיפה» with no mark, as if it were chosen (MEH-4467). The «?» sits outside
 * the cut name: a long city keeps the mark that says «offered, not chosen».
 * `pointer-events-none`: these spans are swapped when `pending` ends. A mouse
 * press on one of them at that moment was lost, because a browser sends no
 * click when the pressed element is gone. The press belongs to the button,
 * which stays (e2e/flows/86-press-while-loading.spec.ts).
 * `maxWidth` (a CSS width) caps the offered name where a long one would push
 * out what stands beside it. `twoLines` lets a chosen long city wrap to a
 * second line, as the search bar does, instead of being cut.
 * @param {{ place: import("react").ReactNode, offered: string | null, pending: boolean, maxWidth?: string, twoLines?: boolean }} props
 */
export default function SavedCityPlace({ place, offered, pending, maxWidth = "100%", twoLines = false }) {
  const slotStyle = /** @type {import("react").CSSProperties} */ ({ "--saved-city-max": maxWidth });
  return (
    <span className="pointer-events-none flex min-w-0 items-center"
      data-saved-city-slot={pending ? "" : undefined} style={pending ? slotStyle : undefined}>
      <span className={twoLines ? "min-w-0 text-start leading-tight line-clamp-2" : "min-w-0 truncate"} data-saved-city-off={pending ? "" : undefined}>
        {offered ? <span className="inline-block truncate align-bottom" style={{ maxWidth }}>{offered}</span> : place}
      </span>
      {offered && <span className="shrink-0">?</span>}
    </span>
  );
}
