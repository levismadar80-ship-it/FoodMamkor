// @ts-check
/**
 * Module:   HomeLocationChip
 * Purpose:  The home page's location question as ONE segment at the start
 *           of the search (Sapir 13/12, option א): it says where the list is
 *           («קרוב אליי» / «משלוח לחיפה»), or asks «איפה אתם?», and opens the
 *           two existing choices. The hero's search and, once it scrolls
 *           away, the header's search both carry it.
 * Touches:  nothing itself. The choices are HomeLocationControl (inPanel), so
 *           the handlers are the page's, unchanged (use-home-page).
 * Does NOT: clear a location (the ActiveFilterChip under the filter row does)
 *           or keep state beyond the panel being open (ui/Popover owns that).
 * Related:  HomeLocationControl.jsx, components/ui/Popover.jsx (closeOnAction),
 *           HomeHero.jsx and components/Header.jsx (where it is drawn),
 *           lib/home-location-store.js (how the header gets it).
 * History:  Sapir 13/12 decision cards: the location row under the hero
 *           moves into the search (Airbnb, Wolt), no new copy.
 */
"use client";

import { CaretDown, Crosshair, MapPin, Truck } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import Popover from "@/components/ui/Popover";
import Pressable from "@/components/ui/Pressable";
import HomeLocationControl from "./HomeLocationControl";

// A segment at the START of a search pill (Airbnb's «Where»): no border of
// its own, a divider toward the field, lit text while a location is in use.
// 44px tall (a tap target on its own); a long city name truncates.
const SEGMENT = "inline-flex w-full min-w-0 items-center gap-1 whitespace-nowrap ps-3 pe-2.5 min-h-11 rounded-s-full border-e border-border text-sm transition hover:bg-green-50 focus-ring";
// The Popover wrapper is the flex item in the search row: it takes the 45%
// cap and may shrink (min-w-0) so a long city truncates instead of pushing
// the page wider than the screen (preview 13/12: 24px of overflow at 390).
const WRAP = "relative inline-flex min-w-0 max-w-[45%]";
const IDLE = "text-text font-medium";
const ACTIVE = "text-primary font-semibold";

/**
 * @param {{ geoLoading?: boolean, geoActive?: boolean, cityActive?: string | null | false }} p
 * @returns {{ key: string, values?: Record<string, string>, Icon: any }}
 */
function chipLabel({ geoLoading, geoActive, cityActive }) {
  if (geoLoading) return { key: "searching", Icon: Crosshair };
  if (geoActive) return { key: "near_me", Icon: Crosshair };
  if (cityActive) return { key: "city_set", values: { city: String(cityActive) }, Icon: Truck };
  return { key: "label", Icon: MapPin };
}

/**
 * @param {{
 *   geoLoading?: boolean,
 *   geoActive?: boolean,
 *   cityActive?: string | null | false,
 *   userCity?: string | null,
 *   onNearMe: () => void,
 *   onCity: () => void,
 *   onPickCity: () => void,
 * }} props
 */
export default function HomeLocationChip(props) {
  const t = useTranslations("home.location");
  // The whole key, so the scope test sees only the subtree the root ships.
  const tc = useTranslations();
  const { key, values, Icon } = chipLabel(props);
  const active = Boolean(props.geoActive || props.cityActive);
  const trigger = (
    <Pressable
      data-testid="home-location-chip"
      data-active={active ? "" : undefined}
      className={`${SEGMENT} ${active ? ACTIVE : IDLE}`}
    >
      <Icon size={16} weight="bold" aria-hidden="true" />
      <span className="truncate min-w-0">{t(key, values)}</span>
      <CaretDown size={12} weight="bold" aria-hidden="true" />
    </Pressable>
  );
  return (
    <Popover
      trigger={trigger}
      role="dialog"
      sheetOnMobile
      overlay
      closeOnAction
      closeLabel={tc("common.aria.close")}
      contentTestId="home-location-panel"
      wrapClassName={WRAP}
      contentClassName="w-64 p-3"
      sheetContentClassName="p-4"
    >
      <HomeLocationControl {...props} inPanel />
    </Popover>
  );
}
