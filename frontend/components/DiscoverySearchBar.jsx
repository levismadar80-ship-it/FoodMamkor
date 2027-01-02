// @ts-check
/** Purpose: The search bar, city · search · filter in one pill: every discovery page at every width (Header.jsx; HomeHero on home). */
"use client";

import { CaretDown, MagnifyingGlass, MapPin } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import DiscoveryFilterButton from "@/components/DiscoveryFilterButton";
import FloatingShape, { FLOATING_ICON } from "@/components/ui/FloatingShadow";
import { surfaceLook } from "@/components/ui/surface-look";
import Pressable from "@/components/ui/Pressable";

// One width for every city, so the magnifier after it stays where it is when the
// city changes (Sapir 28/12). No line between them on a phone (Sapir
// 28/12: «הקו קצת מפריע לי»): a small arrow after the city says that it opens a list
// (she tried a dot there and asked for the arrow). Under 375px a name over 9 letters
// takes the arrow's room, so it is not cut.
// After it: 91px for «Search», or 46px for the magnifier alone (320px), and 44px for the
// filter, kept also on a page without one so the search starts in one place everywhere.
const PHONE_CITY_CLASS = "w-[max(min(7rem,calc(100%-135px)),min(5.875rem,calc(100%-90px)))] ps-2";
// Smaller words before a second line: «תל אביב-יפו» stays on one line under 390px,
// and «מודיעין-מכבים-רעות» is whole in two.
const cityTextSize = (/** @type {string} */ place) =>
  place.length > 14 ? " text-compact" : place.length > 9 ? " max-[389px]:text-compact" : "";
const WIDE_CITY_LINE = "relative after:absolute after:end-0 after:inset-y-2.5 after:w-px after:bg-border";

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
 * part leaves 94px for the other two: the filter (44) and an icon-only
 * search (50).
 *
 * MEH-4778: words that have no room are left out whole, never cut to «ח…».
 * The search part measures itself (a container query): under 4rem («חיפוש»
 * plus the magnifier, with room to spare) it shows the magnifier alone, a
 * wide bar whose sentence does not fit says «חיפוש» (WordsThatFit), and
 * the words stay in its aria-label. That is a 320px screen, large text, or a
 * long city name. The rem follows the text size. A long city name itself takes
 * a second line.
 *
 * Sapir 28/12: on a phone the bar has the look of the bottom bar: white, its soft
 * shadow, no border, quiet icons. The magnifier stands right beside its word,
 * and the word is the size of the city. An earlier city is no longer offered in
 * the button («חיפה?» pushed «חיפוש» out at 375px and read as a chosen place):
 * it says «בחרו עיר», and that city comes first in the window it opens.
 */
const COMPACT_SEARCH_CLASS =
  "group min-w-0 items-center gap-[6px] min-h-touch rounded-full " +
  "pe-1 focus-ring text-fg-muted [container:search-pill/inline-size]";
// More room after the city (Sapir 28/12: «עוד טיפה רווח»), out of the free room after
// «חיפוש». «Search» is longer, so in English only from 390px.
const AFTER_CITY = "ps-[8px] rtl:min-[360px]:ps-[16px] ltr:min-[390px]:ps-[16px]";
const WORDS_IF_ROOM = "[@container_search-pill_(max-width:4rem)]:hidden";
const ICON_ALONE = "[@container_search-pill_(max-width:4rem)]:mx-auto";

const WIDE_SEARCH_CLASS =
  "min-w-0 items-center justify-between gap-3 rounded-full ps-4 pe-1 focus-ring text-fg";

// Below lg this bar is no wider than a phone's, so the search is drawn as there.
const NARROW_BELOW_LG = "max-lg:justify-start max-lg:gap-[6px] max-lg:ps-[12px] max-lg:pe-[10px] max-lg:[container:search-pill/inline-size]";

/**
 * @param {{
 *   className?: string, showLocation?: boolean, locationTestId: string,
 *   locationLabel?: string | null, locationAriaName: string, onLocation: () => void,
 *   searchTestId: string, searchLabel: string, searchAriaLabel?: string,
 *   searchContext?: string, onSearch: (target: HTMLElement) => void,
 *   toolbar?: any, reserveFilter?: boolean, filterTestId?: string,
 *   wide?: boolean, shortSearchLabel?: string, twoLineLabel?: boolean,
 * }} props
 * shortSearchLabel: below lg, where the header has the assistant too, the search is the phone's, with this word.
 * twoLineLabel: the phone's words are a sentence, not «חיפוש» (the owner's
 *   «מה תרצו לעשות?»): where one line has no room they go on to a second,
 *   whole, instead of being cut (spec 78 at 320px, spec 98 in English).
 * Both buttons carry data-replay-tap: a tap before React runs is kept
 * (lib/prehydration-tap-inline.js), so neither is disabled until then.
 */
export default function DiscoverySearchBar({
  className = "", showLocation = true, locationTestId, locationLabel, locationAriaName, onLocation,
  searchTestId, searchLabel, searchAriaLabel, searchContext, onSearch,
  toolbar, reserveFilter = false, filterTestId, wide = false, shortSearchLabel, twoLineLabel = false,
}) {
  const t = useTranslations();
  // One empty label on every page and both widths (review 15/12: the phone
  // said «עיר», the desktop row «בחרו עיר»). Callers pass the city, «קרוב
  // אליי», or nothing; the empty state is decided here only.
  const empty = t("home.location.choose_locality");
  const place = locationLabel || empty;
  // The phone's city column has one width (above), and «Choose a town» took two
  // lines in it on every phone, so there it reads «Town»; the button's name stays
  // whole. Hebrew is short in both.
  const short = t("home.location.choose_locality_short");
  const shownPlace = locationLabel || wide ? place : short;
  const Box = wide ? "div" : FloatingShape;
  const placeName = place === locationAriaName ? place : `${locationAriaName} · ${place}`;
  return (
    <Box className={`flex min-w-0 items-center ${wide ? `${surfaceLook("white", "round")} h-12` : "h-11"} ${className}`}
      data-mobile-discovery-cluster="">
      {showLocation && (
        <Pressable type="button" data-replay-tap="" aria-haspopup="dialog" data-testid={locationTestId}
          aria-label={placeName}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            onLocation();
          }}
          className={`focus-ring flex h-11 min-w-[min(4.875rem,24vw)] shrink-0 items-center gap-1 font-semibold text-primary text-sm ${wide ? `${WIDE_CITY_LINE} max-w-[min(9.5rem,38vw,calc(100%-94px))] ps-4 pe-3` : PHONE_CITY_CLASS}`}>
          <MapPin size={16} aria-hidden="true" className="shrink-0" />
          {/* A long city left «חיפוש» beside it one letter on a phone. */}
          {/* pointer-events-none: a press belongs to the button, which stays,
              whatever words are swapped under it while the page loads. */}
          <span className={`pointer-events-none min-w-0 text-start leading-tight line-clamp-2${wide ? "" : cityTextSize(place)}`}>{shownPlace}</span>
          {!wide && <CaretDown size={12} weight="bold" aria-hidden="true" data-testid="city-arrow" className={`pointer-events-none -me-1.5 shrink-0${place.length > 9 ? " max-[374px]:hidden" : ""}`} />}
        </Pressable>
      )}
      <Pressable
        data-replay-tap=""
        onClick={(event) => onSearch(event.currentTarget)}
        aria-label={searchAriaLabel || undefined}
        aria-haspopup="dialog"
        className={`flex h-11 flex-1 ${wide ? `${WIDE_SEARCH_CLASS} ${shortSearchLabel ? NARROW_BELOW_LG : ""}` : `${COMPACT_SEARCH_CLASS} ${showLocation ? AFTER_CITY : "ps-[8px]"}`}`}
        data-testid={searchTestId}
      >
        {wide && shortSearchLabel ? <>
          <span className="contents lg:hidden"><SearchPillContent label={shortSearchLabel} quiet /></span>
          <span className="contents max-lg:hidden"><SearchPillContent label={searchLabel} shortLabel={t("nav.search_label")} iconEnd /></span>
        </> : <SearchPillContent label={searchLabel} shortLabel={t("nav.search_label")} quiet={!wide} iconEnd={wide} context={searchContext}
          twoLines={twoLineLabel && !searchContext} />}
      </Pressable>
      <DiscoveryFilterButton toolbar={toolbar} embedded reserve={reserveFilter} testId={filterTestId} label={wide ? t("filters.button") : ""} />
    </Box>
  );
}

/**
 * The sentence, or the short word where the sentence has no room: never «חפשו מ…».
 * One line high. A sentence that does not fit wraps to a second line, which is
 * clipped, and uncovers the word that stands behind it (`grow`: a word shorter
 * than it, «עוגה», covers it too). No width is written
 * here, so it holds in every language and text size.
 * @param {{ long: string, short: string }} props
 */
function WordsThatFit({ long, short }) {
  return (
    <span className="flex h-6 min-w-0 flex-1 flex-wrap overflow-clip text-start text-base leading-6 font-medium text-fg-muted">
      <span aria-hidden="true" data-short={short} className="w-0 whitespace-nowrap before:content-[attr(data-short)]" />
      <span className="relative grow whitespace-nowrap bg-surface">{long}</span>
    </span>
  );
}

/** @param {{ label: string, shortLabel?: string, labelClassName?: string, iconEnd?: boolean, quiet?: boolean, context?: string, twoLines?: boolean }} props
 * shortLabel: what the desktop field says when `label` has no room.
 * twoLines: the phone's words may take a second line (two lines of
 * leading-tight fit the 44px pill); a scope line under them keeps them to one. */
export function SearchPillContent({ label, shortLabel = "", labelClassName = "", iconEnd = false, quiet = false, context = "", twoLines = false }) {
  if (quiet) return <>
    <MagnifyingGlass size={20} className={`shrink-0 ${FLOATING_ICON} ${ICON_ALONE}`} aria-hidden="true" />
    <span className={`min-w-0 text-start leading-tight ${WORDS_IF_ROOM}`}>
      <span data-two-lines={twoLines ? "" : undefined} className={`block ${twoLines ? "text-balance " : "truncate "}text-sm font-medium`}>{label}</span>
      {context && <span className="block truncate text-xs text-fg-muted" data-testid="header-discovery-scope">{context}</span>}
    </span>
  </>;
  const icon = (
    <span
      className={`${surfaceLook("solid", "round")} shrink-0 flex items-center justify-center ${iconEnd ? "w-9 h-9" : "w-8 h-8"}`}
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
        {shortLabel ? <WordsThatFit long={label} short={shortLabel} />
          : <span className={`truncate text-base font-medium text-fg-muted ${labelClassName}`}>{label}</span>}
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
