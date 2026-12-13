// @ts-check
"use client";

import { Link } from "@/i18n/navigation";
import FadeInSection from "@/components/FadeInSection";
import { useRevealSkip } from "@/lib/route-memory";
import { ArrowLeft, Faders, Info, Leaf, MapPin } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
// MEH-3076: the category name follows the locale (category_names.<slug>).
import ProducerCard from "@/components/ProducerCard";
import ChipScrollRow from "@/components/ChipScrollRow";
import { useCategoryChips } from "@/lib/use-category-chips"; // MEH-3080
import { SkeletonProducerGrid } from "@/components/Skeleton";
import { Fragment, useMemo, useState } from "react";
import { HomeCategoryGrid } from "@/app/[locale]/home/HomeCategoryGrid";
import { categoryCounts, categoryTiles } from "@/lib/home-categories";
import { useScrolledPast } from "@/lib/use-scrolled-past";
import { ActiveFilterChip } from "@/app/[locale]/home/ActiveFilterChip";
// MEH-2173: the same grouped sheet /map and /producers mount. Its chip SET is
// a prop (MEH-1862), so no widening was needed for a third surface.
import FilterSheet from "@/components/FilterSheet";
import PromotedServiceChips from "@/components/PromotedServiceChips";
import { SERVICE_CHIP_KEYS } from "@/lib/map-chips";
import { chipsToQuery } from "@/lib/filter-url";
import { useChipCopy } from "@/lib/use-chip-copy";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-3748
// MEH-1825: the day row is shared with /producers — one definition in components/.
import { DeliveryDayRow } from "@/components/DeliveryDayRow";
import { keepFocusedChipClear } from "@/lib/keep-focused-chip-clear";
import { DELIVERY_DAYS } from "@/lib/delivery-days";
// MEH-2767: visibleAxisChips is the one chip gate home, /producers and /map
// share (it replaced MEH-1934's visibleGatedDietKeys + MEH-2131's open-now
// call here). CHIPS_CONFIG is shared with /producers, so a chip added there
// appears on this row automatically.
import {
  CHIPS_CONFIG,
  visibleAxisChips,
  withChipGroups,       // MEH-2173 — sheet group metadata
} from "@/lib/producer-filters";
import { useCatalogSnapshot } from "@/lib/use-catalog-snapshot";
import { homeUrlIsDefaultFeed } from "@/lib/use-home-page";
import { LOAD_MORE_CAP } from "@/lib/use-home-page";
import { HOME_FIRST_PAGE } from "@/lib/home-feed-budget"; // MEH-3080: the «show more» step
import Button from "@/components/ui/Button";
import SectionHeading from "@/components/ui/SectionHeading";
import ShowMore, { SHOW_MORE_BLOCK_CLASSES } from "@/components/ui/ShowMore";
import { useMountMoment } from "@/lib/use-client-store";
import Pressable from "@/components/ui/Pressable";

// 🔒 The axes the home row PROMOTES onto the surface; every other axis stays
// one tap away inside the FilterSheet. CHANGING THIS LIST IS A SAPIR DECISION,
// not a refactor.
//
// MEH-2598 (Sapir 29/10, decision card «אחיד, מאומת בסינון»): home, /producers
// and /map promote the SAME service trio — «משלוח · איסוף עצמי · קנייה במקום»,
// SERVICE_CHIP_KEYS in lib/map-chips.js — rendered by one component
// (components/PromotedServiceChips.jsx). It replaced MEH-2173's «מאומת» +
// «משלוח» pair; «מאומת» stays in the sheet.
const PROMOTED_KEYS = SERVICE_CHIP_KEYS;
/** MEH-3080: how many businesses come before the trust band (one lg row). */
const FIRST_ROW = 4;

/**
 * MEH-2198: the days a region-fallback producer delivers to the ACTIVE city,
 * read from the `delivery_areas` rows the list payload already carries
 * (MEH-902). No backend call — these rows are in the response already.
 *
 * Returns `null` when the producer has NO row for this city, and that is the
 * load-bearing distinction: `delivery_nationwide` is not resolvable
 * client-side (the XOR data model means a nationwide producer typically holds
 * ZERO delivery_areas rows), so a caption inferred for one would be an
 * unverifiable delivery promise — the MEH-1848 class. Omission over invention.
 * An empty array means the opposite: rows exist, but every `delivery_day` is
 * null, which is a real "by arrangement" answer.
 *
 * # REUSES: backend `_delivery_city_condition` (producer_listing.py:274)
 * compares `func.lower(DeliveryArea.city) == city.lower()`, so both sides are
 * lowercased here and NOT trimmed — matching the backend exactly rather than
 * being incidentally more permissive than the filter that produced this list.
 */
function deliveryDaysForCity(producer, city) {
  if (!city) return null;
  const target = city.toLowerCase();
  const rows = (producer?.delivery_areas || []).filter(
    (row) => typeof row?.city === "string" && row.city.toLowerCase() === target,
  );
  if (rows.length === 0) return null;
  // MEH-3484: a city delivered on several days carries them all.
  const days = [
    ...new Set(
      rows
        .flatMap((row) => (row?.delivery_days?.length ? row.delivery_days : [row?.delivery_day]))
        .filter(Boolean),
    ),
  ];
  // The SORT KEY is shared, not copied: DELIVERY_DAYS is imported from
  // lib/delivery-days.js, so a change to week order cannot make this and
  // DeliveryDayRow disagree. What is duplicated is only the two-term
  // comparator expression (DeliveryDayRow.jsx:20-21), which has nothing to
  // drift into. Note that file's own comment at :18-19 — sortByWeek is not in
  // a shared lib "because after that move exactly one component needs it".
  // That premise now has a second consumer; hoisting it is a separate ticket,
  // not a change to make from inside this one.
  return days.sort((a, b) => DELIVERY_DAYS.indexOf(a) - DELIVERY_DAYS.indexOf(b));
}

/**
 * Producers grid section — heading + map link,
 * sticky filter bar (categories since MEH-3080), "showing X of Y" counter,
 * new-user-hint banner, the producer grid itself, the empty-state,
 * and the "load more" button.
 *
 * All state ownership stays in useHomePage; this component is purely
 * presentational and emits its callbacks (onChipNavigate / onClearCategory
 * / onLoadMore / onSurprise).
 *
 * MEH-1774: the attribute chip row is NAVIGATION, not filtering — a tap
 * deep-links to /producers with that attribute applied, so attribute filtering
 * has one canonical home instead of two drifting ones. Category / city /
 * delivery-day / "קרוב אליי" still filter this grid in place, unchanged.
 *
 * MEH-1476: owns the "הפתיעו אותי" surprise-me button at the grid end (moved
 * from the hero, MEH-1288/MEH-1369). onSurprise = use-home-page handleSurprise
 * (GET /producers/random); render-gated on hasProducers.
 */

export function HomeProducersGrid({
  producers,
  producersLoading,
  visibleProducers,
  hasMore,
  // MEH-3080: how many businesses the feed has (its X-Total-Count). The rows
  // held can be fewer (the server sends at most the page budget), so the
  // counter, the sheet's result count and the «show more» label read this.
  producersTotal = producers.length,
  visibleCount,
  filters,
  chips,
  categories,
  // MEH-4063: the server's counts for the gated chips (lib/producer-filters.js
  // gatedAxisCounts), used until the browser's own catalog snapshot is ready.
  initialChipGate = null,
  // MEH-4088: the unfiltered catalog the server read for the first paint, so
  // the chip gate (and the mini-map, through the same snapshot) need not ask again.
  // MEH-3080: only when that catalog fit the page budget; otherwise null.
  catalogSeed = null,
  // MEH-3080: the category ids with businesses, read by the server off the whole
  // catalog — which categories the row offers until the browser has the catalog.
  initialCategoryIds = null,
  // MEH-2130: remove ONE active attribute filter from the applied-filter strip.
  onRemoveChip,
  // MEH-2173: the promoted chips AND the sheet's switches both call this — one
  // toggle over one state, so the surface and the panel cannot disagree.
  onToggleChip,
  onClearChips,
  filterSheetOpen,
  onToggleFilterSheet,
  onCloseFilterSheet,
  onClearCategory,
  // MEH-3080: the sticky category row — called with the selection after a tap.
  onCategorySelect,
  onClearLocation,
  onLoadMore,
  onSurprise,
  hasProducers,
  geoActive,
  cityActive,
  // MEH-1645: active day refinement + its handler (day row + empty-state CTA).
  // MEH-2036: default to [] so a caller that has not yet been threaded the
  // prop renders an empty day axis instead of throwing on .length. Mirrors the
  // same tolerance in DeliveryDayRow.
  daysActive = [],
  onClearDays,
  onSelectDay,
  geoEmptyNotice,
  regionFallback,
  // MEH-3080 (11/12): the page's one location question (HomeLocationControl),
  // drawn between the heading and the filter row.
  locationControl = null,
  // MEH-3080 (11/12): the trust band, drawn after the first four businesses.
  afterFirstRow = null,
}) {
  const t = useTranslations();
  const withChipCopy = useChipCopy(); // MEH-2748: chip words from messages
  const intent = useIntentPrefetch(); // MEH-3748
  // MEH-2714: the card entrance plays on the first visit only (see route-memory).
  const skipReveal = useRevealSkip();
  // MEH-1418: attach Phosphor leading icons once (static config → stable ref).
  // MEH-1934: recomputed when the loaded set changes — the gate turns the chips
  // on by itself once the catalog carries the markings, with nobody flipping a
  // flag. An ACTIVE chip always survives the gate (see visibleGatedDietKeys).
  // MEH-2131: same clock discipline as /producers — null through the SSR pass
  // and the first client render, filled in afterwards. The chip's PRESENCE
  // depends on it, so reading `new Date()` during render would make the server
  // and client DOM disagree (lib/order-window-status.js header).
  // MEH-4467: read once on mount as a store, not set from an effect.
  const openNowClock = useMountMoment();
  // MEH-2173: the GATED axis list. Unchanged in what it computes — both
  // runtime gates below still decide what exists — but it now yields plain chip
  // defs instead of icon-attached ones, because its two consumers attach their
  // own glyphs: the promoted row via PromotedServiceChips, and FilterSheet internally
  // (FilterSheet.jsx calls chipIcon per row). This ticket changes WHERE an axis
  // renders, never WHETHER it is offered.
  //
  // MEH-2767: one gate, over the UNFILTERED catalog snapshot — the same
  // function and input /producers and /map use. The gate here used to count
  // `visibleProducers` (the first screenful of the FILTERED results), so a
  // diet chip could vanish because of another filter, or because its five
  // businesses sat below the fold.
  // MEH-4088: a filtered home URL fetches in the browser anyway, so only the
  // default load takes the server's catalog.
  // MEH-3080: when the server sent its counts but not the whole catalog (past
  // the page budget), the full list is not asked for on every home load: the
  // server's counts gate the chips and its category ids gate the row until the
  // filter sheet opens (the mini-map asks for the same list when it nears the
  // screen, lib/use-catalog-snapshot.js fetchCatalogSnapshot).
  const catalogSnapshot = useCatalogSnapshot(
    {
      catalog: catalogSeed,
      complete: initialChipGate?.complete,
      when: homeUrlIsDefaultFeed,
    },
    { defer: Boolean(initialChipGate) && !filterSheetOpen },
  );
  const gatedChips = useMemo(
    () =>
      visibleAxisChips({
        chips: CHIPS_CONFIG,
        catalog: catalogSnapshot.catalog,
        status: catalogSnapshot.status,
        complete: catalogSnapshot.complete,
        // A failed snapshot gates on the feed home loaded (MEH-2131's source
        // for open-now), so no guard drops out on a network blip. MEH-3080:
        // that feed holds at most the page budget, so it is the whole catalog
        // only when the total says so; otherwise a chip whose businesses sit
        // past it is not hidden.
        fallbackCatalog: producers,
        fallbackComplete: producers.length >= producersTotal,
        chipState: chips,
        now: openNowClock,
        pendingCounts: initialChipGate,
      }),
    [catalogSnapshot, chips, openNowClock, producers, producersTotal, initialChipGate],
  );

  // MEH-2173: the promoted pair, resolved out of CHIPS_CONFIG — the same
  // taxonomy declaration `gatedChips` (and therefore the sheet) is built from.
  // Looking each key up rather than hand-writing a label is what stops the
  // surface chip and its twin inside the sheet from ever showing different
  // Hebrew for one axis: ATTRIBUTE_LABELS owns the string, in one place.
  //
  // Read from CHIPS_CONFIG and NOT from `gatedChips`, on purpose. A promoted
  // chip is one the surface commits to showing, so a runtime data gate must not
  // be able to take it away — that is what "promoted" means. Moot today (the
  // only gates are MEH-1934's no_added_sugar and MEH-2131's open-now, neither
  // of which is promoted), and stated so the distinction survives a third gate.
  // A key absent from CHIPS_CONFIG yields nothing rather than an empty chip;
  // the count assertion in HomePromotedFilters.test.jsx is what would catch it.
  // The sheet gets the gated list plus its group metadata (MEH-1862's seam).
  const sheetChips = useMemo(() => withChipGroups(gatedChips), [gatedChips]);
  // Sapir 11/12 (MEH-3080): with a delivery city set every result already
  // delivers there, so the promoted «משלוח» steps out of the row until the
  // city is cleared; a lit one stays so it can be turned off.
  const rowChips = useMemo(
    () =>
      cityActive && !chips.has_delivery
        ? gatedChips.filter((c) => c.key !== "has_delivery")
        : gatedChips,
    [cityActive, chips.has_delivery, gatedChips],
  );

  // MEH-3080 (Sapir 07/12, «כמו בדף כל בתי העסק»): the category row of
  // /producers, from the same builder. A category is offered when the
  // UNFILTERED catalog has a business in it (MEH-1088's dead-end rule, over the
  // snapshot the chip gate above already reads); until that snapshot is
  // complete every category is offered, and a selected one always is.
  // MEH-3080: while the snapshot waits, or after it failed, the server's ids
  // (read off the same whole catalog) decide, so the row does not offer an
  // empty category and then take it away.
  const visibleCategories = useMemo(() => {
    let loaded = null;
    if (catalogSnapshot.complete && catalogSnapshot.catalog) {
      loaded = new Set();
      for (const p of catalogSnapshot.catalog) for (const c of p?.categories ?? []) loaded.add(String(c.id));
    } else if (catalogSnapshot.status !== "ready" && Array.isArray(initialCategoryIds)) {
      loaded = new Set(initialCategoryIds.map(String));
    }
    if (!loaded) return categories;
    return categories.filter((c) => loaded.has(String(c.id)) || filters.category.includes(String(c.id)));
  }, [catalogSnapshot, categories, filters.category, initialCategoryIds]);
  const categoryRow = useCategoryChips({ categories, visibleCategories, selected: filters.category });
  const categoryChips = categoryRow.chips;
  // Sapir 11/12 («כמו wolt»): ONE category row. The photo tiles at the top of
  // this section show the chip row's groups; the same groups show as chips in
  // the sticky bar only once the tiles have scrolled away (below lg; lg+ has
  // no sticky bar, so only the tiles). Until then a chip would repeat a tile.
  // MEH-3080 (Sapir 12/12, «לא אישרתי להוריד»): a tile OPENS its category page
  // again (lib/home-categories.js categoryTileHref). The counts that decide
  // between the clean /producers/<slug> page and the always-200
  // /producers?category= list are the server's (page.js, over the same
  // unfiltered GET /producers as the chip gate); with no server counts, the
  // browser's whole catalog; with neither, every tile takes the list form.
  const tileTally = useMemo(() => {
    if (initialChipGate?.categoryCounts) {
      return { counts: initialChipGate.categoryCounts, complete: initialChipGate.complete === true };
    }
    if (catalogSnapshot.complete && catalogSnapshot.catalog) {
      return { counts: categoryCounts(catalogSnapshot.catalog), complete: true };
    }
    return null;
  }, [initialChipGate, catalogSnapshot]);
  const tiles = categoryTiles(categoryRow.row, categoryChips, { categories, tally: tileTally });
  const [tilesRef, tilesPassed] = useScrolledPast();
  // MEH-3080 (12/12): the tiles no longer show or clear the in-place filter,
  // so an active category keeps its chips in the bar even while the tiles are
  // on screen — lit, and one tap from off (a `?category=` link, or a chip
  // picked deep in the grid and then scrolled back up).
  const categoryActive = filters.category.length > 0;
  const showCategoryChips = categories.length > 0 && (tiles.length === 0 || tilesPassed || categoryActive);
  // MEH-3080: a tap on the STUCK bar, deep in the grid, would leave the reader
  // below a list that just got shorter (measured at 390: the map and the stories
  // under the grid filled the screen). Bring the section's top back under the
  // header, as Wolt's sticky category bar does; a tap with the section's top
  // still on screen moves nothing. Below lg only, where the bar sticks (at lg+
  // the row is in flow beside the heading, so a tap there is never "deep").
  // Reduced motion jumps instead of gliding, as BackToTop does.
  const backToResultsTop = () => {
    if (!window.matchMedia("(max-width: 1023.98px)").matches) return;
    const section = document.getElementById("producers-grid");
    if (!section) return;
    const chromeTop = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--chrome-top")) || 0;
    const top = section.getBoundingClientRect().top - chromeTop;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (top < 0) window.scrollTo({ top: window.scrollY + top, behavior: reduce ? "auto" : "smooth" });
  };
  // MEH-2173: the applied-filter strip carries the NON-promoted active axes
  // only. A promoted axis shows its active state on its own chip, which is
  // still on screen — tagging it too would print the same filter twice in
  // adjacent rows. Together the two halves are the Baymard applied-filters
  // rule: every active filter is visible AND removable, each in exactly one
  // place.
  //
  // 5-state rule (CLAUDE.md): this list is what the strip's render condition
  // keys on, NOT "is any chip active" — which is what the condition used to be
  // (a `chipsActive` derived from Object.values(chips).some(Boolean), removed
  // with this change). With only a promoted chip on, that test is true while
  // this list is empty, so the row rendered the "מסנן לפי:" label with nothing
  // after it: a heading for an empty set.
  const tagChips = gatedChips.filter(
    (c) => chips[c.key] && !PROMOTED_KEYS.includes(c.key),
  );
  // The "· N" on the trigger counts what is NOT already on screen — the same
  // non-promoted set as the strip. MEH-2500 reversed "promoted included"
  // (MEH-2173): with a promoted chip lit beside it, «סינון · 1» read as one
  // more filter hidden in the sheet (Sapir 28/10, on /map's identical row).
  // /producers already excluded its visible city chip for the same reason.
  const sheetOnlyCount = tagChips.length;
  // MEH-3080: the grid shows the whole catalog (no category, place or chip), so
  // its total is the number of businesses /producers lists.
  const unfiltered =
    filters.category.length === 0 && !cityActive && !geoActive && !Object.values(chips || {}).some(Boolean);
  // MEH-2537: where the day chip's panel opens — a node BELOW the filter row,
  // since the row scrolls sideways on a phone and would clip it. State, not a
  // ref, so the chip re-renders with the node once it exists.
  const [dayPanelHost, setDayPanelHost] = useState(null);
  // MEH-3821: the skeleton is for the first load only. A filter change (city,
  // day, category) keeps the current results on screen, dimmed, until the new
  // set arrives — as Nielsen Norman's faceted-search guidance does. Swapping
  // them for 8 skeleton cards collapsed the grid and shot the mini-map up and
  // back down (≈ 0.4 CLS on a phone, after the tap's 500 ms grace).
  const [paintedOnce, setPaintedOnce] = useState(!producersLoading);
  if (!producersLoading && !paintedOnce) setPaintedOnce(true);
  // An empty state is not kept: its copy names the old filter («no delivery to
  // A» while B loads). It gives way to the skeleton, as before.
  const showSkeleton = producersLoading && (!paintedOnce || producers.length === 0);
  // MEH-3080: the band sits inside the grid once there is a first row to
  // follow, and in the same slot of the skeleton before that, so it does not
  // jump from under the list into the grid when the cards arrive.
  const bandInGrid = !showSkeleton && visibleProducers.length >= FIRST_ROW;
  const bandInSkeleton = showSkeleton && !!afterFirstRow;
  // MEH-2537: focus under the sticky «סינון» — lib/keep-focused-chip-clear.js.
  return (
    // MEH-2712: pb-8 so the gap to the mini-map below is 56px on phones, not
    // ~104px. MEH-2747: the mini-map follows this grid on desktop too now, so
    // the same pb-8 applies there (pb-8 + the map's md:mt-12 = 80px, the
    // spacing desktop had below this grid before).
    <section id="producers-grid" className="max-w-7xl mx-auto px-4 pb-8">
      {/* MEH-2394: the first-visit coach-mark tour (step 0 here, step 1 by the
          chips, steps 2–3 on the bottom nav) is gone. On a first visit it was
          the THIRD thing asking for attention above the content, after the
          cookie banner and the city banner, and it explained what the cards
          and chips already show. Google / Yelp / Airbnb run no coach-mark tour
          on a listing page. */}
      {/* MEH-3080 (11/12): mb-8 → mb-3, with the location row under it; the
          first card row has to start on a 390×844 phone's first screen. */}
      <div className="flex items-center justify-between gap-3 mb-3">
        {/* Sapir 11/12: the heading no longer renames itself per category
            (MEH-1174's «בתי עסק · {name}»): on a 390 phone it broke onto two
            lines and pushed «הצגה במפה» onto two more. The lit tile right
            below is the mark of the category, as on Wolt and Airbnb, whose
            list headings stay put while a category chip is selected. */}
        <SectionHeading className="min-w-0">
          {t("home.producers.heading")}
        </SectionHeading>
        {/* MEH-2598: the active chips ride along (lib/filter-url), so the map
            opens on the same search the grid is showing.
            MEH-3748: prefetch={false} + prefetch on touch, like the site
            chrome (MEH-2850). /map is static, so a viewport prefetch fetched
            its whole RSC payload (~76 KB) on every home load — the largest
            single item over the Lighthouse byte budget. */}
        <Link prefetch={false} {...intent(`/map${chipsToQuery(chips)}`)} href={`/map${chipsToQuery(chips)}`} data-testid="home-map-link" className="tap-area shrink-0 whitespace-nowrap text-primary hover:underline flex items-center gap-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          <MapPin size={14} className="text-current" />
          {t("home.producers.map_link")}
        </Link>
      </div>

      <HomeCategoryGrid ref={tilesRef} tiles={tiles} />

      {locationControl}

      {/* MEH-2173 — "promoted + all": the flat 8-chip scroll row is replaced by
          TWO promoted chips plus one "סינון" button opening the grouped
          FilterSheet. Baymard: a horizontal toolbar stops giving an overview
          past ~6-8 filter types, but a SMALL one beats a sidebar (which is
          scanned and skipped); the answer is to promote a couple and file the
          rest behind a panel. Same IA /map has run since MEH-1368 and
          /producers since MEH-1862 — now shared by all three discovery
          surfaces rather than diverging on the entry one.

          NO capability is removed: every axis the old row rendered is in the
          sheet, gated by the same runtime gates (`gatedChips` feeds both).

          This REVERSES MEH-1774 on home, deliberately and by the card's own
          instruction. That ticket made an attribute chip a deep-link to
          /producers so attribute filtering had one canonical home. The card
          asks for a sheet that filters THIS grid in place, so home is an
          attribute-filtering surface again whatever the chips do — and once it
          is, a promoted chip that navigated away while its twin switch inside
          the sheet filtered in place would be the same axis behaving two ways
          on one row. One state (`chips`), one handler (`onToggleChip`), for
          the surface chips and the sheet alike. */}
      {/* MEH-2537: ONE row — «סינון», the promoted pair, then the day chip
          that used to sit alone on a second row (beside «משלוח», its axis).
          Below lg it is a sideways rail rather than wrapping, bled to the
          screen edge (-mx-4/px-4 against the section's px-4) so a chip that
          does not fit is cut at the glass, which reads as "scrolls", not at
          the gutter, which reads as a bug. py-1/-mt-1 keep the chips' focus
          and active rings inside the scrollport (overflow clips box-shadow).
          onFocus nudges a focused chip out from under the sticky «סינון»
          (WCAG 2.4.11). Measured in Chromium: neither scroll-padding on the
          rail (it shifted the RESTING position, «מאומת» under «סינון») nor
          scroll-margin on the chips (focus scrolling ignored it) did this.
          lg+ has no rail: overflow is visible, so the sheet's anchored panel
          is not clipped, and the row wraps (MEH-4084). With «הזמנה במהמקור»
          shown (once one business takes orders) and text at 200%, one line
          ran past the glass at 1024 and the day chip sat off screen
          (44-text-scale). At 100% the row still fits on one line.
          MEH-2574: overscroll-x-none — iOS rubber-banding dragged the whole
          rail past its start edge, so the sticky «סינון» slid off the glass
          and the row looked lopsided (Sapir's iPhone, 29/10). The rail now
          stops at its edges, as chip rails do on Google Maps / Airbnb; it only
          governs this scroller's x-axis, so page scroll is untouched. */}
      {/* MEH-3080 (Sapir 07/12, «כמו בדף כל בתי העסק»): below lg the row and
          its day panel stay under the header while the grid scrolls — the
          /producers bar (ProducersClient.jsx producers-filter-bar, MEH-3075),
          same classes. --chrome-top is the header's live height (Header.jsx,
          MEH-1202). Bare z-30: above the cards, below the header (1050),
          BottomNav (1000) and the sheet (1200, portalled). lg+ is plain flow. */}
      <div
        className="-mx-4 px-4 mb-3 bg-background max-lg:sticky max-lg:top-[var(--chrome-top,82px)] max-lg:z-30 max-lg:pt-1 lg:mx-0 lg:px-0"
        data-testid="home-filter-bar"
      >
      <div
        className="-mx-4 -mt-1 flex items-center gap-2 min-w-0 overflow-x-auto overscroll-x-none px-4 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:-mx-1 lg:px-1 lg:overflow-visible lg:flex-wrap"
        data-testid="home-filter-row"
        onFocus={keepFocusedChipClear}
      >
        {/* Anchor wrapper — FilterSheet's lg+ panel positions off this
            parent, exactly as on /map and /producers (sticky is positioned,
            so it anchors like `relative`).
            MEH-2537: the trigger LEADS the row (inline-start, the RIGHT in
            RTL) — Google Maps / Yelp / Etsy put "all filters" first — and
            stays put while the rail scrolls under it below lg. Sticky makes
            it a stacking context, which is harmless here: below lg the sheet
            portals to <body> (FilterSheet.jsx), and at lg+ the wrapper is
            plain `relative` again. It paints over the static chips by being
            positioned; keep the chips unpositioned or give this a z-index.
            -ms-4/ps-4 paint the
            gutter strip beside it, so chips pass under it there too, and
            -start-4 (not start-0) because a sticky box is held inside the
            rail's PADDING edge: start-0 pinned it 16px in, over «מאומת».
            MEH-3080: z-10 since the category row joined the rail —
            ChipScrollRow's root is `relative`, so as a later positioned
            sibling it would paint OVER this trigger (as on /producers);
            lg:z-auto keeps the lg+ anchored sheet out of a z-10 context. */}
        <div className="sticky z-10 -start-4 -ms-4 ps-4 shrink-0 bg-background lg:relative lg:z-auto lg:start-auto lg:ms-0 lg:ps-0">
          <Pressable
            type="button"
            onClick={onToggleFilterSheet}
            aria-expanded={filterSheetOpen}
            aria-controls="filter-sheet-panel"
            data-testid="home-filters-button"
            // REUSES: frontend/components/ProducersClient.jsx:775-787 — same
            // trigger, same inactive chip visuals, same inline count.
            className="inline-flex items-center gap-1.5 whitespace-nowrap px-4 min-h-11 py-2.5 rounded-md text-sm font-medium border transition bg-surface text-text border-border hover:border-primary hover:text-primary"
          >
            {/* `Faders`, not `FadersHorizontal` as the card's prose says: the
                two shipped sheet triggers both use `Faders`
                (FilterChipsBar.jsx:107, ProducersClient.jsx:784) and the card
                also names "the existing sheet-trigger pattern". Matching the
                glyph the other two surfaces already show beat matching the
                parenthetical. */}
            <Faders size={16} aria-hidden="true" />
            {t("filters.button")}
            {/* `.numeric` = tabular/LTR digits inside the RTL button. */}
            {sheetOnlyCount > 0 && (
              <span className="numeric">{` · ${sheetOnlyCount}`}</span>
            )}
          </Pressable>
          <FilterSheet
            open={filterSheetOpen}
            onClose={onCloseFilterSheet}
            chips={sheetChips}
            chipState={chips}
            onToggleChip={onToggleChip}
            // The live client-side count, matching what the counter above the
            // grid says: the FILTERED feed home last fetched (MEH-3080: its total).
            resultCount={producersTotal}
            onClearAll={onClearChips}
            align="start"
          />
        </div>
        {/* MEH-3080: the categories ride the same rail, after «סינון» and
            before a hairline and the service chips — /producers' order
            (MEH-3075), held in the DOM at every width (VisualOrderGuard). */}
        {/* MEH-3080 (12/12): lg+ shows the row only while a category is
            active (a `?category=` link): the tiles open pages now, so this is
            the one place that filter shows and comes off. Without one, lg+
            keeps the tiles alone, as before. */}
        {showCategoryChips && (
          <div
            className={`relative shrink-0 ${categoryActive ? "lg:shrink lg:min-w-0" : "lg:hidden"}`}
            data-testid="home-category-row"
          >
            <p className="sr-only">{t("producers.filters.category_label")}</p>
            <ChipScrollRow
              variant="category"
              chips={categoryChips}
              activeKeys={categoryRow.activeKeys}
              onChipClick={(key) => {
                onCategorySelect(categoryRow.nextSelection(key));
                backToResultsTop();
              }}
              className="max-lg:-mb-1"
            />
          </div>
        )}
        {showCategoryChips && (
          <span aria-hidden="true" className="shrink-0 self-stretch my-1.5 w-px bg-border lg:hidden" />
        )}
        {/* MEH-2598: the shared promoted trio. `gatedChips`, not CHIPS_CONFIG:
            on_site is data-gated (a new axis), and a promoted chip that
            returns nothing would look broken. An active axis survives every
            gate's carve-out, so a deep link is never stranded. */}
        {/* Sapir 11/12: with a delivery city set (the hero's «משלוחים אליי»,
            or a city picked), every result already delivers there
            (`delivery_city` is strict "delivers to", producers.py), so «משלוח»
            would be a second control for the same thing. It steps out until
            the city is cleared; a lit one stays so it can be turned off. */}
        <PromotedServiceChips
          chips={rowChips}
          chipState={chips}
          onToggle={(key) => onToggleChip(key, "row")}
          testIdPrefix="home-promoted-chip"
        />
        {/* MEH-1645 day refinement, a permanent anchor since MEH-1771 and ONE
            value-carrying dropdown chip since MEH-2186: always rendered — with
            no city a tap routes into the LocationModal (handleDaySelected), with
            a city it opens the inline day panel. `onClearDays` is the chip's ✕:
            it drops the whole day set and leaves the city standing, which is the
            same handler the empty-state CTA below already uses. */}
        <DeliveryDayRow
          cityActive={cityActive}
          daysActive={daysActive}
          onSelectDay={onSelectDay}
          onClearDays={onClearDays}
          inRow
          panelHost={dayPanelHost}
        />
      </div>
      {/* MEH-3080: inside the sticky bar below lg, so a tall panel is capped
          and scrolls (as /producers' day panel). */}
      <div ref={setDayPanelHost} className="mt-3 empty:hidden max-lg:max-h-[60vh] max-lg:overflow-y-auto" data-testid="home-day-panel-host" />
      </div>
      {/* MEH-1174: single applied-filters summary row — the active category
          now lives here as a removable "× {name}" tag alongside the chip
          summary (replacing the old separate "מציג:" row). */}
      {/* MEH-3080: the category is no longer a tag here — its chip in the
          sticky row above is lit, as on /producers, and two marks for one
          filter is what MEH-2173 removed for the promoted chips. */}
      {tagChips.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-2" aria-live="polite">
          <span className="text-xs text-fg-muted">{t("home.producers.filter_prefix")}</span>
          {/* MEH-2130: each active attribute is now a REMOVABLE tag, matching
              /producers (ProducersClient.jsx) and /map (useMapFilters
              activeFilterTags) — one applied-filter pattern across all three
              discovery surfaces instead of two removable strips and one
              read-only string. Before this, home joined the active labels into
              a static "משלוח · טבעוני" span: a filter arriving from a shared
              link was visible with no way to switch it off short of editing the
              URL.
              REUSES: frontend/components/ProducersClient.jsx — same pill
              geometry, same leading "×" glyph (U+00D7, not an emoji), same
              colours. The aria-label is the one addition: the /producers pill's
              accessible name is just "× {label}", which does not say what the
              button does. It reuses an existing key, so no new i18n twin. */}
          {tagChips.map(withChipCopy).map((chip) => (
              <Pressable
                key={chip.key}
                type="button"
                onClick={() => onRemoveChip(chip.key)}
                // The label MUST carry the chip name. `aria-label` overrides the
                // computed accessible name outright, so a bare "נקה סינון" here
                // both makes every tag announce identically AND hides chip.label
                // from a screen reader — strictly worse than /producers, which
                // has no aria-label and so announces "× משלוח". Interpolating
                // keeps the existing i18n key (no new he/en twin) while giving
                // each button a distinct name. Caught by the CI reviewer.
                aria-label={`${t("home.producers.clear_filter")} ${chip.label}`}
                data-testid={`home-active-filter-${chip.key}`}
                className="inline-flex items-center gap-1 bg-surface text-primary border border-primary rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0"
              >
                <span aria-hidden="true" className="text-2xs font-bold">×</span>
                {chip.label}
              </Pressable>
          ))}
        </div>
      )}

      {/* MEH-1269: dismissible location-filter chip (geo "קרוב אליי" or an
          explicit city choice). Self-hides when no location filter is active.
          MEH-2186: LOCATION-ONLY — the day value moved to the day chip (in the
          filter row above since MEH-2537),
          so `daysActive` is no longer passed here. It still reaches this
          component for the empty-state CTA further down. */}
      {/* MEH-3887: under html[data-home-filtered] (lib/home-filter-gate-inline.js)
          the chip, the server's default list and every section after this one
          are hidden, and the slot below holds one screen until the filtered
          list lands. They come back as new boxes, which is not a layout shift. */}
      <div data-home-filter-hide data-home-filter-reserve>
        <ActiveFilterChip
          geoActive={geoActive}
          cityActive={cityActive}
          onClear={onClearLocation}
        />
      </div>

      <div data-home-filter-pending data-testid="home-filter-pending">
        <SkeletonProducerGrid count={4} />
      </div>

      {showSkeleton ? (
        <div data-home-filter-hide>
          {/* MEH-3080: one first page of cards, so the cards replace it in place. */}
          <SkeletonProducerGrid count={HOME_FIRST_PAGE} slot={afterFirstRow} slotAfter={FIRST_ROW} />
        </div>
      ) : (
        <div
          data-home-filter-hide
          data-home-filter-result
          data-testid="home-producers-results"
          aria-busy={producersLoading || undefined}
          className={`transition-opacity duration-base ${producersLoading ? "opacity-60" : ""}`}
        >
          {/* MEH-1282 (GAP A): persistent inline notice when "קרוב אליי" found
              nothing nearby and fell back to the full list. The MEH-1269 toast
              was too transient — its final state read as "nothing happened".
              Muted, tokens-only, sits above the counter. Cleared by any filter
              action (chip / city / category / location) in useHomePage. */}
          {geoEmptyNotice && (
            <p
              className="flex items-center gap-1.5 text-sm text-fg-muted mb-3"
              data-testid="geo-empty-notice"
              role="status"
              aria-live="polite"
            >
              <Info size={16} className="text-current shrink-0" aria-hidden="true" />
              {t("home.producers.geo_empty")}
            </p>
          )}
          {/* MEH-23 — "מציגים X מתוך Y" counter above the grid. */}
          {producers.length > 0 && (
            <p
              className="text-sm text-fg-muted mb-3"
              data-testid="producers-counter"
              aria-live="polite"
            >
              {t("home.producers.counter", { shown: Math.min(visibleCount, producersTotal), total: producersTotal })}
            </p>
          )}
          {/* MEH-2634: the first-visit "tap the heart" hint is gone. It was the
              third green box a first-time visitor met (cookie banner, city
              banner, this) and taught a feature nobody had asked for yet. The
              grid no longer receives `showNewUserHint`; the hint state in
              use-home-page.js is now unread (cleanup = MEH-3167 follow-up). */}
          <div className="grid grid-cols-2 gap-3 md:gap-6 lg:grid-cols-4" data-testid="home-producers-grid">
            {visibleProducers.map((p, idx) => (
              <Fragment key={p.id}>
                <FadeInSection className="h-full" amount={0.1} duration={0.5} delay={(idx % 4) * 0.08}>
                  <ProducerCard producer={p} referrer="home" imageDecoding={skipReveal ? "sync" : undefined} />
                </FadeInSection>
                {/* MEH-3080 (11/12): the trust band follows the first four
                    businesses: one row from lg, two rows of two on a phone.
                    By DOM position, never by CSS placement (VisualOrderGuard),
                    so it is drawn once and read where it is seen. */}
                {bandInGrid && idx === FIRST_ROW - 1 && (
                  <div className="col-span-2 lg:col-span-4">{afterFirstRow}</div>
                )}
              </Fragment>
            ))}
          </div>
          {/* MEH-1645: zero results while a DAY refinement is active → suggest
              removing the day BEFORE the region fallback — the day is the
              narrowest filter, so it is the first thing to relax. */}
          {/* MEH-2197: compact, cause-aware. The day filter is the narrowest
              refinement, so its zero-result is a one-line note above the
              fallback grid — not a hero dead-end that pushes the near-matches
              below the fold. */}
          {producers.length === 0 && daysActive.length > 0 && (
            <div className="py-2 text-start" data-testid="day-empty-suggestion">
              <p className="text-sm text-fg-muted">
                {/* MEH-2036: the full set reads out here — this is a
                    paragraph, not the width-constrained chip, so it never
                    truncates the way ActiveFilterChip's label does. */}
                {t("home.producers.day_empty_suggestion", { day: daysActive.join(" · "), city: filters.delivery_city })}{" "}
                <Pressable
                  type="button"
                  onClick={onClearDays}
                  className="underline text-primary hover:text-primary-dark transition font-medium"
                >
                  {t("home.producers.day_empty_clear_cta")}
                </Pressable>
              </p>
            </div>
          )}
          {/* MEH-1487: region fallback — when a city filter returned 0 but the
              city belongs to a region, show the businesses that deliver
              anywhere in that region. Editorial discovery framing, not a
              delivery-eligibility check. Replaces the generic empty state. */}
          {producers.length === 0 && regionFallback?.producers?.length > 0 && (
            <div data-testid="region-fallback">
              <h3 className="font-headline-md text-lg font-bold text-text mb-4">
                {/* MEH-2197: when the DAY filter is what zeroed the grid, the
                    city itself is served — the old header would falsely claim
                    it is not. Cause-aware variant, region only. */}
                {daysActive.length > 0
                  ? t("home.producers.region_fallback_header_days", {
                      region: regionFallback.regionName,
                    })
                  : t("home.producers.region_fallback_header", {
                      city: filters.delivery_city,
                      region: regionFallback.regionName,
                    })}
              </h3>
              <div className="grid grid-cols-2 gap-3 md:gap-6 lg:grid-cols-4">
                {regionFallback.producers.map((p, idx) => {
                  /* MEH-2198: these cards already ARE the near-matches — same
                     city, other days — but carried no day info. The caption
                     says which days, and ONLY when a day filter is what zeroed
                     the grid; the city-zero path is untouched. */
                  const captionDays =
                    daysActive.length > 0
                      ? deliveryDaysForCity(p, filters.delivery_city)
                      : null;
                  const card = (
                    <ProducerCard producer={p} referrer="home" imageDecoding={skipReveal ? "sync" : undefined} />
                  );
                  return (
                    <FadeInSection
                      key={p.id}
                      /* ProducerCard's own root is `h-full` (ProducerCard.jsx:306),
                         so a caption added as a plain sibling here is pushed OUTSIDE
                         the grid cell and collides with the row below — measured at
                         375 on the first capture of this ticket. The captioned cell
                         becomes a flex column so the card grows and the caption keeps
                         its own space inside the cell. The uncaptioned cell keeps the
                         exact markup it had before this ticket. */
                      className={captionDays === null ? "h-full" : "h-full flex flex-col"}
                      amount={0.1}
                      duration={0.5}
                      delay={(idx % 4) * 0.08}
                    >
                      {captionDays === null ? (
                        card
                      ) : (
                        <>
                          <div className="flex-1 min-h-0">{card}</div>
                          <p className="text-sm text-fg-muted mt-1" data-testid="fallback-day-caption">
                            {captionDays.length > 0
                              ? t("home.producers.fallback_day_caption", {
                                  city: filters.delivery_city,
                                  days: captionDays.join(" · "),
                                })
                              : t("home.producers.fallback_day_caption_flexible", {
                                  city: filters.delivery_city,
                                })}
                          </p>
                        </>
                      )}
                    </FadeInSection>
                  );
                })}
              </div>
            </div>
          )}
          {/* MEH-2197: daysActive guard — a day-zero result already renders the
              compact day block above; without this the two empty states stack. */}
          {producers.length === 0 && daysActive.length === 0 && !(regionFallback?.producers?.length > 0) && (
            <div className="text-center py-16" data-testid="empty-generic">
              <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-green-50 mb-4" aria-hidden="true">
                <Leaf size={32} className="text-primary" />
              </div>
              {/* MEH-1085 (DISC-07): cause-aware branch — a category-filtered
                  zero-result names the category as the cause and clears it in
                  place; only the geographic case escapes to /map. */}
              <h3 className="font-headline-md text-xl font-bold text-text mb-2">
                {t(filters.category.length ? "home.producers.empty_heading_category" : "home.producers.empty_heading")}
              </h3>
              <p className="text-fg-muted mb-5 max-w-md mx-auto">
                {t(filters.category.length ? "home.producers.empty_subtext_category" : "home.producers.empty_subtext")}
              </p>
              {filters.category.length ? (
                <Button
                  type="button"
                  onClick={onClearCategory}
                  variant="primary" size="lg"
                >
                  {t("home.producers.clear_category_cta")}
                </Button>
              ) : (
                <Link
                  href="/map"
                  className="inline-flex items-center gap-2 bg-primary text-white px-6 py-3 rounded-full hover:bg-primary-dark transition font-medium"
                >
                  {t("home.producers.explore_map")}
                </Link>
              )}
              {/* MEH-2827 PR 4: nothing here → someone may know a business that
                  belongs here. Carries the active city so the form starts there. */}
              <div className="mt-4">
                <Link
                  href={filters.delivery_city ? `/recommend?city=${encodeURIComponent(filters.delivery_city)}` : "/recommend"}
                  data-testid="recommend-link-home-empty"
                  className="inline-flex items-center gap-1 min-h-touch text-sm font-semibold text-primary underline underline-offset-4 hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {t("nav.footer.recommend")}
                  <ArrowLeft size={16} className="ltr:rotate-180" aria-hidden="true" />
                </Link>
              </div>
            </div>
          )}
          {hasMore && (
            <div className="mt-8">
              {/* MEH-1387: one expansion max — at the cap (reached by clicking
                  or restored from sessionStorage) the button becomes a link to
                  the full /producers listing, same outline-pill style. */}
              {/* MEH-3080: both say how many. The button names the cards it adds;
                  the link names the whole list it opens, and only on the
                  unfiltered grid: under a filter it opens all of /producers,
                  which is not the number on the counter. */}
              {visibleCount >= LOAD_MORE_CAP ? (
                <Link
                  href="/producers"
                  className={SHOW_MORE_BLOCK_CLASSES}
                >
                  {unfiltered
                    ? t("home.producers.all_businesses_count", { count: producersTotal })
                    : t("home.producers.all_businesses")}
                </Link>
              ) : (
                // MEH-3052: the shared ShowMore (block).
                <ShowMore
                  onClick={onLoadMore}
                  label={t("home.producers.load_more", {
                    count: Math.min(visibleCount + HOME_FIRST_PAGE, LOAD_MORE_CAP, producersTotal) - visibleCount,
                  })}
                />
              )}
            </div>
          )}
          {/* MEH-1476: surprise-me relocated here from the hero (was
              MEH-1288/MEH-1369). Full-catalog random producer via onSurprise
              (use-home-page handleSurprise → GET /producers/random); gated on
              hasProducers. Rendered as a TEXT LINK (same weight/classes as the
              hero "how it works" link) — deliberately LIGHTER than the
              "עוד בתי עסק" pill above so the two never read as equal-weight twin
              actions (the MEH-1369 anti-pattern Sapir caught 22/07). `inline-block
              px-4 py-3` keeps the tap target ≥44px via padding, not font size.
              Reuses t("home.hero.surprise_me"). */}
          {hasProducers && (
            <div className="text-center mt-3">
              <Pressable
                type="button"
                onClick={onSurprise}
                className="inline-block px-4 py-3 text-primary hover:text-primary-dark underline underline-offset-4 text-sm transition-colors duration-base ease-quart focus-ring rounded"
              >
                {t("home.hero.surprise_me")}
              </Pressable>
            </div>
          )}
          {/* MEH-2827 PR 4: one quiet line after the list — no card, no button —
              so the way to /recommend is not only the footer. Last in the
              section, under «הפתיעו אותי» (Sapir 13/11): the two browse actions
              stay together, the contribution ask comes after browsing. */}
          {producers.length > 0 && (
            <p className="mt-8 text-center text-sm text-fg-muted" data-testid="home-recommend-line">
              {t("recommend.title")}{" "}
              <Link
                href="/recommend"
                data-testid="recommend-link-home"
                className="inline-flex items-center gap-1 min-h-touch text-sm font-semibold text-primary underline underline-offset-4 hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {t("nav.footer.recommend")}
                <ArrowLeft size={16} className="ltr:rotate-180" aria-hidden="true" />
              </Link>
            </p>
          )}
        </div>
      )}
      {/* Fewer than four businesses: the band follows the list. */}
      {!bandInGrid && !bandInSkeleton && afterFirstRow && <div className="mt-8">{afterFirstRow}</div>}
    </section>
  );
}
