// @ts-check
/**
 * Module:   HomeLocationChip
 * Purpose:  The home page's location question as ONE segment at the start
 *           of the search (Sapir 13/12, option א): it says where the list is
 *           («קרוב אליי» / «משלוח לחיפה»), or asks «איפה אתם?», and opens
 *           HomeLocationSheet (Sapir 14/12: one screen, not two buttons at
 *           the bottom). The hero's search and, once it scrolls
 *           away, the header's search both carry it.
 * Touches:  nothing itself. The sheet runs the page's handlers, unchanged
 *           (use-home-page).
 * Does NOT: clear a location (the ActiveFilterChip under the filter row does)
 *           or keep state beyond the sheet being open.
 * Related:  HomeLocationSheet.jsx,
 *           HomeHero.jsx and components/Header.jsx (where it is drawn),
 *           lib/home-location-store.js (how the header gets it).
 * History:  Sapir 13/12 decision cards: the location row under the hero
 *           moves into the search (Airbnb, Wolt), no new copy.
 */
"use client";

import { CaretDown, Crosshair, MapPin, Truck } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import Pressable from "@/components/ui/Pressable";
import HomeLocationSheet from "./HomeLocationSheet";

// A segment at the START of a search pill (Airbnb's «Where»): no border of
// its own, a divider toward the field, lit text while a location is in use.
// 44px tall (a tap target on its own); a long city name truncates.
const SEGMENT = "inline-flex min-w-0 max-w-[60%] items-center gap-1 whitespace-nowrap ps-3 pe-2.5 min-h-11 rounded-s-full border-e border-border text-sm transition hover:bg-green-50 focus-ring";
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
 *   onSelectCity: (city: string) => void,
 * }} props
 */
export default function HomeLocationChip(props) {
  const t = useTranslations("home.location");
  const [open, setOpen] = useState(false);
  const { key, values, Icon } = chipLabel(props);
  const active = Boolean(props.geoActive || props.cityActive);
  return (
    <>
      <Pressable
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="home-location-chip"
        data-active={active ? "" : undefined}
        className={`${SEGMENT} ${active ? ACTIVE : IDLE}`}
      >
        <Icon size={16} weight="bold" aria-hidden="true" />
        <span className="truncate min-w-0">{t(key, values)}</span>
        <CaretDown size={12} weight="bold" aria-hidden="true" />
      </Pressable>
      {/* Mounted only while open, so its city list is not fetched on load. */}
      {open && <HomeLocationSheet open onClose={() => setOpen(false)} {...props} />}
    </>
  );
}
