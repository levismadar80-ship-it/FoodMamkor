// @ts-check
"use client";
/**
 * Module:   use-main-links
 * Purpose:  The site's main links («גלו», «מפה», «הזדמנויות»): their name, icon,
 *           address and whether the page is open. One answer for the phone's
 *           bottom bar and the computer's header, so a change to one is a change
 *           to both (Sapir 02/01/2027: the map was on a computer twice).
 * Does NOT: decide the look or the order; each bar keeps its own.
 * Depends:  lib/nav-registry.js (which links exist), lib/card-view.js (over a
 *           list, «מפה» opens that list's own map).
 * Used by:  components/BottomNav.jsx, components/HeaderPageLinks.jsx.
 * History:  MEH-4821 (creation).
 */
import { House, MapTrifold, Tag } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useListMap } from "@/lib/card-view";
import { orderedForSurface } from "@/lib/nav-registry";

/** @type {Record<string, import("@phosphor-icons/react").Icon>} */
const ICONS = {
  // A house, with the word «גלו»: the drawing says it is the home page, the
  // word says what is there.
  home: House,
  map: MapTrifold,
  opportunities: Tag,
};

/**
 * @param {"header" | "bottomNav"} surface
 * @param {{ order: readonly string[], user: { role?: string } | null | undefined, pathname: string | null }} page
 *   `order`: the ids to draw, in order.
 */
export function useMainLinks(surface, { order, user, pathname }) {
  const t = useTranslations();
  const listMap = useListMap();
  const path = pathname || "/";
  return orderedForSurface(surface, { signedIn: !!user, role: user?.role ?? null }, order).map(({ item, surface: record }) => ({
    id: item.id,
    href: (item.id === "map" && listMap) || item.href,
    Icon: ICONS[item.id],
    label: t(record.labelKey),
    active: item.href === "/" ? path === "/" : path.startsWith(item.href),
  }));
}
