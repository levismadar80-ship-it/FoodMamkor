// @ts-check
"use client";
/**
 * Module:   use-main-links
 * Purpose:  The site's main links («גלו», «מפה», «הזדמנויות»): their name, icon,
 *           address and whether the page is open. One answer for the phone's
 *           bottom bar and the computer's header, so a change to one is a change
 *           to both (Sapir 02/01/2027: the map was on a computer twice).
 * Does NOT: decide the look; each bar keeps its own.
 * Depends:  lib/nav-registry.js (which links exist), lib/card-view.js (over a
 *           list, «מפה» opens that list's own map), lib/use-opportunities-tab.js
 *           (whether «הזדמנויות» joined), lib/hub-landing.js (where it leads).
 * Used by:  components/BottomNav.jsx, components/HeaderPageLinks.jsx.
 * History:  MEH-4821 (creation).
 */
import { House, MapTrifold, Tag } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useListMap } from "@/lib/card-view";
import { isHubPath, opportunitiesHref } from "@/lib/hub-landing";
import { orderedForSurface } from "@/lib/nav-registry";
import { useEventsNavGate } from "@/lib/use-events-nav-gate";
import { useExperiencesNavGate } from "@/lib/use-experiences-nav-gate";
import { useHubNavGate } from "@/lib/use-hub-nav-gate";
import { useOpportunitiesTab } from "@/lib/use-opportunities-tab";

// One order for both bars. «הזדמנויות» joins after the map, once, and stays.
const MAIN_LINKS = Object.freeze(["home", "map", "opportunities"]);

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
 * @param {{ user: { role?: string } | null | undefined, pathname: string | null }} page
 */
export function useMainLinks(surface, { user, pathname }) {
  const t = useTranslations();
  const listMap = useListMap();
  const path = pathname || "/";
  const joined = useOpportunitiesTab();
  // Where «הזדמנויות» leads: the first of its pages with something to show. Each
  // hook shares its one request with the Footer and starts from the answer the
  // server rendered (MEH-4060). None of them decides whether the link is there.
  const hub = opportunitiesHref({
    events: useEventsNavGate(),
    experiences: useExperiencesNavGate(),
    groupBuys: useHubNavGate("groupBuys"),
    rescue: useHubNavGate("rescue"),
  });
  /** @type {Record<string, { href: string, active: boolean }>} */
  const places = {
    home: { href: "/", active: path === "/" },
    map: { href: listMap || "/map", active: path.startsWith("/map") },
    opportunities: { href: hub, active: isHubPath(path) },
  };
  return orderedForSurface(surface, { signedIn: !!user, role: user?.role ?? null }, MAIN_LINKS)
    .filter(({ item }) => item.id !== "opportunities" || joined)
    .map(({ item, surface: record }) => ({
      id: item.id,
      Icon: ICONS[item.id],
      label: t(record.labelKey),
      ...places[item.id],
    }));
}
