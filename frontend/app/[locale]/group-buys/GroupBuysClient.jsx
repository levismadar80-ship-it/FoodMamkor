// @ts-check
"use client";

import HubFaqLink from "@/components/HubFaqLink"; // MEH-3949
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import DiscoveryEntryRow from "@/components/DiscoveryEntryRow";
import DiscoveryBar from "@/components/DiscoveryBar";
import LocationModal from "@/components/LocationModal";
import { useSavedCityOffer } from "@/components/SavedCityOffer";
import HubShell from "@/components/HubShell";
import api from "@/lib/api";
import { useApi } from "@/lib/use-api";
import OfferSearchNoMatch from "@/components/OfferSearchNoMatch";
import { useScopedSearch } from "@/lib/use-scoped-search";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import FilterSheet from "@/components/FilterSheet";
import FilterSheetSection from "@/components/FilterSheetSection";
import { useMobileDiscoveryPanel } from "@/lib/mobile-discovery-toolbar";
// eslint-disable-next-line structural/saved-city-render -- the city dialog is closed until she taps, and the city button offers it from the first frame (spec 49)
import { useUserCityInRender } from "@/lib/use-user-city"; // MEH-3736
import ChipScrollRow from "@/components/ChipScrollRow";
import PillChoice from "@/components/ui/PillChoice";
import { dropZeroChips } from "@/lib/chip-gate"; // MEH-3128
import { CountGroupBuysByStatusGroupBuysCountsGetResponse as StatusCountsOut } from "@/lib/generated/api.zod";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import EmptyPageBusinesses from "@/components/EmptyPageBusinesses";
import GroupBuyRow from "@/components/group-buy/GroupBuyRow";
import HubAlertHint from "@/components/HubAlertHint";
import HostAddCta from "@/components/HostAddCta";
import { GROUP_BUYS_GUIDE_PATH } from "@/lib/tool-guides";
import { SkeletonRows } from "@/components/Skeleton";
import { useCityLabel } from "@/lib/place-names-context";

const NO_BUSINESS_FACETS = []; // The shared sheet contains only city and group status.

/**
 * @param {{ initialItems?: any[] | null, initialCounts?: object | null, serverSupply?: { rescue?: number | null } | null }} props
 *   MEH-2233: the server's first list (status «open», no city) and its counts;
 *   null or absent = the client fetches, as before. MEH-3076: `serverSupply`
 *   is the rescue tab's count read on the server, for the hub tab row.
 */
/** One or two OPEN group buys, with no search typed, get «how to hear about
 * the next one» beside them (review 15/12, Baymard: a short list needs a next
 * step). Not under a search (the next one would not match it) and not on the
 * funded / fulfilled tabs (those are history, not a wait). */
export function showFewGroupBuysHint({ status, query, count }) {
  return status === "open" && !query.trim() && count > 0 && count < 3;
}

export default function GroupBuysClient({ initialItems = null, initialCounts = null, initialBusinesses = null, serverSupply = null }) {
  const t = useTranslations("group_buys.list");
  const cityLabel = useCityLabel();
  const tSearch = useTranslations("search.offer_scope");
  const tFilters = useTranslations("filters");
  const tErr = useTranslations();
  // MEH-2233: the server's list is the first paint for its own query (status
  // «open», no city), then refreshed quietly (no skeleton): the HTML can be up
  // to a minute old, and a Back from a group page replays the router's cached
  // copy. A failed refresh keeps the server's list on screen. Fixed at mount.
  const [initialList] = useState(() => (Array.isArray(initialItems) ? initialItems : null));
  const [city, setCity] = useState("");
  const [locationOpen, setLocationOpen] = useState(false);
  const submitCity = useCallback((value) => {
    const next = value.trim();
    setCity(next);
  }, []);
  // MEH-3736 → MEH-3857: the city the user saved on the site is offered as
  // the first option of the empty city field, not filled in after the load.
  // Filling it in changed the field and the chip row a moment after the first
  // paint (staging, iPhone, 25/11).
  const savedCity = useUserCityInRender();
  const [statusFilter, setStatusFilter] = useState("open");
  const savedCityOffered = useSavedCityOffer(savedCity, submitCity);
  const { query: searchQuery, setQuery: setSearchQuery, filter: searchRows, panelFor: searchPanelFor } = useScopedSearch("/group-buys");
  const statusKeys = useMemo(() => ({ [statusFilter]: true }), [statusFilter]);
  // MEH-3128: rows per status tab for this city — a tab with 0 is not drawn.
  // null = unknown (loading or failed) → every tab, as before.
  const [initialParsedCounts] = useState(() => {
    const parsed = initialCounts ? StatusCountsOut.safeParse(initialCounts) : null;
    return parsed?.success ? parsed.data : null;
  });
  // MEH-2233: the server's counts draw the first tabs; the effect still asks
  // for fresh ones, which replace them without a flicker.
  const [statusCounts, setStatusCounts] = useState(initialParsedCounts);
  const statusChips = () => dropZeroChips({
    chips: [
      { key: "open", label: t("status_open") },
      { key: "funded", label: t("status_funded") },
      { key: "fulfilled", label: t("status_fulfilled") },
    ],
    counts: statusCounts,
    active: [statusFilter],
  });
  const renderStatus = () => (
    <ChipScrollRow
      variant="toggle"
      data-chip-gate="dropZeroChips" chips={statusChips()}
      activeKeys={statusKeys}
      onChipClick={setStatusFilter}
    />
  );
  // MEH-4467 (Sapir 27/12): inside the sheet a single choice looks the way the
  // rescue sheet's day does (PillChoice), not like the desktop row's chips.
  const renderSheetStatus = () => (
    <PillChoice
      hideLabel
      label={t("filter_status_label")}
      value={statusFilter}
      options={statusChips().map((chip) => ({ value: chip.key, label: chip.label }))}
      onChange={setStatusFilter}
      testId="group-buys-sheet-status"
    />
  );
  useEffect(() => {
    let live = true;
    // Counts track the submitted city only; keep the last counts while it
    // loads and drop a late response for an older choice.
    api
      .get("/group-buys/counts", { params: city ? { city } : {} })
      // Zod before use (rule 19); a shape we don't know shows every tab.
      .then((r) => {
        if (!live) return;
        const parsed = StatusCountsOut.safeParse(r.data);
        setStatusCounts(parsed.success ? parsed.data : null);
      })
      .catch(() => live && setStatusCounts(null));
    return () => {
      live = false;
    };
  }, [city]);

  // MEH-4467: the list is a keyed read (useApi, SWR), not a load() that an
  // effect calls. Each city / status is its own key, so an older answer can
  // never land under a newer filter (MEH-3736 kept a request counter for
  // that). A filter change shows the skeleton, as before.
  const listParams = city ? { status: statusFilter, city } : { status: statusFilter };
  const isSeedQuery = !city && statusFilter === "open";
  const list = useApi("/group-buys", {
    params: listParams,
    fallbackData: isSeedQuery && initialList ? initialList : undefined,
  });
  /** @type {any[]} */
  const items = useMemo(() => (Array.isArray(list.data) ? list.data : []), [list.data]);
  // MEH-863 F12: a failed read is its own state (retry), not the empty list —
  // unless rows are on screen (the server's list, MEH-2233).
  const error = Boolean(list.error) && list.data === undefined && !list.isValidating;
  // First answer for this query, or a retry after a failure.
  const loading = list.data === undefined && (!list.error || list.isValidating);
  const load = () => list.mutate();
  // After `items`: the scoped search filters the rows this read returned.
  const searchResults = useMemo(() => searchRows(items), [items, searchRows]);
  const { connected, open: filtersOpen, onClose: dismissFilters } = useMobileDiscoveryPanel({
    route: "/group-buys",
    ...searchPanelFor(loading || error || items.length > 0),
    scopeLabel: cityLabel(city) || undefined,
    locationLabel: cityLabel(city) || null, onLocation: () => setLocationOpen(true), savedCity: savedCityOffered,
    filterLabel: tFilters("button"),
    count: Number(statusFilter !== "open"),
  });

  return (
    <div>
      {/* MEH-3013: the hub's shared head — the same type and
          tab-row position as /events, /experiences and /rescue (it was a
          short centred hero here). Own H1/subtitle (Sapir 11/11). */}
      <HubShell
        active="groupBuys"
        title={t("hero_title")}
        subtitle={t("hero_subtitle")}
        help={<HubFaqLink hub="groupBuys" variant="list" />}
        serverSupply={serverSupply}
      />
      <LocationModal open={locationOpen} onClose={() => setLocationOpen(false)} savedCity={savedCity} currentCity={city}
        onSelectCity={(next) => { submitCity(next); setLocationOpen(false); }}
        onClearLocation={city ? () => submitCity("") : undefined} />

      <div className="max-w-5xl mx-auto px-4 pt-4 pb-16">
        {/* Keep the hub's desktop controls exactly where they were. On a phone
            with the shared Header the list only summarizes the applied scope. */}
        <div data-discovery-fallback="group-buys" className={connected ? "hidden md:block" : undefined}>
          {/* MEH-3080 (Sapir 15/12, «הכפתורים לא נראים מסודרים»): one desktop
              row, city then status, the shape of every discovery bar (city ·
              «סינון» · chips). Group buys has no «סינון» on desktop: the status
              is the only filter and it is on the row. */}
          <DiscoveryBar className="mb-3 flex flex-wrap" testId="group-buys-bar"
            slots={{ city: "w-full", chipRow: "w-full md:w-auto" }}
            city={<DiscoveryEntryRow city={city || null} showFulfillment={false}
              onPick={() => setLocationOpen(true)} testId="group-buys-bar-location" savedCity={savedCityOffered} chip />}
            chipRow={<div data-testid="group-buys-desktop-status">{renderStatus()}</div>} />
        </div>
        {(city || statusFilter !== "open") && (
          <div className="mb-2 flex flex-wrap gap-2 md:hidden" aria-live="polite" data-testid="group-buys-applied-scope">
            {city && <AppliedFilterPill label={cityLabel(city)} onRemove={() => submitCity("")} testId="group-buys-active-city" />}
            {statusFilter !== "open" && <AppliedFilterPill label={t(`status_${statusFilter}`)} onRemove={() => setStatusFilter("open")} testId="group-buys-active-status" />}
          </div>
        )}
        {/* «פתוחות» needs no line: the first question under the list explains it. */}
        {statusFilter !== "open" && (
          <p className="mb-3 text-sm text-fg-muted" data-testid="group-buys-status-hint">{t(`status_hint_${statusFilter}`)}</p>
        )}
        <FilterSheet
          open={filtersOpen}
          onClose={dismissFilters}
          chipState={statusKeys}
          data-chip-gate="none: the group status is gated separately and there are no business facets" chips={NO_BUSINESS_FACETS}
          resultCount={loading || error ? null : searchResults.length} resultKind="group_buys"
          onToggleChip={setStatusFilter}
          onClearAll={() => setStatusFilter("open")}
          beforeGroups={<>
            {/* MEH-3080 (Sapir 15/12): the city is picked in the top bar's city
                control only; the sheet keeps the status. */}
            <FilterSheetSection title={t("filter_status_label")}>
              {renderSheetStatus()}
            </FilterSheetSection>
          </>}
        />

        {searchQuery && <div className="mb-3" aria-live="polite"><AppliedFilterPill
          label={tSearch("active_query", { query: searchQuery })} onRemove={() => setSearchQuery("")}
          testId="group-buys-active-search" /></div>}

        {loading ? (
          <SkeletonRows count={3} lines={3} testId="group-buys-loading" thumb="h-20 w-20 rounded-md md:h-28 md:w-28" rowClassName="py-4 md:py-5" />
        ) : error ? (
          // MEH-863 F12: distinct error state with retry (not the empty state).
          <div className="text-center py-20" data-testid="group-buys-error">
            <p className="text-fg-muted mb-4">{tErr("error.generic")}</p>
            <Button
              onClick={() => load()}
              variant="primary" size="lg"
            >
              {tErr("errors.boundary.retry")}
            </Button>
          </div>
        ) : items.length === 0 ? (
          // MEH-2994: the shared empty state (was a hand-built copy of it,
          // MEH-862) — same icon and the same two strings.
          <div data-testid="group-buys-empty">
            <EmptyState quiet title={t("empty_title")} description={t("empty_subtitle")} headingLevel={2} />
            {/* MEH-3117: the way out — the group-buy alert (MEH-2828). */}
            <HubAlertHint kind="group_buys" align="start" cta={false} className="-mt-3 pb-8" />
            <EmptyPageBusinesses kind="season" initial={initialBusinesses} />
          </div>
        ) : searchResults.length === 0 ? (
          <OfferSearchNoMatch query={searchQuery} onClear={() => setSearchQuery("")} testId="group-buys-search-empty" />
        ) : (
          <>
          <ul className="border-t border-border" data-testid="group-buys-grid">
            {searchResults.map((gb, index) => (
              <li key={gb.id}><GroupBuyRow gb={gb} lead={index === 0} /></li>
            ))}
          </ul>
            {/* Review 15/12: fewer than 3 results get the way to hear about the
                next one (Baymard «few results»: offer a next step). Since
                24/12 under the rows, and not in a dashed box beside them. */}
            {showFewGroupBuysHint({ status: statusFilter, query: searchQuery, count: searchResults.length }) && (
              <div className="mt-6" data-testid="group-buys-few-hint">
                <HubAlertHint kind="group_buys" align="start" />
              </div>
            )}
          </>
        )}
      </div>

      {/* 22/12/2026 (Sapir chose it, word for word): the same end-of-list
          line as «הוסיפו אירוע» on /events (EventsClient), for a business
          that reads the list. Owner → the dashboard form; anyone else → the
          «how it works» guide; admin → nothing (HostAddCta). Not drawn while
          the list loads or failed, for the same layout-shift reason as on
          /events (MEH-3809): drawn with the rows, it is inserted, not moved. */}
      {!loading && !error && (
        <div className="max-w-5xl mx-auto px-4 pt-8 pb-4 flex justify-center empty:hidden" data-testid="group-buys-add-footer">
          <HostAddCta
            href="/producer/dashboard/group-buys"
            guestHref={GROUP_BUYS_GUIDE_PATH}
            variant="text"
            size="sm"
            testId="group-buys-add-cta"
            className="min-w-0 hover:underline"
            trailingIcon={<ArrowRight size={16} weight="bold" aria-hidden="true" className="rtl:rotate-180" />}
          >
            {t("add_cta")}
          </HostAddCta>
        </div>
      )}
    </div>
  );
}
