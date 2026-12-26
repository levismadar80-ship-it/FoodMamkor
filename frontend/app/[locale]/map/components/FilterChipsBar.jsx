// @ts-check
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Faders } from "@phosphor-icons/react";

import DiscoveryAppliedFilters, { AppliedFiltersNote } from "@/components/DiscoveryAppliedFilters";
import ChipScrollRow from "@/components/ChipScrollRow";
import { resolveCategoryGlyph } from "@/lib/category-registry";
import FilterSheet from "@/components/FilterSheet";
import DeliveryContextBanner from "./DeliveryContextBanner";
import DiscoveryBar from "@/components/DiscoveryBar";
import PromotedServiceChips from "@/components/PromotedServiceChips";
import { SERVICE_CHIP_KEYS } from "@/lib/map-chips";
import { useMobileDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import { useFacetCounts } from "@/lib/use-facet-counts";
import Pressable from "@/components/ui/Pressable";
import { FILTER_TRIGGER_CLASS } from "@/components/ui/discovery-chip";

/**
 * The /map filter bar: one category chip row + a "סינון" button + a
 * conditional active-filter tag list. MEH-1368 consolidated the prior TWO
 * chip rows into one — the inline quick-chip toggle row (verified /
 * has_delivery) was removed because those attributes already live in
 * FilterSheet, so the row was pure duplication (both surfaces rendered
 * them). The "סינון" button opens FilterSheet (mobile bottom sheet / lg+
 * panel anchored to this button's `relative` wrapper); sheet state is
 * per-instance, and the desktop and mobile shells each mount their own bar
 * (only one displayed at a time).
 *
 * Props are state and handlers from useMapFilters. `onToggleChipClick` is
 * retained for the active-attribute tag row's per-tag removal (no longer
 * for an inline quick-chip row).
 */
export default function FilterChipsBar(props) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const openSheet = useCallback(() => setSheetOpen(true), []);
  const toggleSheet = useCallback(() => setSheetOpen((open) => !open), []);
  // Stable ref: a rerender with new facet values must not reset sheet focus.
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  const sheetProps = { sheetOpen, openSheet, toggleSheet, closeSheet };
  return props.singleRow
    ? <RegisteredMobileBar {...props} {...sheetProps} />
    : <FilterChipsBarLayout {...props} {...sheetProps} />;
}

/** @param {any} allProps — useMapFilters state and handlers, passed through to the layout. */
function RegisteredMobileBar(allProps) {
  const { scopeLabel, searchQuery, onSearch, openSheet, locationLabel, onLocation, savedCity, ...props } = allProps;
  const tFilters = useTranslations("filters");
  const connected = useMobileDiscoveryToolbar({
    route: "/map",
    filterLabel: tFilters("button"),
    scopeLabel, searchQuery, onSearch, locationLabel, onLocation, savedCity,
    open: props.sheetOpen,
    onOpen: openSheet,
    count: props.activeFilterTags.length + Number(Boolean(props.chipState.site_orders)) + Number(Boolean(props.whenOn)),
  });
  const { closeSheet, sheetOpen } = props;
  // FilterSheet is portaled on phone; don't leave it open on a resize to the
  // desktop map, which has its own separately anchored filter panel.
  useEffect(() => {
    if (!sheetOpen) return;
    const desktop = window.matchMedia?.("(min-width: 1024px)");
    if (!desktop) return;
    const closeOnDesktop = (event) => { if (event.matches) closeSheet(); };
    if (desktop.matches) closeSheet();
    desktop.addEventListener?.("change", closeOnDesktop);
    return () => desktop.removeEventListener?.("change", closeOnDesktop);
  }, [closeSheet, sheetOpen]);
  return <FilterChipsBarLayout {...props} connected={connected} />;
}

/**
 * The phone's location tag opens a row when the location answer comes, seconds
 * after the tap, and that row pushed the whole map down. Its height goes to
 * --map-top-cover on the shell: MapClient keeps the map where it was and lets
 * the taller bar cover its top strip. Set before paint, only while the tag is
 * alone in the row (a filter's row follows a tap at once).
 * @param {boolean} alone
 */
function useRowOverMap(alone) {
  const row = useRef(/** @type {HTMLDivElement | null} */ (null));
  useLayoutEffect(() => {
    const shell = /** @type {HTMLElement | null | undefined} */ (row.current?.closest("[data-map-shell]"));
    if (!alone || !shell || !row.current) return undefined;
    const { height } = row.current.getBoundingClientRect();
    shell.style.setProperty("--map-top-cover", `calc(${height}px + 0.5rem)`); // 0.5rem: the row's mb-2
    return () => shell.style.removeProperty("--map-top-cover");
  });
  return row;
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
  // MEH-3080: the city line for md..lg, where the header's city button is
  // gone and the phone layout stays (the desktop shell starts at lg).
  tabletCity = null,
  scopeDetails = null,
  // «מתי?» (MEH-4074): the panel's first topic.
  whenFilter = null,
  whenOn = false,
  // The phone shell's sort, first in the sheet as on /producers.
  sortControl = null,
  matchingListLink = null,
  // MEH-4239: the params of the list on screen; null = no numbers.
  listParams = null,
  sheetOpen,
  toggleSheet,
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
  // MEH-3080: desktop has no service chips on the row any more, so a lit
  // «הזמנה במהמקור» (now in «סינון») gets its tag and its count there.
  // משלוח / איסוף show on the city line, which names the fulfilment.
  const deskSheetServices = singleRow ? [] : ["site_orders"].filter((key) => chipState[key]).map((key) => ({ key, kind: "toggle" }));
  const activeTags = singleRow
    ? [...SERVICE_CHIP_KEYS.filter((key) => chipState[key]).map((key) => ({ key, kind: "toggle" })), ...activeFilterTags]
    : [...deskSheetServices, ...activeFilterTags];
  const sheetCount = activeFilterTags.length + deskSheetServices.length + Number(whenOn);
  const originRow = useRowOverMap(Boolean(singleRow && originTag && !committedScopePills && !matchingListLink && activeTags.length === 0));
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

  const filtersButton = (
    <Pressable
      type="button"
      onClick={toggleSheet}
      data-testid="map-filters-button"
      aria-expanded={sheetOpen}
      aria-controls="filter-sheet-panel"
      // REUSES: frontend/components/ChipScrollRow.jsx:118-122 — chip
      // visuals, inactive variant (the button itself is not a filter).
      // MEH-2514: `max-[374px]:px-3` + the sr-only word below — at 320 the
      // row's three buttons are 320px wide in a 296px row and this one
      // sat 12px off the left edge (ServiceChipRow.jsx has the rest).
      // `min-h-11` (MEH-3195): every filter chip is now a 44px touch
      // target; it also keeps this button from shrinking to 38px when
      // the word is hidden and there is no count (was max-[359px]:42px).
      className={`${FILTER_TRIGGER_CLASS} max-[374px]:px-3`}
    >
      <Faders size={16} aria-hidden="true" />
      {/* MEH-2514: under 360px the word is for screen readers only — the
          Faders glyph + the count carry it visually, and the button's
          accessible name stays «סינון» at every width. */}
      <span className="max-[359px]:sr-only">{t("filters.button")}</span>
      {/* MEH-1368: inline "· N" count, replacing the old corner badge.
          MEH-2500: N counts only what is NOT already on the bar — the
          sheet-only toggles, i.e. exactly the tag strip below. With both
          service chips lit it used to read «סינון · 2», which looked like
          two hidden filters (Sapir 28/10). `.numeric` = tabular/LTR digit
          in the RTL button, matching the corner badge's prior treatment. */}
      {sheetCount > 0 && (
        <span className="numeric">
          <span className="max-[359px]:sr-only">{" · "}</span>
          {sheetCount}
        </span>
      )}
    </Pressable>
  );
  const optionCounts = useFacetCounts(sheetOpen, listParams);
  const filterSheet = (
    <FilterSheet
      open={sheetOpen}
      onClose={closeSheet}
      chipState={chipState}
      data-chip-gate="visibleToggleChips" chips={visibleToggleChips}
      onToggleChip={onSheetToggleChip}
      resultCount={resultCount}
      optionCounts={optionCounts}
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
        <div ref={originRow} data-testid="map-origin-row" className="mb-2 flex flex-wrap items-center gap-1.5">
          {originTag && <div className="min-w-0 max-w-full">{originTag}</div>}
          {committedScopePills}
          {tagStrip(true)}
          {/* Sapir 15/12: the «רשימה» link joins the applied-filters row
              instead of taking a row of its own above the map. */}
          {matchingListLink && <div className="ms-auto">{matchingListLink}</div>}
        </div>
      ) : activeTags.length > 0 ? (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          {tagStrip(true)}
          {matchingListLink && <div className="ms-auto">{matchingListLink}</div>}
        </div>
      ) : null}
      {/* MEH-1368: consolidated to ONE row — the scrollable category chips
          (flex-1) share the line with the "סינון" button (pinned inline-end).
          The old second row (inline quick-chip toggles [מאומתים] [משלוח]) is
          gone; every attribute filter now lives only in FilterSheet. */}
      {singleRow ? (
        <>
          {connected && tabletCity && <div className="hidden md:block mb-2">{tabletCity}</div>}
          <div data-testid="map-service-row" className="flex items-center gap-2 min-w-0">
            <div data-discovery-fallback="map" data-testid="map-filters-fallback" className={connected ? "hidden md:block relative shrink-0" : "relative shrink-0"}>
              {filtersButton}
            </div>
            {categoryRow("flex-1", serviceTail)}
          </div>
          {filterSheet}
        </>
      ) : (
        // MEH-3080 (Sapir 15/12, «האם בכוונה יש 2 שורות במחשב במפה»): the
        // shared DiscoveryBar, one row: «סינון» then the categories, as on
        // /producers. משלוח / איסוף עצמי are picked in the city dialog (the
        // city line above opens it) and «הזמנה במהמקור» is in «סינון», the
        // /producers desktop split. The city line stays above the row: the
        // list pane is 320–640px wide, a phone's width, so the row keeps the
        // phone's shape there.
        <DiscoveryBar testId="map-desktop-row"
          filter={<>{filtersButton}{filterSheet}</>}
          chipRow={categoryRow("")} />
      )}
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
      {matchingListLink && !(originTag || committedScopePills || activeTags.length > 0) && <div className="mt-1">{matchingListLink}</div>}
    </div>
  );
}
