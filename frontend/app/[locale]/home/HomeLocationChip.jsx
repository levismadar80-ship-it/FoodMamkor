// @ts-check
/**
 * Module:   HomeLocationChip
 * Purpose:  The home page's location question as ONE segment at the start
 *           of the search (Sapir 13/12, option א): it says where the list is
 *           («קרוב אליי» / «משלוח לחיפה»), or asks «איפה אתם?», and opens
 *           the site's one location window, LocationModal («מאיפה נתחיל?»,
 *           Sapir 14/12: «זה כבר קיים, למה ליצור כפילויות»). The hero's search and, once it scrolls
 *           away, the header's search both carry it.
 * Touches:  nothing itself. The window runs the page's handlers, unchanged
 *           (use-home-page).
 * Does NOT: clear a location (the ActiveFilterChip under the filter row does)
 *           or keep state beyond the window being open.
 * Related:  components/LocationModal.jsx,
 *           HomeHero.jsx and components/Header.jsx (where it is drawn),
 *           lib/home-location-store.js (how the header gets it).
 * History:  Sapir 13/12 decision cards: the location row under the hero
 *           moves into the search (Airbnb, Wolt), no new copy.
 */
"use client";

import { CaretDown, Crosshair, MapPin, Truck } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { createPortal } from "react-dom";
import LocationModal from "@/components/LocationModal";
import Pressable from "@/components/ui/Pressable";
import { homeLocationLabel } from "@/lib/home-location-store";

// A segment at the START of a search pill (Airbnb's «Where»): no border of
// its own, a divider toward the field, lit text while a location is in use.
// 44px tall (a tap target on its own); a long city name truncates.
const SEGMENT = "inline-flex min-w-0 max-w-[60%] items-center gap-1 whitespace-nowrap ps-3 pe-2.5 min-h-11 rounded-s-full border-e border-border text-sm transition hover:bg-green-50 focus-ring";
const IDLE = "text-text font-medium";
const ACTIVE = "text-primary font-semibold";

const ICONS = { searching: Crosshair, near_me: Crosshair, city_set: Truck, label: MapPin };
// In the phone header's search sheet the chip stands on its own line under
// the field (Sapir 14/12, Airbnb's collapsed search): a bordered pill.
const ROW = "inline-flex min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap px-4 min-h-11 rounded-full border border-border bg-surface text-sm transition hover:border-primary focus-ring";

/**
 * @param {{
 *   geoLoading?: boolean,
 *   geoActive?: boolean,
 *   cityActive?: string | null | false,
 *   userCity?: string | null,
 *   onNearMe: (opts?: { inPlace?: boolean }) => Promise<"ok" | "denied" | "failed"> | void,
 *   onCity: () => void,
 *   onPickCity: () => void,
 *   onSelectCity: (city: string) => void,
 *   look?: "segment" | "row",
 * }} props
 */
export default function HomeLocationChip({ look = "segment", ...props }) {
  const t = useTranslations("home.location");
  const [open, setOpen] = useState(false);
  const { key, values } = homeLocationLabel(props);
  const Icon = ICONS[key];
  const active = Boolean(props.geoActive || props.cityActive);
  const saved = props.cityActive || props.userCity;
  return (
    <>
      <Pressable
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="home-location-chip"
        data-active={active ? "" : undefined}
        className={`${look === "row" ? ROW : SEGMENT} ${active ? ACTIVE : IDLE}`}
      >
        <Icon size={16} weight="bold" aria-hidden="true" />
        <span className="truncate min-w-0">{t(key, values)}</span>
        <CaretDown size={12} weight="bold" aria-hidden="true" />
      </Pressable>
      {/* Mounted only while open, so its city list is not fetched on load.
          Portalled to <body>: the chip also lives in the header's search
          sheet, and a fixed overlay inside it would be trapped under it
          (rtl.md «Modal overlays are portalled»). */}
      {open &&
        createPortal(
          <LocationModal
            open
            onClose={() => setOpen(false)}
            onSelectCity={props.onSelectCity}
            onNearMe={props.onNearMe}
            savedCity={saved ? { city: String(saved), label: t("city_set", { city: String(saved) }) } : null}
          />,
          document.body,
        )}
    </>
  );
}
