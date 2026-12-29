// @ts-check
import { useCallback, useMemo, useState } from "react";
import { useTranslations } from "next-intl";

import DiscoveryAppliedFilters, { AppliedFiltersNote } from "@/components/DiscoveryAppliedFilters";
import ChipScrollRow from "@/components/ChipScrollRow";
import { resolveCategoryGlyph } from "@/lib/category-registry";
import DeliveryContextBanner from "./DeliveryContextBanner";
import DiscoveryBar from "@/components/DiscoveryBar";
import PromotedServiceChips from "@/components/PromotedServiceChips";
import { SERVICE_CHIP_KEYS } from "@/lib/map-chips";
import { useMobileDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import { useMediaQuery } from "@/lib/use-client-store";
import { useFacetCounts } from "@/lib/use-facet-counts";
import Pressable from "@/components/ui/Pressable";
import dynamic from "next/dynamic";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";

// Loaded on the first open, like the events page (keeps it out of /map's first-load JS, spec 60).
const FilterSheet = dynamic(windowChunk(() => import("@/components/FilterSheet"), "FilterSheet"), { ssr: false, loading: WindowLoading });

/**
 * The /map filter bar: the category chips, a tag list of what is applied, and
 * the «סינון» panel. The panel and the city are opened from the header's bar
 * (city · search · «סינון»), as on every list page. The desktop and mobile
 * shells each mount their own bar; only the shown one registers.
 *
 * Props are state and handlers from useMapFilters. `onToggleChipClick` is
 * retained for the active-attribute tag row's per-tag removal (no longer
 * for an inline quick-chip row).
 */
export default function FilterChipsBar(allProps) {
  const { scopeLabel, searchQuery, onSearch, locationLabel, onLocation, savedCity, ...props } = allProps;
  const { singleRow = false } = props;
  const tFilters = useTranslations("filters");
  const [sheetOpen, setSheetOpen] = useState(false);
  const openSheet = useCallback(() => setSheetOpen(true), []);
  // Stable ref: a rerender with new facet values must not reset sheet focus.
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  // Both shells are mounted and CSS shows one, so only the shown one answers
  // the header's city and «סינון» (Sapir 26/12: the same bar at every width).
  const shown = (useMediaQuery("(min-width: 1024px)") === true) !== singleRow;
  const connected = useMobileDiscoveryToolbar({
    route: "/map",
    filterLabel: tFilters("button"),
    scopeLabel, searchQuery, onSearch, locationLabel, onLocation, savedCity,
    open: sheetOpen,
    onOpen: openSheet,
    count: props.activeFilterTags.length + Number(Boolean(props.chipState.site_orders)) + Number(Boolean(props.whenOn)),
    enabled: shown,
  });
  // A resize across lg swaps the shell; its open panel does not stay behind.
  if (sheetOpen && !shown) setSheetOpen(false);
  return <FilterChipsBarLayout {...props} sheetOpen={sheetOpen} closeSheet={closeSheet} connected={connected} />;
}

function FilterChipsBarLayout({
  visibleCategoryChips,
  chipState,
  // MEH-2170: the toggle chips FilterSheet offers on this mount — the diet
  // axes are gated from the mount snapshot (useMapFilters.visibleToggleChips).
  // undefined → FilterSheet's own default (every /map chip), so a caller that
  // does not pass it is unchanged.
  visibleToggleChips,
  onCategoryChipClick,
  onToggleChipClick,
  onSheetToggleChip,
  clearSheetFilters,
  resultCount,
  activeFilterTags,
  resetAllFilters,
  // MEH-2046 PR-6: the active city refinement, needed only to gate + address
  // the day-bridge banner below (Option C refined state = delivery + city).
  cityFilter,
  // MEH-2506: the mobile shell's distance-origin tag (MapClient
  // `mobileOriginTag`). It shares one row with the active-filter strip, ahead
  // of it, instead of opening a row of its own. It is not a filter: it stays
  // outside the strip (its testid, its live region, «נקו הכל»).
  originTag = null,
  committedScopePills = null,
  // Phone: category + service chips keep one scrolling rail. The legacy
  // trigger remains only where the shared Header does not supply it.
  singleRow = false,
  connected = false,
  mobileCitySearch = null,
  scopeDetails = null,
  // «מתי?» (MEH-4074): the panel's first topic.
  whenFilter = null,
  // The phone shell's sort, first in the sheet as on /producers.
  sortControl = null,
  matchingListLink = null,
  listLinkOnPhone = false,
  // MEH-4239: the params of the list on screen; null = no numbers.
  listParams = null,
  sheetOpen,
  closeSheet,
}) {
  const t = useTranslations();
  // MEH-1441: attach a 16px category glyph (via the chip's `glyphSlug`) to
  // each category chip at the render site — map-chips.js stays React-free (only
  // the string key lives there). "all" has no glyphSlug → text-only (reset). Memo
  // keyed on visibleCategoryChips (stable ref from useMapFilters) so a chipState
  // toggle re-render doesn't rebuild the glyph elements.
  // Category-tint: the chip's `iconColor` (declared in map-chips.js) flows
  // through the `{ ...chip }` spread to ChipScrollRow, which tints the glyph
  // only while the chip is INACTIVE (active stays white). No handling needed
  // here — it rides the spread.
  const categoryChipsWithIcons = useMemo(
    () =>
      visibleCategoryChips.map((chip) => {
        // MEH-2163: one total lookup. The "all" reset chip declares no glyphSlug
        // and stays text-only; an aggregate chip whose declared key is not in
        // the registry keeps the chip-row policy — NO icon rather than the
        // fallback glyph (same call as ProducersClient's category chips).
        if (chip.key === "all") return { ...chip, label: t("producers.filters.category_all") };
        if (!chip.glyphSlug) return chip;
        const { glyph: Glyph, isFallback } = resolveCategoryGlyph(chip.glyphSlug);
        return isFallback ? chip : { ...chip, icon: <Glyph size={16} /> };
      }),
    [visibleCategoryChips, t],
  );
  // MEH-2046 PR-6: Option C's REFINED state — the משלוח chip is on AND a city
  // was set (the optional refinement, MEH-2046 decision 1). Unscoped delivery
  // (chip on, no city) gets no banner — there is no single city to caption.
  const showDeliveryContextBanner = !!chipState.has_delivery && !!cityFilter;
  // MEH-2506: the strip renders either alone (mt-2 under the chips) or inside
  // the origin row, which owns the spacing — so `inRow` drops the margin.
  // MEH-3062: one builder for both placements (own row on desktop, after the
  // service chips on the phone) so the two cannot drift (frontend.md MEH-2776).
  const categoryRow = (className, trailing = null) => (
    <ChipScrollRow
      variant="category"
      data-chip-gate="visibleCategoryChips" chips={categoryChipsWithIcons}
      // MEH-1465: multi-select — pass the selected keys as a Set (ChipScrollRow
      // marks each selected chip, and "כל" only when none is).
      activeKeys={new Set(chipState.categoryKeys)}
      onChipClick={onCategoryChipClick}
      className={className}
      trailing={trailing}
    />
  );
  // A lit service (משלוח, איסוף עצמי, הזמנה במהמקור) is named in the tags at
  // every width: the header's city button shows the city alone.
  const activeTags = [...SERVICE_CHIP_KEYS.filter((key) => chipState[key]).map((key) => ({ key, kind: "toggle" })), ...activeFilterTags];
  const tagStrip = (inRow) =>
    activeTags.length > 0 && (
      <div
        data-testid="map-active-filter-tags"
        className={`${inRow ? "" : "mb-2 "}flex flex-wrap items-center gap-1.5`}
        aria-live="polite"
      >
        <DiscoveryAppliedFilters data-chip-gate="none: remove-only applied filter labels" chips={activeTags} onRemove={onToggleChipClick}
          pillTestId={() => "map-active-filter-tag"} />
        {activeTags.length > 0 && <Pressable
          type="button"
          onClick={resetAllFilters}
          data-testid="map-clear-all"
          className="inline-flex items-center min-h-touch text-primary text-xs underline hover:opacity-80 transition"
        >
          {t("producers.filters.clear_all")}
        </Pressable>}
        <AppliedFiltersNote applied={activeTags} />
      </div>
    );

  const { counts: optionCounts, settled: optionCountsSettled } = useFacetCounts(sheetOpen, listParams);
  const filterSheet = sheetOpen && (
    <FilterSheet
      open={sheetOpen}
      onClose={closeSheet}
      chipState={chipState}
      data-chip-gate="visibleToggleChips" chips={visibleToggleChips}
      onToggleChip={onSheetToggleChip}
      resultCount={resultCount}
      optionCounts={optionCounts}
      optionCountsSettled={optionCountsSettled}
      onClearAll={() => clearSheetFilters()}
      onClearAllPhone={() => clearSheetFilters(true)}
      separatePhoneFulfillment={singleRow && connected}
      phoneBelow={1024}
      railKeys={SERVICE_CHIP_KEYS}
      areaPickerOutside={!singleRow}
      leading={typeof sortControl === "function" ? sortControl(closeSheet) : sortControl}
      whenExtra={whenFilter}
      beforeGroups={<>{singleRow && (typeof mobileCitySearch === "function" ? mobileCitySearch(closeSheet) : mobileCitySearch)}{scopeDetails}</>}
      // MEH-2598: the trigger now sits at the inline-START, as on home
      // and /producers, so the anchored panel opens from that edge.
      align="start"
    />
  );
  // MEH-3062 (Sapir 13/11): on the phone row the categories come first, then a
  // hairline, then the service chips, the /producers rail's order
  // (ProducersServiceRail). 76-discovery-bar-parity compares the two pages.
  // No hairline when the gated list carries no service chip.
  const serviceRailChips = singleRow ? (visibleToggleChips ?? []).filter((chip) => !chipState[chip.key]) : visibleToggleChips;
  const hasServiceChips = (serviceRailChips ?? []).some((c) => SERVICE_CHIP_KEYS.includes(c.key));
  const serviceTail = hasServiceChips ? (
    <>
      <span aria-hidden="true" className="shrink-0 self-stretch my-1.5 w-px bg-border" />
      {/* Named as its own group inside the category toolbar, so a screen
          reader does not announce משלוח / איסוף as categories (existing copy,
          the attribute rows' name). */}
      <div role="group" aria-label={t("map.chip_scroll.attribute_aria")} className="flex shrink-0 gap-2">
        <PromotedServiceChips
          data-chip-gate="visibleToggleChips" chips={serviceRailChips}
          chipState={chipState}
          onToggle={onToggleChipClick}
          testIdPrefix="map-service-chip"
        />
      </div>
    </>
  ) : null;

  return (
    <div className="min-w-0">
      {originTag || committedScopePills ? (
        // mt-3 / mb-1: the origin ✕ keeps a 44px hit area that reaches 12px
        // past the tag on both sides — clear of the buttons above, and inside
        // the bar's measured height below (else the map takes those pixels).
        // min-w-0 max-w-full: a long city truncates instead of pushing the ✕
        // off-screen in this flex-wrap row (320px, «מודיעין-מכבים-רעות»).
        <div data-testid="map-origin-row" className="mb-2 flex flex-wrap items-center gap-1.5">
          {originTag && <div className="min-w-0 max-w-full">{originTag}</div>}
          {committedScopePills}
          {tagStrip(true)}
          {/* Sapir 15/12: the «רשימה» link joins the applied-filters row
              instead of taking a row of its own above the map. */}
          {matchingListLink && <div className={`ms-auto ${listLinkOnPhone ? "" : "max-md:hidden"}`}>{matchingListLink}</div>}
        </div>
      ) : activeTags.length > 0 ? (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {tagStrip(true)}
          {matchingListLink && <div className={`ms-auto ${listLinkOnPhone ? "" : "max-md:hidden"}`}>{matchingListLink}</div>}
        </div>
      ) : null}
      {/* The categories only: city and «סינון» are in the header's bar at
          every width, home's own bar (Sapir 26/12). */}
      {singleRow ? (
        <div data-testid="map-service-row" className="flex items-center gap-2 min-w-0">
          {categoryRow("flex-1", serviceTail)}
        </div>
      ) : (
        // Not pinned: only the list under it scrolls.
        <DiscoveryBar pinned={false} testId="map-desktop-row" chipRow={categoryRow("")} />
      )}
      {filterSheet}
      {/* MEH-2425: the MEH-2046 decision-8 line ("בתי עסק בתיאום אישי לא
          מוצגים בסינון הזה") was removed — on a phone it read as an unexplained
          sentence (Sapir 27/10: "המשתמש לא יבין למה התכוונתי"). A literal
          service filter excluding no-service businesses needs no caption; the
          card list's own empty state covers the case where it empties the map. */}
      {/* MEH-2046 PR-6: joins this cluster deliberately — the ticket asked
          for the day-bridge banner beside the counter/explanation line, one
          chrome block, not a second floating element over the map canvas.
          `key={cityFilter}` resets the banner's local dismiss state when the
          refinement city changes, so a new city gets its own explanation. */}
      {showDeliveryContextBanner && (
        <DeliveryContextBanner key={cityFilter} city={cityFilter} />
      )}
      {matchingListLink && !(originTag || committedScopePills || activeTags.length > 0) && <div className={`mt-1 ${listLinkOnPhone ? "" : "max-md:hidden"}`}>{matchingListLink}</div>}
    </div>
  );
}
