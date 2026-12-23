// @ts-check
/** Purpose: The search bar, city · search · filter in one pill: every discovery page on a phone, and home at every width. */
"use client";

import { MagnifyingGlass, MapPin } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import DiscoveryFilterButton from "@/components/DiscoveryFilterButton";
import Pressable from "@/components/ui/Pressable";

/**
 * The search bar: city · search · filter, in one pill (MEH-3080).
 *
 * ONE component on every page (Sapir 15/12, «למה יש 2 בכלל?»). The header
 * renders it on every discovery page; on home, HomeHero renders it under the
 * title in a sticky slot, so the same bar rises with the page and docks into
 * the top row (the iOS search-in-navigation-bar pattern, Airbnb's docking
 * search). Before this, home had a second, bigger search built separately,
 * and the header's copy stayed hidden until it scrolled away.
 *
 * `wide` (Sapir 22/12): home on a tablet and a desktop. The same three parts in
 * the same order, 48px high, the search field drawn as the header's desktop
 * search. Until then the desktop had a search alone, and city and filter in a
 * row of their own under it.
 *
 * At 200% text (MEH-2522) rem widths double: the city part is capped in vw
 * and the filter keeps a 44px box in px, so the bar fits 375px. The search
 * part's own padding and gap are in px for the same reason: in rem they
 * doubled to 72px and pushed the filter 4px off a 375px screen. The city
 * part leaves 104px for the other two: the filter (44) and an icon-only
 * search (60).
 *
 * MEH-4778: words that have no room are left out whole, never cut to «ח…».
 * The search part measures itself (a container query): under 4.8rem («חיפוש»
 * plus the magnifier, with room to spare) it shows the magnifier alone and
 * the words stay in its aria-label. That is a 320px screen, large text, or a
 * long city name. The rem follows the text size. A long city name itself takes
 * a second line.
 */
const COMPACT_SEARCH_CLASS =
  "min-w-0 items-center justify-between gap-[6px] min-h-11 rounded-full " +
  "ps-[12px] pe-[10px] focus-ring text-text [container:search-pill/inline-size]";
const WORDS_IF_ROOM = "[@container_search-pill_(max-width:4.8rem)]:hidden";
const ICON_ALONE = "[@container_search-pill_(max-width:4.8rem)]:mx-auto";

const WIDE_SEARCH_CLASS =
  "min-w-0 items-center justify-between gap-3 rounded-full ps-4 pe-1 focus-ring text-fg";

/**
 * @param {{
 *   className?: string, showLocation?: boolean, locationTestId: string,
 *   locationLabel?: string | null, locationAriaName: string, onLocation: () => void,
 *   searchTestId: string, searchLabel: string, searchAriaLabel?: string,
 *   searchContext?: string, onSearch: (target: HTMLElement) => void,
 *   toolbar?: any, reserveFilter?: boolean, filterTestId?: string,
 *   searchDisabled?: boolean, wide?: boolean,
 *   savedCity?: { city: string | null, ready: boolean, onPick: (city: string) => void },
 * }} props
 * savedCity: the city of an earlier visit, offered as «חיפה?» while no place is
 *   chosen; one tap applies it. Until `ready` (hydration) the server HTML holds
 *   both texts and globals.css shows the right one from the first frame
 *   (--saved-city, lib/prehydration-flags-inline.js), so nothing changes later.
 */
export default function DiscoverySearchBar({
  className = "", showLocation = true, locationTestId, locationLabel, locationAriaName, onLocation,
  searchTestId, searchLabel, searchAriaLabel, searchContext, onSearch,
  toolbar, reserveFilter = false, filterTestId, searchDisabled = false, wide = false, savedCity,
}) {
  const t = useTranslations();
  // One empty label on every page and both widths (review 15/12: the phone
  // said «עיר», the desktop row «בחרו עיר»). Callers pass the city, «קרוב
  // אליי», or nothing; the empty state is decided here only.
  const empty = t("home.location.choose_locality");
  const offered = !locationLabel && savedCity?.ready ? savedCity.city : null;
  const place = locationLabel || offered || empty;
  const beforeReady = !locationLabel && savedCity && !savedCity.ready;
  const placeName = place === locationAriaName ? place : `${locationAriaName} · ${place}`;
  return (
    <div className={`flex min-w-0 items-center ${wide ? "h-12" : "h-11"} rounded-full border border-border bg-surface ${className}`}
      data-mobile-discovery-cluster="">
      {showLocation && (
        <Pressable type="button" aria-haspopup={offered ? undefined : "dialog"} data-testid={locationTestId}
          aria-label={offered ? t("modals.location.use_saved_city", { city: offered }) : placeName}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            if (offered) savedCity?.onPick(offered);
            else onLocation();
          }}
          className={`focus-ring flex h-11 min-w-[min(4.875rem,24vw)] max-w-[min(9.5rem,38vw,calc(100%-104px))] shrink-0 items-center gap-1 border-e border-border font-semibold text-primary ${wide ? "ps-4 pe-3 text-sm" : "ps-2 pe-1.5 text-xs"}`}>
          <MapPin size={16} aria-hidden="true" className="shrink-0" />
          <span className="min-w-0 text-start leading-tight line-clamp-2">
            {beforeReady ? <><span data-saved-city-off="">{empty}</span><span data-saved-city-on="name" /></> : place}
          </span>
          {/* Outside the truncated name: a long city keeps the mark that says
              «offered, not chosen». -ms-1 takes back the button's gap. */}
          {(offered || beforeReady) && <span className="-ms-1 shrink-0" data-saved-city-on={offered ? undefined : "mark"}>?</span>}
        </Pressable>
      )}
      <Pressable
        onClick={(event) => onSearch(event.currentTarget)}
        aria-label={searchAriaLabel || undefined}
        aria-haspopup="dialog"
        className={`flex h-11 flex-1 ${wide ? WIDE_SEARCH_CLASS : COMPACT_SEARCH_CLASS}`}
        data-testid={searchTestId}
        // MEH-4710: the server draws the button before its handler exists;
        // a tap then would do nothing, so it stays disabled until hydration.
        disabled={searchDisabled}
      >
        <SearchPillContent label={searchLabel} quiet={!wide} iconEnd={wide} context={searchContext} />
      </Pressable>
      <DiscoveryFilterButton toolbar={toolbar} embedded reserve={reserveFilter} testId={filterTestId}
        label={wide ? t("filters.button") : ""} />
    </div>
  );
}

/** @param {{ label: string, labelClassName?: string, iconEnd?: boolean, quiet?: boolean, context?: string }} props */
export function SearchPillContent({ label, labelClassName = "", iconEnd = false, quiet = false, context = "" }) {
  if (quiet) return <>
    <span className={`min-w-0 text-start leading-tight ${WORDS_IF_ROOM}`}>
      <span className="block truncate text-base font-medium">{label}</span>
      {context && <span className="block truncate text-xs text-fg-muted" data-testid="header-discovery-scope">{context}</span>}
    </span>
    <MagnifyingGlass size={20} className={`shrink-0 text-primary ${ICON_ALONE}`} aria-hidden="true" />
  </>;
  const icon = (
    <span
      className={`shrink-0 flex items-center justify-center rounded-full bg-action-primary text-white ${iconEnd ? "w-9 h-9" : "w-8 h-8"}`}
      aria-hidden="true"
    >
      <MagnifyingGlass size={18} weight="bold" />
    </span>
  );
  // MEH-3080: the desktop field reads like a text box (label at the start,
  // quiet), with the green magnifier at its end; the phone pill keeps its
  // icon-first, bold label.
  if (iconEnd) {
    return (
      <>
        <span className={`truncate text-base font-medium text-fg-muted ${labelClassName}`}>{label}</span>
        {icon}
      </>
    );
  }
  return (
    <>
      {icon}
      <span className={`truncate text-base font-semibold ${labelClassName}`}>{label}</span>
    </>
  );
}
