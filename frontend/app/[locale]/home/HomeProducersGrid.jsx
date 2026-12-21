// @ts-check
"use client";

import { Link } from "@/i18n/navigation";
import { useRevealSkip } from "@/lib/route-memory";
import { ArrowLeft, Faders, Info, Leaf } from "@phosphor-icons/react";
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
import { CATEGORIES_PAGE_PATH } from "@/lib/categories-page"; // MEH-4615
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-3748
import DiscoveryAppliedFilters from "@/components/DiscoveryAppliedFilters";
import { ActiveFilterChip } from "@/app/[locale]/home/ActiveFilterChip";
// MEH-2173: the same grouped sheet /map and /producers mount. Its chip SET is
// a prop (MEH-1862), so no widening was needed for a third surface.
import FilterSheet from "@/components/FilterSheet";
import { discoveryFulfillmentMode, discoveryListHref, producersToMapQuery } from "@/lib/filter-url";
import DiscoveryEntryRow from "@/components/DiscoveryEntryRow";
import DiscoveryBar from "@/components/DiscoveryBar";
import DiscoveryMapLink from "@/components/DiscoveryMapLink";
// MEH-1825: the day row is shared with /producers — one definition in components/.
import DiscoveryLocationFilters from "@/components/DiscoveryLocationFilters";
import HomeLocationControl from "./HomeLocationControl";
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
import ShowMore, { SHOW_MORE_COMPACT_CLASSES } from "@/components/ui/ShowMore";
import { useMountMoment } from "@/lib/use-client-store";
import Pressable from "@/components/ui/Pressable";
import { FILTER_TRIGGER_CLASS } from "@/components/ui/discovery-chip";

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
  // prop renders an empty day axis instead of throwing on .length. Mirrors the
  // same tolerance in DeliveryDayRow.
  daysActive = [],
  onClearDays,
  onSelectDay,
  onSelectDayCity,
  onNearMe,
  geoEmptyNotice,
  regionFallback,
  // MEH-3080 (11/12): the page's one location question (HomeLocationControl),
  // drawn between the heading and the filter row.
  locationControl = null,
  locationControlProps = null,
  // MEH-3080 (11/12): the trust band, drawn after the first four businesses.
  afterFirstRow = null,
}) {
  const t = useTranslations();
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
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      document.getElementById("home-discovery-start")?.scrollIntoView?.({ block: "start", behavior: reduce ? "auto" : "smooth" });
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
  const sheetOnlyCount = tagChips.filter((chip) => chip.key !== "has_delivery").length;
  const mobileScope = cityActive
    ? [cityActive, ...daysActive].join(" · ")
    : geoActive ? t("home.location.near_me") : undefined;
  const transferableScope = { city: cityActive || "", intent: filters.cityIntent || "delivery", days: daysActive, categoryIds: filters.category };
  const scopedListHref = discoveryListHref(transferableScope, chips);
  const scopedMapHref = `/map${producersToMapQuery({
    chips, categoryKeys: [...categoryRow.activeKeys], scope: transferableScope,
  })}`;
  const mapKeepsScope = scopedMapHref !== "/map";
  const unifiedMobile = useMobileDiscoveryToolbar({
    route: "/", filterLabel: t("filters.button"), scopeLabel: mobileScope, open: Boolean(filterSheetOpen),
    locationLabel: cityActive || (geoActive ? t("home.location.near_me") : null),
    onLocation: onPickLocation, mapHref: mapKeepsScope ? scopedMapHref : undefined,
    onOpen: () => openFilterPanel("advanced"),
    count: tagChips.filter(chip => chip.key !== "has_delivery" && chip.key !== "pickup_points").length,
  });
  // Mobile chrome already owns the filters. Do not count its hidden backup row when
  // deciding if the photo tiles have actually cleared the visible header.
  const [tilesRef, tilesPassed] = useScrolledPast(filterHeight, { mobileToolbar: unifiedMobile });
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
  const [resultsEndRef, resultsEndPassed] = useScrolledPast(filterHeight, {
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
  const dayOptions = filterSheetOpen && deliveryPanel && !advanced && (
    <DiscoveryLocationFilters showHeading={allFilters} city={cityActive} days={daysActive} onSelectCity={onSelectDayCity}
      onSelectDay={onSelectDay} onClearDays={onClearDays} combined
      onClearCity={allFilters && (cityActive || geoActive) ? onClearLocation : undefined}
      savedCity={locationControlProps?.userCity} onNearMe={onNearMe} onNearMeSuccess={onCloseFilterSheet} />
  );

  // MEH-3080: the grid shows the whole catalog (no category, place or chip), so
  // its total is the number of businesses /producers lists.
  const unfiltered =
    filters.category.length === 0 && !cityActive && !geoActive && !Object.values(chips || {}).some(Boolean);
  const categoryMapAction = !showCategoryFallback && tiles.length > 0;
  // MEH-2537: where the day chip's panel opens — a node BELOW the filter row,
  // keeping the disclosure out of the toolbar layout. State, not a
  // ref, so the chip re-renders with the node once it exists.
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
  const showResultCount = !showSkeleton && !producersLoading && !unfiltered && producers.length > 0;
  // MEH-3080: the counter's row is held (its text hidden) while a filtered set
  // loads over the dimmed results. Drawing the row only when the set arrived
  // pushed every card below it down by one row under a reader who had already
  // scrolled to them (CLS 0.43 at 320px, spec 58's fulfillment-picker test).
  const holdResultCount = !showSkeleton && !unfiltered && producers.length > 0;
  // MEH-3080: a new result set is new cards, not the old cards moved. Keyed by
  // the filters the shown set answers (updated when its load ends, so the
  // dimmed old set keeps its nodes meanwhile, and «load more» keeps them
  // too), the grid mounts the new set in place. Reused nodes made every card
  // that changed position a layout shift under a reader scrolled into the
  // list (CLS 0.45 at 320px when 12 results became 5, spec 58).
  const resultSetKey = JSON.stringify([filters.category, cityActive || "", Boolean(geoActive), chips || {}]);
  const [shownSetKey, setShownSetKey] = useState(resultSetKey);
  if (!producersLoading && shownSetKey !== resultSetKey) setShownSetKey(resultSetKey);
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
    <section id="producers-grid" data-home-discovery=""
      style={/** @type {import("react").CSSProperties} */ ({"--home-controls-height": filterHeight + "px"})}
      className="max-w-7xl mx-auto px-4 pb-8">
      {/* MEH-2394: the first-visit coach-mark tour (step 0 here, step 1 by the
          chips, steps 2–3 on the bottom nav) is gone. On a first visit it was
          the THIRD thing asking for attention above the content, after the
          cookie banner and the city banner, and it explained what the cards
          and chips already show. Google / Yelp / Airbnb run no coach-mark tour
          on a listing page. */}
      <SectionHeading className="sr-only">
        {t("home.producers.heading")}
      </SectionHeading>
      {/* MEH-4615 (#6747): «כל הקטגוריות», the Wolt «see all» beside the one
          category row, and only with it. Server-rendered with the row. */}
      {tiles.length > 0 && (
        <div className="flex justify-end mb-3">
          <Link prefetch={false} {...intent(CATEGORIES_PAGE_PATH)} href={CATEGORIES_PAGE_PATH} data-testid="home-all-categories-link" className="tap-area shrink-0 whitespace-nowrap text-primary hover:underline rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            {t("producers.filters.category_all")}
          </Link>
        </div>
      )}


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
      {/* These same two controls stay with the results. No copy of the
          toolbar is mounted when the category tiles scroll away. */}
      <div id="home-discovery-start" className="scroll-mt-[var(--chrome-top,64px)]" />
      <div ref={setFilterBand}
        className={`max-lg:sticky max-lg:top-[var(--chrome-top,64px)] max-lg:z-30 -mx-4 px-4 py-1.5 mb-2 bg-background ${unifiedMobile ? "hidden md:block" : ""}`}
        data-home-filter-fallback=""
        data-testid="home-filter-bar">
      {/* MEH-3080 (Sapir 15/12): the shared discovery bar, city then «סינון»
          at the row's start as on every discovery page (the city had sat at
          one edge and «סינון» in the middle). */}
      <DiscoveryBar testId="home-filter-row" slots={{ city: "flex-1" }}
        city={<>
        {/* MEH-3080 (Sapir 15/12): the same row as the phone hero, opening the
            same location dialog. The desktop bar used to say «עיר ומשלוח» and
            open a panel of its own. A test that passes its own control keeps it. */}
        {locationControl || (unifiedMobile ? (
            <DiscoveryEntryRow city={cityActive} near={geoActive} loading={Boolean(locationControlProps?.geoLoading)}
              fulfillment={discoveryFulfillmentMode(chips)} onPick={onPickLocation} testId="home-bar-location" chip />
        ) : <HomeLocationControl {...locationControlProps}
          onPickCity={() => openFilterPanel(true)} combined
          detailLabel={daysActive.length > 1 ? t("home.producers.days_chip_more", { day: daysActive[0], count: daysActive.length - 1 }) : daysActive[0]}
          daysLabel={daysActive.join(" · ")} deliveryActive={Boolean(chips?.has_delivery)}
          scopeLabel={cityActive ? (filters.cityIntent === "nearby" ? cityActive : t("home.search.delivery_scope", { city: cityActive })) : undefined}
          expanded={Boolean(filterSheetOpen && deliveryPanel)} />)}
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
          <FilterSheet
            open={filterSheetOpen}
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
            onClearAll={advanced ? () => onClearChips("advanced") : allFilters ? () => onClearChips(true) : deliveryPanel ? onClearDelivery : () => onClearChips("other")}
            // Delivery days live with the place, in the delivery panel behind
            // the place pill (when goes with where, as Airbnb's search bar);
            // the generic «סינון» holds no delivery. The header's advanced
            // sheet keeps them beside its city (HomeDiscoverySeam). With no
            // town yet the day chip still shows and asks for one in place
            // (MEH-1771: the day axis is reachable before a city); a near-me
            // fix or pickup-only has no delivery days, so it shows none.
            beforeGroups={advanced && !geoActive && !chips.pickup_points ? (
              <DiscoveryLocationFilters city={cityActive} days={daysActive} onSelectDay={onSelectDay} onClearDays={onClearDays}
                onSelectCity={onSelectDayCity} />
            ) : allFilters && dayOptions}
            serviceExtra={!allFilters && dayOptions}
            align="start"
          />
        </>} />
      </div>
      {/* Location and fulfilment are independent filters, shown together in
          one summary. Each pill only clears the choice it represents. Keep
          the existing pre-hydration reserve for city-scoped deep links. */}
      <div data-home-filter-hide data-home-filter-reserve>
        {(geoActive || cityActive || tagChips.length > 0 || daysActive.length > 0) && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5" data-testid="home-active-filter-summary" aria-live="polite">
            <ActiveFilterChip geoActive={geoActive} cityActive={cityActive} cityIntent={filters.cityIntent} onClear={onClearLocation} />
            {/* Sapir 15/12: the day pill is the same AppliedFilterPill as every
                other applied filter, and «נקו הכל» ends the row as on /producers
                and /map (Airbnb, Etsy: one «clear all» beside the applied chips). */}
            {daysActive.length > 0 && (
              <AppliedFilterPill label={daysActive.join(" · ")} onRemove={onClearDays}
                accessibleLabel={t("home.producers.clear_days_named", { days: daysActive.join(" · ") })}
                testId="home-active-filter-days" />
            )}
            <DiscoveryAppliedFilters data-chip-gate="none: remove-only applied filter labels" chips={tagChips} onRemove={onRemoveChip}
              pillTestId={(key) => `home-active-filter-${key}`} />
            {(tagChips.length > 0 || daysActive.length > 0) && (
              <Pressable type="button" onClick={() => onClearChips(true)} data-testid="home-clear-all"
                className="inline-flex items-center min-h-touch text-primary text-xs underline hover:opacity-80 transition">
                {t("producers.filters.clear_all")}
              </Pressable>
            )}
          </div>
        )}
      </div>

      <HomeCategoryGrid
        ref={tilesRef}
        tiles={tiles}
        activeKeys={categoryRow.activeKeys}
        onClear={(key) => onCategorySelect(categoryRow.nextSelection(key))}
        hrefFor={(key) => discoveryListHref({
          city: cityActive || "", intent: filters.cityIntent || "delivery", days: daysActive,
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
          className={`${unifiedMobile
            ? "max-md:top-[var(--chrome-top,64px)] md:max-lg:top-[calc(var(--chrome-top,64px)+var(--home-controls-height,54px))]"
            : "max-lg:top-[calc(var(--chrome-top,64px)+var(--home-controls-height,54px))]"} max-lg:sticky max-lg:z-20 -mx-4 h-0 pointer-events-none lg:hidden`}>
          <div
            data-testid="home-category-row"
            ref={setCompactRail}
            data-home-category-overlay=""
            data-shown={showCompactCategories ? "true" : "false"}
            inert={!showCompactCategories}
            className="absolute inset-x-0 top-0 bg-background py-1">
            <p className="sr-only">{t("producers.filters.category_label")}</p>
            <ChipScrollRow variant="category" data-chip-gate="visibleCategories" chips={categoryChips}
              activeKeys={categoryRow.activeKeys} onChipClick={selectCompactCategory} className="px-4" />
          </div>
        </div>
      )}

      {/* The map: from md up the same floating pill as /producers (Sapir 15/12,
          decision card «כפתור צף למטה במרכז»: one map pattern on every
          discovery list, Airbnb-style), so desktop no longer has a row holding
          only a «מפה» pill. On a phone the bottom nav has the map; the inline
          pill stays only as the fallback when category tiles are unavailable. */}
      <DiscoveryMapLink
        href={mapKeepsScope ? scopedMapHref : "/map"}
        label={t(mapKeepsScope ? "home.producers.scoped_map_link" : "home.producers.map_link")}
        testId="home-map-link"
        floating
      />
      <div className={`mb-2 flex-wrap items-center justify-between gap-x-3 ${holdResultCount ? "flex md:min-h-11" : !categoryMapAction ? "flex md:hidden" : "hidden"}`}
        data-testid="home-results-toolbar">
        <div>
          {holdResultCount && (
            <p className={`text-sm text-fg-muted ${showResultCount ? "" : "invisible"}`} data-home-filter-hide data-testid="producers-counter" aria-live="polite">
              {t("home.producers.counter", { shown: Math.min(visibleCount, producersTotal), total: producersTotal })}
            </p>
          )}
        </div>
          {!categoryMapAction && (
            <span className="md:hidden">
              <DiscoveryMapLink
                href={mapKeepsScope ? scopedMapHref : "/map"}
                label={t(mapKeepsScope ? "home.producers.scoped_map_link" : "home.producers.map_link")}
                testId="home-map-link-phone"
              />
            </span>
          )}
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
          {/* MEH-2634: the first-visit "tap the heart" hint is gone. It was the
              third green box a first-time visitor met (cookie banner, city
              banner, this) and taught a feature nobody had asked for yet. The
              grid no longer receives `showNewUserHint`; the hint state in
              use-home-page.js is now unread (cleanup = MEH-3167 follow-up). */}
          {/* Content rows stretch their own cards, not every earlier row.
              Appending a tall row must not move cards the reader already saw.
              Result cards are visible immediately; only decorative sections
              may replay a reveal when an observer or the route remounts. */}
          <div key={shownSetKey} className="grid grid-cols-2 gap-3 md:gap-6 lg:grid-cols-4" data-testid="home-producers-grid">
            {visibleProducers.map((p, idx) => (
              <Fragment key={p.id}>
                <ProducerCard producer={p} referrer="home" imageDecoding={skipReveal ? "sync" : undefined} />
                {/* MEH-3080 (11/12): the trust band follows the first four
                    businesses: one row from lg, two rows of two on a phone.
                    By DOM position, never by CSS placement (VisualOrderGuard),
                    so it is drawn once and read where it is seen. */}
                {bandInGrid && afterFirstRow && idx === FIRST_ROW - 1 && (
                  <div className="col-span-2 lg:col-span-4" data-testid="home-trust-band">{afterFirstRow}</div>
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
                {/* Sapir 15/12: «בראשון או בשני», not «בראשון · שני» (one preposition
                    stuck to a dotted list). */}
                {t("home.producers.day_empty_suggestion", {
                  day: daysActive.map((day) => t("home.producers.day_in", { day }))
                    .join(` ${t("home.producers.day_or")} `),
                  city: filters.delivery_city,
                })}{" "}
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
          {!producers.length && !producersLoading && cityActive && chips.has_delivery && !chips.pickup_points && onFulfillmentChange && (
            <div className="mb-4 flex justify-center">
              <Pressable type="button" onClick={() => onFulfillmentChange("pickup")}
                className="focus-ring min-h-touch rounded-full border border-primary px-4 text-sm font-semibold text-primary">
                {t("home.location.try_pickup", { city: cityActive })}
              </Pressable>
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
                      /* ProducerCard's own root is `h-full` (ProducerCard.jsx:306),
                         so a caption added as a plain sibling here is pushed OUTSIDE
                         the grid cell and collides with the row below — measured at
                         375 on the first capture of this ticket. The captioned cell
                         becomes a flex column so the card grows and the caption keeps
                         its own space inside the cell. The uncaptioned cell keeps the
                         exact markup it had before this ticket. */
                      className={captionDays === null ? "h-full" : "h-full flex flex-col"}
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
              <div className="inline-flex items-center justify-center size-14 rounded-full bg-green-50 mb-3" aria-hidden="true">
                <Leaf size={32} className="text-primary" />
              </div>
              {/* MEH-1085 (DISC-07): cause-aware branch — a category-filtered
                  zero-result names the category as the cause and clears it in
                  place; only the geographic case escapes to /map. */}
              <h3 className="font-headline-md text-xl font-bold text-text mb-2">
                {t(filters.category.length ? "home.producers.empty_heading_category" : tagChips.length && !cityActive && !geoActive ? "home.producers.empty_heading_filters" : "home.producers.empty_heading")}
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
                  href={geoActive ? "/map" : scopedMapHref}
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
                  {unfiltered
                    ? t("home.producers.all_businesses_count", { count: producersTotal })
                    : t("home.producers.all_businesses")}
                </Link>
              ) : (
                <ShowMore
                  size="compact"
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
      {/* Fewer than four businesses: the band follows the list. */}
      {!bandInGrid && !bandInSkeleton && afterFirstRow && <div className="mt-8">{afterFirstRow}</div>}
      <div className="relative" aria-hidden="true">
        <div ref={resultsEndRef} className="absolute inset-x-0 bottom-0 h-px pointer-events-none" data-testid="home-results-end" />
      </div>
    </section>
  );
}
