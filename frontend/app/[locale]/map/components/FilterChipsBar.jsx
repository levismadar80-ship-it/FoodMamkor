// @ts-check
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Faders } from "@phosphor-icons/react";

import ChipScrollRow from "@/components/ChipScrollRow";
import { resolveCategoryGlyph } from "@/lib/category-registry";
import FilterSheet from "@/components/FilterSheet";
import DeliveryContextBanner from "./DeliveryContextBanner";
import ServiceChipRow from "./ServiceChipRow";
import PromotedServiceChips from "@/components/PromotedServiceChips";
import { SERVICE_CHIP_KEYS } from "@/lib/map-chips";
import { useMobileDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import { useChipCopy } from "@/lib/use-chip-copy";
import Pressable from "@/components/ui/Pressable";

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

function RegisteredMobileBar({ scopeLabel, openSheet, ...props }) {
  const tFilters = useTranslations("filters");
  const connected = useMobileDiscoveryToolbar({
    route: "/map",
    filterLabel: tFilters("button"),
    scopeLabel,
    open: props.sheetOpen,
    onOpen: openSheet,
    count: props.activeFilterTags.length + SERVICE_CHIP_KEYS.filter((key) => props.chipState[key]).length,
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
  // Phone: category + service chips keep one scrolling rail. The legacy
  // trigger remains only where the shared Header does not supply it.
  singleRow = false,
  connected = false,
  mobileCitySearch = null,
  scopeDetails = null,
  matchingListLink = null,
  sheetOpen,
  toggleSheet,
  closeSheet,
}) {
  const t = useTranslations();
  const withChipCopy = useChipCopy(); // MEH-2748: tag words from messages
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
        if (!chip.glyphSlug) return chip;
        const { glyph: Glyph, isFallback } = resolveCategoryGlyph(chip.glyphSlug);
        return isFallback ? chip : { ...chip, icon: <Glyph size={16} /> };
      }),
    [visibleCategoryChips],
  );
  // MEH-2046 PR-6: Option C's REFINED state — the משלוח chip is on AND a city
  // was set (the optional refinement, MEH-2046 decision 1). Unscoped delivery
  // (chip on, no city) gets no banner — there is no single city to caption.
  const showDeliveryContextBanner = !!chipState.has_delivery && !!cityFilter;
  // MEH-2506: the strip renders either alone (mt-2 under the chips) or inside
  // the origin row, which owns the spacing — so `inRow` drops the margin.
  // MEH-3062: one builder for both placements (own row on desktop, tail of the
  // service rail on the phone) so the two cannot drift (frontend.md MEH-2776).
  const categoryRow = (className, trailing = null) => (
    <ChipScrollRow
      variant="category"
      chips={categoryChipsWithIcons}
      // MEH-1465: multi-select — pass the selected keys as a Set (ChipScrollRow
      // renders a Direction A ring per selected chip; "כל" ghosts when ≥1 active).
      activeKeys={new Set(chipState.categoryKeys)}
      onChipClick={onCategoryChipClick}
      className={className}
      trailing={trailing}
      trailingActive={!!trailing && !!litServiceKey}
    />
  );
  const activeTags = singleRow && connected
    ? [...SERVICE_CHIP_KEYS.filter((key) => chipState[key]).map((key) => ({ key, kind: "toggle" })), ...activeFilterTags]
    : activeFilterTags;
  const tagStrip = (inRow) =>
    (activeTags.length > 0 || matchingListLink) && (
      <div
        dir="rtl"
        data-testid="map-active-filter-tags"
        className={`${inRow ? "" : "mt-2 "}flex flex-wrap items-center gap-1.5`}
        aria-live="polite"
      >
        {activeTags.map(withChipCopy).map((tag) => (
          // MEH-825: ≥44px hit area via the transparent button (min-h-touch
          // + -my-2.5 keeps the visible row compact); the visible pill is the
          // inner span (~24px, AA floor).
          <Pressable
            key={`${tag.kind}:${tag.key}`}
            type="button"
            // MEH-1368: the tag strip is attributes-only now (a category
            // selection is exited via the "כל" chip, never shown as a tag),
            // so every removable tag is a toggle-off.
            onClick={() => onToggleChipClick(tag.key)}
            data-testid="map-active-filter-tag"
            data-filter-key={tag.key}
            aria-label={t("map.filter.aria.remove", { label: tag.label })}
            className="group inline-flex items-center min-h-touch -my-2.5"
          >
            <span className="inline-flex items-center gap-1 rounded-md bg-green-50 text-primary px-2 py-1 text-2xs group-hover:bg-green-50/80 transition">
              <span aria-hidden="true">×</span>
              {tag.label}
            </span>
          </Pressable>
        ))}
        {matchingListLink}
        {activeTags.length > 0 && <Pressable
          type="button"
          onClick={resetAllFilters}
          data-testid="map-clear-all"
          className="inline-flex items-center min-h-touch -my-2.5 text-primary text-2xs no-underline hover:opacity-80 transition"
        >
          {t("map.filter.clear_all")}
        </Pressable>}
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
      className="inline-flex items-center gap-1.5 whitespace-nowrap px-4 max-[374px]:px-3 min-h-11 py-2.5 rounded-md text-sm font-medium border transition bg-surface text-text border-border hover:border-primary hover:text-primary"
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
      {activeFilterTags.length > 0 && (
        <span className="numeric">
          <span className="max-[359px]:sr-only">{" · "}</span>
          {activeFilterTags.length}
        </span>
      )}
    </Pressable>
  );
  const filterSheet = (
    <FilterSheet
      open={sheetOpen}
      onClose={closeSheet}
      chipState={chipState}
      chips={visibleToggleChips}
      onToggleChip={onSheetToggleChip}
      resultCount={resultCount}
      onClearAll={clearSheetFilters}
      beforeGroups={<>{singleRow && (typeof mobileCitySearch === "function" ? mobileCitySearch(closeSheet) : mobileCitySearch)}{scopeDetails}</>}
      // MEH-2598: the trigger now sits at the inline-START, as on home
      // and /producers, so the anchored panel opens from that edge.
      align="start"
    />
  );
  // MEH-3062: on the phone the service chips sit past the categories, often
  // off screen. A chip that is NEWLY lit (sheet, tag strip, URL) scrolls into
  // view so the change is visible; a re-render with the same lit set never
  // moves the rail (the previous set lives in a ref, not in the deps).
  const rowRef = useRef(null);
  const litServiceKey = SERVICE_CHIP_KEYS.filter((k) => !!chipState[k]).join(",");
  // "" at mount: a chip already lit from the URL counts as newly lit once.
  const prevLitRef = useRef("");
  useEffect(() => {
    const prev = new Set(prevLitRef.current ? prevLitRef.current.split(",") : []);
    prevLitRef.current = litServiceKey;
    if (!singleRow || !litServiceKey || connected) return;
    const fresh = litServiceKey.split(",").find((k) => !prev.has(k));
    if (!fresh) return;
    const el = rowRef.current?.querySelector(`[data-testid="map-service-chip-${fresh}"]`);
    el?.scrollIntoView?.({ behavior: "smooth", block: "nearest", inline: "nearest" });
  }, [connected, litServiceKey, singleRow]);
  // MEH-3062: the service chips at the END of the phone row's scroller, after a
  // hairline that separates the two kinds of filter. No hairline when the gated
  // list carries no service chip.
  const serviceRailChips = connected ? (visibleToggleChips ?? []).filter((chip) => !chipState[chip.key]) : visibleToggleChips;
  const hasServiceChips = (serviceRailChips ?? []).some((c) => SERVICE_CHIP_KEYS.includes(c.key));
  const serviceTrail = hasServiceChips ? (
    <>
      <span aria-hidden="true" className="shrink-0 self-stretch my-1.5 w-px bg-border" />
      {/* Named as its own group inside the category toolbar, so a screen
          reader does not announce משלוח / איסוף as categories (existing copy,
          the attribute rows' name). */}
      <div role="group" aria-label={t("map.chip_scroll.attribute_aria")} className="flex shrink-0 gap-2">
        <PromotedServiceChips
          chips={serviceRailChips}
          chipState={chipState}
          onToggle={onToggleChipClick}
          testIdPrefix="map-service-chip"
        />
      </div>
    </>
  ) : null;

  return (
    <div dir="rtl" className="min-w-0">
      {/* MEH-1368: consolidated to ONE row — the scrollable category chips
          (flex-1) share the line with the "סינון" button (pinned inline-end).
          The old second row (inline quick-chip toggles [מאומתים] [משלוח]) is
          gone; every attribute filter now lives only in FilterSheet. */}
      {singleRow ? (
        <>
          <div ref={rowRef} data-testid="map-service-row" className="flex items-center gap-2 min-w-0">
            <div data-discovery-fallback="map" className={connected ? "hidden md:block relative shrink-0" : "relative shrink-0"}>
              {filtersButton}
            </div>
            {categoryRow("flex-1", serviceTrail)}
          </div>
          {filterSheet}
        </>
      ) : (
        <>
          {/* MEH-1368: the scrollable category chips on a row of their own. */}
          <div className="flex items-center gap-2 min-w-0">{categoryRow("flex-1")}</div>
          {/* MEH-2046 row 2: the two promoted service chips. The "סינון" trigger
              moves down onto this line with them — it is passed as children rather
              than rebuilt inside ServiceChipRow so the `relative` anchor below stays
              the element FilterSheet's md+ panel positions against. */}
          <ServiceChipRow chipState={chipState} onToggleChip={onToggleChipClick} chips={visibleToggleChips}>
            {/* Anchor wrapper — FilterSheet's lg+ panel positions off this
                wrapper (sticky is positioned, so it anchors like `relative`).
                MEH-2598: it LEADS the row now (inline-start, the RIGHT in RTL), as
                on home and /producers, and stays put while the rail scrolls under
                it below lg. -start-3/-ms-3/ps-3 paint the gutter beside it so chips
                pass under it; z-10 so no later chip paints over it; lg+ is plain
                `relative` again so the anchored panel leaves no stacking context. */}
            <div className="sticky z-10 -start-3 -ms-3 ps-3 shrink-0 bg-background lg:relative lg:z-auto lg:start-auto lg:ms-0 lg:ps-0">
              {filtersButton}
              {filterSheet}
            </div>
          </ServiceChipRow>
        </>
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
      {originTag ? (
        // mt-3 / mb-1: the origin ✕ keeps a 44px hit area that reaches 12px
        // past the tag on both sides — clear of the buttons above, and inside
        // the bar's measured height below (else the map takes those pixels).
        // min-w-0 max-w-full: a long city truncates instead of pushing the ✕
        // off-screen in this flex-wrap row (320px, «מודיעין-מכבים-רעות»).
        <div data-testid="map-origin-row" className="mt-3 mb-1 flex flex-wrap items-center gap-x-1.5 gap-y-2">
          <div className="min-w-0 max-w-full">{originTag}</div>
          {tagStrip(true)}
        </div>
      ) : (
        tagStrip(false)
      )}
    </div>
  );
}
