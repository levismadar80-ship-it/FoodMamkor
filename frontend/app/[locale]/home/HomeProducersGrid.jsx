// @ts-check
"use client";

import { scrollBehavior } from "@/lib/reduced-motion";
import { Link } from "@/i18n/navigation";
import { useRevealSkip } from "@/lib/route-memory";
import { ArrowLeft, Faders, Info, Leaf } from "@phosphor-icons/react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
// MEH-3076: the category name follows the locale (category_names.<slug>).
import ProducerCard from "@/components/ProducerCard";
import ChipScrollRow from "@/components/ChipScrollRow";
import { useMobileDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import { useScrolledPast } from "@/lib/use-scrolled-past";
import { useCategoryChips } from "@/lib/use-category-chips"; // MEH-3080
import { SkeletonProducerGrid } from "@/components/Skeleton";
import { Fragment, useEffect, useMemo, useState } from "react";
import { HomeCategoryGrid } from "@/app/[locale]/home/HomeCategoryGrid";
import { categoryTiles } from "@/lib/home-categories";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import { ArrangementHeading, WhenPill } from "@/components/WhenFilter";
import { startsArrangement } from "@/lib/date-match";
import DiscoveryAppliedFilters, { AppliedFiltersNote, AppliedFiltersRow } from "@/components/DiscoveryAppliedFilters";
import { ActiveFilterChip } from "@/app/[locale]/home/ActiveFilterChip";
import { discoveryListHref, producersToMapQuery } from "@/lib/filter-url";
import DiscoveryBar from "@/components/DiscoveryBar";
import BusinessCardGrid from "@/components/BusinessCardGrid";
import BusinessListBar from "@/components/BusinessListBar";
import LandingSort from "@/components/landing/LandingSort";
import ListCount from "@/components/ListCount";
// MEH-1825: the day row is shared with /producers — one definition in components/.
import HomeLocationControl from "./HomeLocationControl";
import { FollowsCardView } from "@/lib/card-view";
import HomeSeasonalNow, { seasonRowOf } from "./HomeSeasonalNow";
import { DELIVERY_DAYS } from "@/lib/delivery-days";
import { findByTown, townKey } from "@/lib/town-key";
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
import Button, { buttonLook } from "@/components/ui/Button";
import IconCircle from "@/components/ui/IconCircle";
import Heading from "@/components/ui/Heading";
import SectionHeading from "@/components/ui/SectionHeading";
import ShowMore, { SHOW_MORE_COMPACT_CLASSES } from "@/components/ui/ShowMore";
import { useMountMoment } from "@/lib/use-client-store";
import { useFacetCounts } from "@/lib/use-facet-counts";
import ListLoadError from "@/components/ui/ListLoadError";
import Pressable from "@/components/ui/Pressable";
import { DISCOVERY_PINNED, FILTER_TRIGGER_CLASS } from "@/components/ui/discovery-chip";
import { useCityLabel } from "@/lib/place-names-context";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";
import MarkedText from "@/components/ui/MarkedText";

// It opens only after a tap, so its code loads then (spec 60, first-load budget).
const HomeFilterPanel = dynamic(windowChunk(() => import("./HomeFilterPanel"), "HomeFilterPanel"), { ssr: false, loading: WindowLoading });

/** How many businesses come before «עכשיו בעונה» (ADR-046): two rows from lg, four on a phone. */
const SEASON_ROW_AFTER = 8;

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
 * The town is compared as the server's filter compares it (findByTown): a
 * row saved as «בנימינה» is the town of «בנימינה-גבעת עדה», and «יפו» is
 * reached by the row of «תל אביב-יפו».
 */
function deliveryDaysForCity(producer, city) {
  if (!city) return null;
  const areas = producer?.delivery_areas || [];
  const reaching = findByTown(areas, (row) => row?.city, city);
  if (!reaching) return null;
  const rows = areas.filter((row) => townKey(row?.city) === townKey(reaching.city));
  // MEH-3484: a city delivered on several days carries them all.
  const days = [
    ...new Set(
      rows
        .flatMap((row) => (row?.delivery_days?.length ? row.delivery_days : [row?.delivery_day]))
        .filter(Boolean),
    ),
  ];
  // The sort key is DELIVERY_DAYS from lib/delivery-days.js, the one week order.
  return days.sort((a, b) => DELIVERY_DAYS.indexOf(a) - DELIVERY_DAYS.indexOf(b));
}

/** The empty grid's button names what it shows, not what it erases (Sapir 30/12).
 * @param {{ t: any, byCategory: boolean, onAllCategories: () => void, onAllDays: () => void }} props */
function EmptyWayOut({ t, byCategory, onAllCategories, onAllDays }) {
  return (
    <Button type="button" variant="primary" size="lg" className="mt-3" onClick={byCategory ? onAllCategories : onAllDays}>
      {t(byCategory ? "producers.filters.category_all" : "home.producers.day_empty_clear_cta")}
    </Button>
  );
}

/** One business, or none, has no order. @param {number} total @param {boolean} failed */
const hasHomeOrder = (total, failed) => total > 1 && !failed;

/**
 * Producers grid section — heading + map link,
 * sticky filter bar (categories since MEH-3080), "showing X of Y" counter,
 * new-user-hint banner, the producer grid itself, the empty-state,
 * and the "load more" button.
 *
 * All state ownership stays in useHomePage; this component is purely
 * presentational and emits its callbacks (onChipNavigate / onClearCategory
 * / onLoadMore).
 *
 * MEH-1774: the attribute chip row is NAVIGATION, not filtering — a tap
 * deep-links to /producers with that attribute applied, so attribute filtering
 * has one canonical home instead of two drifting ones. Category / city /
 * delivery-day / "קרוב אליי" still filter this grid in place, unchanged.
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
  listParams = null,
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
  // MEH-4821: the server's answer, are there enough reviews to sort by rating.
  ratingEnabled = false,
  // MEH-2130: remove ONE active attribute filter from the applied-filter strip.
  onRemoveChip,
  // MEH-2173: the promoted chips AND the sheet's switches both call this — one
  // toggle over one state, so the surface and the panel cannot disagree.
  onToggleChip,
  onClearChips,
  onClearDelivery,
  onFulfillmentChange,
  onPickLocation,
  filterSheetOpen,
  onToggleFilterSheet,
  onCloseFilterSheet,
  onClearCategory,
  // MEH-3080: the sticky category row — called with the selection after a tap.
  onCategorySelect,
  onClearLocation,
  onLoadMore,
  geoActive,
  cityActive,
  // MEH-1645: active day refinement + its handler (day row + empty-state CTA).
  // MEH-2036: default to [] so a caller that has not yet been threaded the
  // prop renders an empty day axis instead of throwing on .length.
  daysActive = [],
  onClearDays,
  onWhen,
  onSelectDayCity,
  onNearMe,
  geoEmptyNotice,
  retryFeed = null,
  regionFallback,
  // MEH-3080 (11/12): the page's one location question (HomeLocationControl),
  // drawn between the heading and the filter row.
  locationControl = null,
  locationControlProps = null,
  // The businesses in season, one row after the first eight (ADR-046).
  inSeason = null,
}) {
  const t = useTranslations();
  const cityLabel = useCityLabel();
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
  const { counts: optionCounts, settled: optionCountsSettled } = useFacetCounts(Boolean(filterSheetOpen), listParams);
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

  // One source for the taxonomy: keep the full sheet, and promote the
  // smaller home subset from the same gated definitions.
  const [deliveryPanel, setDeliveryPanel] = useState(/** @type {boolean | "all" | "advanced"} */ (false));
  const sheetChips = useMemo(() => withChipGroups(gatedChips), [gatedChips]);
  const deliveryChips = cityActive ? [] : sheetChips.filter((chip) => chip.key === "has_delivery");
  const generalChips = sheetChips.filter((chip) => chip.key !== "has_delivery");
  const openFilterPanel = (/** @type {boolean | "all" | "advanced"} */ delivery) => {
    setDeliveryPanel(delivery);
    onToggleFilterSheet?.();
  };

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
  const tiles = categoryTiles(categoryRow.row, categoryChips);
  // Sapir 28/12: this row leads with «הכול», as the same row on /producers;
  // the photo shelf above ends with «כל הקטגוריות», which opens them all. (On 26/12 the two ended alike.)
  const [filterBand, setFilterBand] = useState(/** @type {HTMLDivElement | null} */ (null));
  const [filterHeight, setFilterHeight] = useState(54);
  useEffect(() => {
    if (!filterBand || typeof ResizeObserver === "undefined") return;
    const update = () => setFilterHeight(Math.ceil(filterBand.getBoundingClientRect().height));
    const observer = new ResizeObserver(update);
    observer.observe(filterBand);
    return () => observer.disconnect();
  }, [filterBand]);
  const showCategoryFallback = categories.length > 0 && tiles.length === 0;
  const selectCompactCategory = (key) => {
    onCategorySelect(categoryRow.nextSelection(key));
    if (showCompactCategories) {
      document.getElementById("home-discovery-start")?.scrollIntoView?.({ block: "start", behavior: scrollBehavior() });
    }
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
  // Applied state must stay removable even if the returned catalog temporarily
  // no longer meets a gate for offering that filter to new visitors.
  const tagChips = CHIPS_CONFIG.filter(
    (c) => chips[c.key],
  );
  // The "· N" on the trigger counts what is NOT already on screen — the same
  // non-promoted set as the strip. MEH-2500 reversed "promoted included"
  // (MEH-2173): with a promoted chip lit beside it, «סינון · 1» read as one
  // more filter hidden in the sheet (Sapir 28/10, on /map's identical row).
  // /producers already excluded its visible city chip for the same reason.
  const sheetOnlyCount = tagChips.filter((chip) => chip.key !== "has_delivery").length + Number(Boolean(filters.available_on));
  const mobileScope = cityActive
    ? [cityLabel(cityActive), ...daysActive].join(" · ")
    : geoActive ? t("home.location.near_me") : undefined;
  const transferableScope = { city: cityActive || "", intent: filters.cityIntent || "delivery", days: daysActive, orderDate: filters.available_on, categoryIds: filters.category };
  const scopedListHref = discoveryListHref(transferableScope, chips);
  const scopedMapHref = `/map${producersToMapQuery({
    chips, categoryKeys: [...categoryRow.activeKeys], scope: transferableScope,
  })}`;
  const unifiedMobile = useMobileDiscoveryToolbar({
    route: "/", filterLabel: t("filters.button"), scopeLabel: mobileScope, open: Boolean(filterSheetOpen),
    locationLabel: cityLabel(cityActive) || (geoActive ? t("home.location.near_me") : null),
    onLocation: onPickLocation,
    onOpen: () => openFilterPanel("advanced"),
    count: tagChips.filter(chip => chip.key !== "has_delivery" && chip.key !== "pickup_points").length + Number(Boolean(filters.available_on)),
    connectedOnServer: true, // as on /producers: the first frame already has «בחרו עיר», nothing swaps on hydration
  });
  // Home's own bar docks inside the header, so nothing else stands above the tiles.
  const controlsHeight = unifiedMobile ? 0 : filterHeight;
  const [compactRail, setCompactRail] = useState(/** @type {HTMLDivElement | null} */ (null));
  const [railHeight, setRailHeight] = useState(0);
  useEffect(() => {
    if (!compactRail || typeof ResizeObserver === "undefined") return;
    const measure = () => setRailHeight(compactRail.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(compactRail);
    return () => observer.disconnect();
  }, [compactRail]);
  // The rail takes over while the photos' captions still fill its own height
  // under the header: no empty moment in between, and no card jumps behind it.
  const [tilesRef, tilesPassed] = useScrolledPast(controlsHeight, {
    mobileToolbar: unifiedMobile, clearance: railHeight,
  });
  const [resultsEndRef, resultsEndPassed] = useScrolledPast(controlsHeight, {
    mobileToolbar: unifiedMobile, clearance: railHeight,
  });
  // Only the results own the sticky rail. Observe a marker after the list,
  // not the lazy map, so expanding results or going back up reopens the same range.
  const showCompactCategories = !showCategoryFallback && tiles.length > 0 && tilesPassed && !resultsEndPassed;
  const allFilters = deliveryPanel === "all";
  const advanced = deliveryPanel === "advanced";
  function chipsForPanel() {
    if (advanced) return generalChips.filter(chip => chip.key !== "pickup_points" && chip.key !== "has_delivery");
    if (allFilters) return [...deliveryChips, ...generalChips];
    return deliveryPanel ? deliveryChips : generalChips;
  }
  const panelChips = chipsForPanel();
  const place = deliveryPanel && !advanced ? {
    showHeading: allFilters, city: cityActive, onSelectCity: onSelectDayCity,
    onClearCity: allFilters && (cityActive || geoActive) ? onClearLocation : undefined,
    savedCity: locationControlProps?.userCity, onNearMe, onNearMeSuccess: onCloseFilterSheet,
  } : null;

  // The panel is drawn once. Home's bar is in the hero, so from lg up the panel
  // mounts under it (FilterSheet, DISCOVERY_FILTER_ANCHOR_ID); below lg FilterSheet is a bottom
  // sheet on <body> wherever it is mounted.
  const filterSheet = filterSheetOpen && (
    <HomeFilterPanel
      open
      onClose={onCloseFilterSheet}
      data-chip-gate="visibleAxisChips" chips={panelChips}
      title={deliveryPanel === true ? t("home.location.delivery_panel_title") : undefined}
      // MEH-3080: the city dialog picks delivery/pickup at every width
      // (DiscoveryEntryRow → LocationModal), so «סינון» does not repeat
      // them; 76-discovery-bar-parity found «איסוף עצמי» in both. Only
      // the generic sheet beside the shared entry row (the old place control has no pickup).
      areaPickerOutside={unifiedMobile && !deliveryPanel}
      clearLabel={deliveryPanel === true ? t("home.producers.delivery_filter_clear") : undefined}
      chipState={chips}
      onToggleChip={onToggleChip}
      // The live client-side count, matching what the counter above the
      // grid says: the FILTERED feed home last fetched (MEH-3080: its total).
      resultCount={producersLoading ? null : producersTotal}
      optionCounts={optionCounts}
      optionCountsSettled={optionCountsSettled}
      onClearAll={advanced ? () => onClearChips("advanced") : allFilters ? () => onClearChips(true) : deliveryPanel ? onClearDelivery : () => onClearChips("other")}
      // «מתי?» leads the filter panel; the place panel holds only the place.
      place={place} placeFirst={allFilters}
      day={deliveryPanel === true ? null : filters.available_on ?? ""} onDay={onWhen}
      align="start"
    />
  );

  // MEH-3080: the grid shows the whole catalog (no category, place or chip), so
  // its total is the number of businesses /producers lists.
  const unfiltered =
    filters.category.length === 0 && !filters.available_on && !cityActive && !geoActive && !Object.values(chips || {}).some(Boolean);
  // MEH-3821: the skeleton is for the first load only. A filter change (city,
  // day, category) keeps the current results on screen, dimmed, until the new
  // set arrives — as Nielsen Norman's faceted-search guidance does. Swapping
  // them for 8 skeleton cards collapsed the grid and shot the mini-map up and
  // back down (≈ 0.4 CLS on a phone, after the tap's 500 ms grace).
  const [paintedOnce, setPaintedOnce] = useState(!producersLoading);
  if (!producersLoading && !paintedOnce) setPaintedOnce(true);
  // An empty state is not kept: its copy names the old filter («no delivery to
  // A» while B loads). It gives way to the skeleton, as before.
  const showSkeleton = producersLoading && (!paintedOnce || producers.length === 0 || retryFeed !== null);
  // MEH-4467: these rows answer another filter, so they are not shown.
  const feedFailed = retryFeed !== null && !producersLoading;
  const showResultCount = !showSkeleton && !producersLoading && !unfiltered && producers.length > 0;
  // MEH-3080: the counter's row is held (its text hidden) while a filtered set
  // loads over the dimmed results. Drawing the row only when the set arrived
  // pushed every card below it down by one row under a reader who had already
  // scrolled to them (CLS 0.43 at 320px, spec 58's fulfillment-picker test).
  const canSort = hasHomeOrder(producersTotal, feedFailed);
  const holdResultCount = !showSkeleton && !feedFailed && !unfiltered && producers.length > 0;
  // MEH-3080: a new result set is new cards, not the old cards moved. Keyed by
  // the filters the shown set answers (updated when its load ends, so the
  // dimmed old set keeps its nodes meanwhile, and «load more» keeps them
  // too), the grid mounts the new set in place. Reused nodes made every card
  // that changed position a layout shift under a reader scrolled into the
  // list (CLS 0.45 at 320px when 12 results became 5, spec 58).
  const resultSetKey = JSON.stringify([filters.category, cityActive || "", Boolean(geoActive), chips || {}, unfiltered]);
  const [shownSet, setShownSet] = useState({ key: resultSetKey, unfiltered });
  if (!producersLoading && shownSet.key !== resultSetKey) setShownSet({ key: resultSetKey, unfiltered });
  // «עכשיו בעונה» stands inside the whole list, and in the same slot of its
  // skeleton, so it does not jump when the cards arrive. A filtered list or a
  // short one is not cut in the middle: the row follows it.
  // A shelf keeps two in a row, also inside a list shown as large cards.
  const seasonRow = seasonRowOf(inSeason).length > 0
    ? (
      <FollowsCardView.Provider value={false}>
        <HomeSeasonalNow producers={inSeason} shownIds={visibleProducers.map((p) => p.id)} />
      </FollowsCardView.Provider>
    )
    : null;
  // Without a heading the cards after the row read as «in season» too.
  const seasonSlot = (/** @type {boolean} */ cardsFollow) => seasonRow && (
    <>
      {seasonRow}
      {cardsFollow && <SectionHeading className="mt-10 -mb-2" data-testid="home-more-heading">{t("home.producers.more_heading")}</SectionHeading>}
    </>
  );
  const seasonInSkeleton = showSkeleton && unfiltered;
  const seasonInGrid = !showSkeleton && !feedFailed && shownSet.unfiltered && visibleProducers.length >= SEASON_ROW_AFTER;
  // MEH-2537: focus under the sticky «סינון» — lib/keep-focused-chip-clear.js.
  return (
    // MEH-2712: pb-8 so the gap to the mini-map below is 56px on phones, not
    // ~104px. MEH-2747: the mini-map follows this grid on desktop too now, so
    // the same pb-8 applies there (pb-8 + the map's md:mt-12 = 80px, the
    // spacing desktop had below this grid before).
    <section id="producers-grid" data-home-discovery=""
      style={/** @type {import("react").CSSProperties} */ ({"--home-controls-height": controlsHeight + "px"})}
      className="max-w-7xl mx-auto px-4 pb-8 scroll-mt-[var(--chrome-top,64px)]">
      {/* MEH-2394: the first-visit coach-mark tour (step 0 here, step 1 by the
          chips, steps 2–3 on the bottom nav) is gone. On a first visit it was
          the THIRD thing asking for attention above the content, after the
          cookie banner and the city banner, and it explained what the cards
          and chips already show. Google / Yelp / Airbnb run no coach-mark tour
          on a listing page. */}
      <SectionHeading className="sr-only">
        {t("home.producers.heading")}
      </SectionHeading>
      {/* MEH-2173: every attribute axis filters THIS grid in place, from one
          grouped FilterSheet (Baymard: a chip toolbar stops giving an overview
          past 6-8 filter types). Same panel as /map and /producers. */}
      <div id="home-discovery-start" className="scroll-mt-[var(--chrome-top,64px)]" />
      {/* City and «סינון» are in home's search bar at every width (HomeHero,
          DiscoverySearchBar; ADR-046 row 3). This row is the fallback for a
          page without the header's discovery chrome. */}
      {unifiedMobile && filterSheet}
      {!unifiedMobile && <div ref={setFilterBand}
        data-top-bar="always"
        className={`${DISCOVERY_PINNED} -mx-4 px-4 py-1.5 mb-2`}
        data-home-filter-fallback=""
        data-testid="home-filter-bar">
      <DiscoveryBar pinned={false} testId="home-filter-row" slots={{ city: "flex-1" }}
        city={<>
        {locationControl || <HomeLocationControl {...locationControlProps}
          onPickCity={() => openFilterPanel(true)} combined
          detailLabel={daysActive.length > 1 ? t("home.producers.days_chip_more", { day: daysActive[0], count: daysActive.length - 1 }) : daysActive[0]}
          daysLabel={daysActive.join(" · ")} deliveryActive={Boolean(chips?.has_delivery)}
          scopeLabel={cityActive ? (filters.cityIntent === "nearby" ? cityLabel(cityActive) : t("home.search.delivery_scope", { city: cityLabel(cityActive) })) : undefined}
          expanded={Boolean(filterSheetOpen && deliveryPanel)} />}
        </>}
        filter={<>
          <Pressable
            type="button"
            onClick={() => openFilterPanel(false)}
            aria-expanded={Boolean(filterSheetOpen && !deliveryPanel)}
            aria-controls="filter-sheet-panel"
            data-testid="home-filters-button"
            // REUSES: frontend/components/ProducersClient.jsx:775-787 — same
            // trigger, same inactive chip visuals, same inline count.
            className={`${FILTER_TRIGGER_CLASS} max-[359px]:px-2.5`}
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
          {filterSheet}
        </>} />
      </div>}
      {/* Location and fulfilment are independent filters, shown together in
          one summary. Each pill only clears the choice it represents. Keep
          the existing pre-hydration reserve for city-scoped deep links. */}
      <div data-home-filter-hide data-home-filter-reserve>
        {(geoActive || cityActive || tagChips.length > 0 || daysActive.length > 0 || filters.available_on) && (
          <AppliedFiltersRow className="mb-2" testId="home-active-filter-summary" note={<AppliedFiltersNote applied={tagChips} />}>
            <ActiveFilterChip geoActive={geoActive} cityActive={cityActive} cityIntent={filters.cityIntent} onClear={onClearLocation} />
            {/* Sapir 15/12: the day pill is the same AppliedFilterPill as every
                other applied filter, and «נקו הכל» ends the row as on /producers
                and /map (Airbnb, Etsy: one «clear all» beside the applied chips). */}
            {filters.available_on && <WhenPill date={filters.available_on} onRemove={() => onWhen("")} testId="home-active-filter-when" />}
            {daysActive.length > 0 && (
              <AppliedFilterPill label={daysActive.join(" · ")} onRemove={onClearDays}
                accessibleLabel={t("home.producers.clear_days_named", { days: daysActive.join(" · ") })}
                testId="home-active-filter-days" />
            )}
            <DiscoveryAppliedFilters data-chip-gate="none: remove-only applied filter labels" chips={tagChips} onRemove={onRemoveChip}
              pillTestId={(key) => `home-active-filter-${key}`} />
            {(tagChips.length > 0 || daysActive.length > 0 || filters.available_on) && (
              <Pressable type="button" onClick={() => onClearChips(true)} data-testid="home-clear-all"
                className="inline-flex items-center min-h-touch whitespace-nowrap text-primary text-xs text-link hover:opacity-80 transition">
                {t("producers.filters.clear_all")}
              </Pressable>
            )}
          </AppliedFiltersRow>
        )}
      </div>

      <HomeCategoryGrid
        ref={tilesRef}
        tiles={tiles}
        activeKeys={categoryRow.activeKeys}
        onClear={(key) => onCategorySelect(categoryRow.nextSelection(key))}
        hrefFor={(key) => discoveryListHref({
          city: cityActive || "", intent: filters.cityIntent || "delivery", days: daysActive, orderDate: filters.available_on,
          categoryIds: categoryRow.row.find((group) => group.key === key)?.ids ?? [],
        }, chips)}
      />
      {showCategoryFallback ? (
        <div data-testid="home-category-row" className="-mx-4 min-w-0">
          <p className="sr-only">{t("producers.filters.category_label")}</p>
          <ChipScrollRow variant="category" data-chip-gate="visibleCategories" chips={categoryChips}
            activeKeys={categoryRow.activeKeys} onChipClick={selectCompactCategory} className="px-4" />
        </div>
      ) : tiles.length > 0 && (
        <div
          data-testid="home-category-sticky"
          data-top-bar="always"
          className={`${unifiedMobile
            ? "top-[calc(var(--chrome-top,64px)+var(--home-rail-height,52px))]"
            : "top-[calc(var(--chrome-top,64px)+var(--home-controls-height,54px)+var(--home-rail-height,52px))]"} sticky z-20 -mx-4 h-0 pointer-events-none`}
          style={railHeight ? /** @type {React.CSSProperties} */ ({ "--home-rail-height": `${railHeight}px` }) : undefined}>
          <div
            data-testid="home-category-row"
            ref={setCompactRail}
            data-home-category-overlay=""
            data-shown={showCompactCategories ? "true" : "false"}
            inert={!showCompactCategories}
            className="floating-fade-under floating-fade-under-md absolute inset-x-0 bottom-0 bg-background py-1">
            <p className="sr-only">{t("producers.filters.category_label")}</p>
            <ChipScrollRow variant="category" data-chip-gate="visibleCategories" chips={categoryChips}
              activeKeys={categoryRow.activeKeys} onChipClick={selectCompactCategory} className="px-4" />
          </div>
        </div>
      )}

      {/* How many, and on a phone how to look at them (BusinessListBar.jsx). From
          md up the count shows only on a narrowed list, «מיון» stands there as on
          /producers (Sapir 31/12), and the map is «מפה» in the site's bar.
          The whole bar waits with the list, not only the count: left empty, its
          margin (and md:min-h-11) pushed the skeleton down. On a phone it takes
          back part of the category row's own margin: since the two controls are
          one drawn pill, the whole of it made the pill touch the names above
          and the first card below (Sapir 02/01/2027). */}
      <BusinessListBar
        mapHref={scopedMapHref}
        attrs={{ "data-home-filter-hide": "" }}
        className={`max-md:-mt-2 mb-2 ${holdResultCount || canSort ? "md:min-h-11" : "md:hidden"}`}
        data-testid="home-results-toolbar"
        sort={canSort && <LandingSort filterQuery={scopedListHref.split("?")[1] ?? ""} ratingEnabled={ratingEnabled} />}
      >
        {producersTotal > 0 && !feedFailed && (
          <p className={`text-sm text-fg-muted ${showSkeleton || producersLoading ? "invisible" : ""} ${showResultCount ? "" : "md:invisible"}`} data-testid="producers-counter" aria-live="polite">
            <ListCount loaded={visibleCount} total={producersTotal} />
          </p>
        )}
      </BusinessListBar>

      <div data-home-filter-pending data-testid="home-filter-pending">
        <SkeletonProducerGrid followsView count={4} />
      </div>

      {showSkeleton ? (
        <div data-home-filter-hide>
          {/* MEH-3080: one first page of cards, so the cards replace it in place. */}
          <SkeletonProducerGrid followsView count={HOME_FIRST_PAGE} slot={seasonInSkeleton ? seasonSlot(true) : null} slotAfter={SEASON_ROW_AFTER} />
        </div>
      ) : feedFailed ? (
        <ListLoadError message={t("map.errors.load_failed")} onRetry={retryFeed} testId="home-producers-load-error" />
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
          {/* MEH-2634: the first-visit "tap the heart" hint is gone. It was the
              third green box a first-time visitor met (cookie banner, city
              banner, this) and taught a feature nobody had asked for yet. The
              grid no longer receives `showNewUserHint`; the hint state in
              use-home-page.js is now unread (cleanup = MEH-3167 follow-up). */}
          {/* Content rows stretch their own cards, not every earlier row.
              Appending a tall row must not move cards the reader already saw.
              Result cards are visible immediately; only decorative sections
              may replay a reveal when an observer or the route remounts. */}
          <BusinessCardGrid key={shownSet.key} columns="home" data-testid="home-producers-grid">
            {visibleProducers.map((p, idx) => (
              <Fragment key={p.id}>
                {startsArrangement(visibleProducers, idx) && <ArrangementHeading className="col-span-full mt-2" />}
                <ProducerCard producer={p} referrer="home" imageDecoding={skipReveal ? "sync" : undefined} />
                {/* By DOM position, never by CSS placement (VisualOrderGuard),
                    so it is drawn once and read where it is seen. */}
                {seasonInGrid && seasonRow && idx === SEASON_ROW_AFTER - 1 && (
                  <div className="col-span-full my-4 min-w-0" data-testid="home-season-slot">{seasonSlot(visibleProducers.length > SEASON_ROW_AFTER)}</div>
                )}
              </Fragment>
            ))}
          </BusinessCardGrid>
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
                {/* Sapir 15/12: «בראשון או בשני», not «בראשון · שני» (one preposition
                    stuck to a dotted list). */}
                {t("home.producers.day_empty_suggestion", {
                  day: daysActive.map((day) => t("home.producers.day_in", { day }))
                    .join(` ${t("home.producers.day_or")} `),
                  city: cityLabel(filters.delivery_city),
                })}{" "}
                <Pressable
                  type="button"
                  onClick={onClearDays}
                  className="text-link text-primary hover:text-primary-dark transition font-medium"
                >
                  {t("home.producers.day_empty_clear_cta")}
                </Pressable>
              </p>
            </div>
          )}
          {!producers.length && !producersLoading && cityActive && chips.has_delivery && !chips.pickup_points && onFulfillmentChange && (
            <div className="mb-4 flex justify-center">
              <Button variant="outlined" size="sm" onClick={() => onFulfillmentChange("pickup")}>
                {t("home.location.try_pickup", { city: cityLabel(cityActive) })}
              </Button>
            </div>
          )}
          {/* MEH-1487: region fallback — when a city filter returned 0 but the
              city belongs to a region, show the businesses that deliver
              anywhere in that region. Editorial discovery framing, not a
              delivery-eligibility check. Replaces the generic empty state. */}
          {producers.length === 0 && regionFallback?.producers?.length > 0 && (
            <div data-testid="region-fallback">
              <Heading level={3} size={3} className="mb-4">
                {/* MEH-2197: when the DAY filter is what zeroed the grid, the
                    city itself is served — the old header would falsely claim
                    it is not. Cause-aware variant, region only. */}
                {daysActive.length > 0
                  ? t("home.producers.region_fallback_header_days", {
                      region: cityLabel(regionFallback.regionName),
                    })
                  : t("home.producers.region_fallback_header", {
                      city: cityLabel(filters.delivery_city),
                      region: cityLabel(regionFallback.regionName),
                    })}
              </Heading>
              <div className="grid grid-cols-2 gap-3 md:gap-6 lg:grid-cols-4">
                {regionFallback.producers.map((p) => {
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
                    <div
                      key={p.id}
                      /* The caption takes a row of its own under the card's
                         three (globals.css «Align within each row only»): a
                         plain sibling once fell outside the cell and onto the
                         row below. */
                      data-card-caption={captionDays === null ? undefined : ""}
                    >
                      {captionDays === null ? (
                        card
                      ) : (
                        <>
                          {card}
                          <p className="text-sm text-fg-muted mt-1" data-testid="fallback-day-caption">
                            {captionDays.length > 0
                              ? t("home.producers.fallback_day_caption", {
                                  city: cityLabel(filters.delivery_city),
                                  days: captionDays.join(" · "),
                                })
                              : t("home.producers.fallback_day_caption_flexible", {
                                  city: cityLabel(filters.delivery_city),
                                })}
                          </p>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {/* MEH-2197: daysActive guard — a day-zero result already renders the
              compact day block above; without this the two empty states stack. */}
          {producers.length === 0 && daysActive.length === 0 && !(regionFallback?.producers?.length > 0) && (
            <div className="text-center py-6 md:py-10" data-testid="empty-generic">
              <IconCircle as="div" size="lg" className="mb-3" aria-hidden="true">
                <Leaf size={32} className="text-primary" />
              </IconCircle>
              {/* MEH-1085 (DISC-07): cause-aware branch — a category-filtered
                  zero-result names the category as the cause and clears it in
                  place; only the geographic case escapes to /map. */}
              <Heading level={3} size={3} className="mb-2">
                {t(filters.category.length ? "home.producers.empty_heading_category" : filters.available_on ? "producers.empty.no_open_on_date" : tagChips.length && !cityActive && !geoActive ? "home.producers.empty_heading_filters" : "home.producers.empty_heading")}
              </Heading>
              {/* A category's or a date's heading and its button say it all. */}
              {filters.category.length || filters.available_on ? (
                <EmptyWayOut t={t} byCategory={filters.category.length > 0} onAllCategories={onClearCategory} onAllDays={() => onWhen("")} />
              ) : (
                <>
                  <p className="text-fg-muted mb-5 max-w-md mx-auto">{t("home.producers.empty_subtext")}</p>
                  <Link
                    href={geoActive ? "/map" : scopedMapHref}
                    className={buttonLook("primary", "lg")}
                  >
                    {t("home.producers.explore_map")}
                  </Link>
                </>
              )}
              {/* MEH-2827 PR 4: nothing here → someone may know a business that
                  belongs here. Carries the active city so the form starts there. */}
              <div className="mt-4">
                <Link
                  href={filters.delivery_city ? `/recommend?city=${encodeURIComponent(filters.delivery_city)}` : "/recommend"}
                  data-testid="recommend-link-home-empty"
                  className="inline-flex items-center gap-1 min-h-touch text-sm font-semibold text-primary hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {t("nav.footer.recommend")}
                  <ArrowLeft size={16} className="ltr:rotate-180" aria-hidden="true" />
                </Link>
              </div>
            </div>
          )}
          {hasMore && (
            <div className="mt-5 flex justify-center" data-testid="home-results-more">
              {/* MEH-1387: one expansion max — at the cap (reached by clicking
                  or restored from sessionStorage) the button becomes a link to
                  the full /producers listing, with the same compact button style. */}
              {/* MEH-3080: both say how many. The button names the cards it adds;
                  the link keeps the supported scope so the full listing
                  continues the same search. GPS stays private to the map/home. */}
              {visibleCount >= LOAD_MORE_CAP ? (
                <Link
                  href={scopedListHref}
                  data-testid="home-full-results-link"
                  className={SHOW_MORE_COMPACT_CLASSES}
                >
                  <MarkedText mark="next">
                    {unfiltered
                      ? t("home.producers.all_businesses_count", { count: producersTotal })
                      : t("home.producers.all_businesses")}
                  </MarkedText>
                </Link>
              ) : (
                <ShowMore
                  onClick={onLoadMore}
                  label={t("home.producers.load_more", {
                    count: Math.min(visibleCount + HOME_FIRST_PAGE, LOAD_MORE_CAP, producersTotal) - visibleCount,
                  })}
                />
              )}
            </div>
          )}
        </div>
      )}
      {/* A filtered list, or fewer than eight businesses: the row follows it. */}
      {!seasonInGrid && !seasonInSkeleton && seasonRow && <div className="mt-8" data-home-filter-hide>{seasonRow}</div>}
      <div className="relative" aria-hidden="true">
        <div ref={resultsEndRef} className="absolute inset-x-0 bottom-0 h-px pointer-events-none" data-testid="home-results-end" />
      </div>
    </section>
  );
}
