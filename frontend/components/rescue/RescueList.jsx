// @ts-check
"use client";

import { wideFrom } from "@/lib/screen-widths";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import DiscoveryEntryRow from "@/components/DiscoveryEntryRow";
import OfferSearchNoMatch from "@/components/OfferSearchNoMatch";
import { useScopedSearch } from "@/components/use-scoped-search";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import LocationModal from "@/components/LocationModal";
import BagRow from "@/components/rescue/BagRow";
import EmptyPageBusinesses from "@/components/EmptyPageBusinesses";
import HubAlertHint from "@/components/HubAlertHint";
import EmptyState from "@/components/ui/EmptyState";
import { SkeletonBlock } from "@/components/Skeleton";
import FilterSheetSection from "@/components/FilterSheetSection";
import PillChoice from "@/components/ui/PillChoice";
import SortSelect from "@/components/ui/SortSelect";
import Button from "@/components/ui/Button";
import ListDivider from "@/components/ui/ListDivider";
import ListLoadError from "@/components/ui/ListLoadError";
import DiscoveryBar from "@/components/DiscoveryBar";
import { DISCOVERY_CHIP_ICON } from "@/components/ui/discovery-chip";
import ChipScrollRow from "@/components/ChipScrollRow";
import { dropZeroChips } from "@/lib/chip-gate";
import RescueFilterSheet, { BAG_TYPE_KEYS, TYPE_ICONS, rescueSheetKeys, useRescueFilterLabel } from "@/components/rescue/RescueFilterSheet";
import { bagType, filterBags, filterCounts, toggleFilter } from "@/lib/rescue-filters";
import { bagDay, fetchOffers } from "@/lib/rescue";
import { sortBags } from "@/lib/rescue-sort";
import useIsraelToday, { useNow } from "@/lib/use-israel-today";
import { useMobileDiscoveryPanel } from "@/lib/mobile-discovery-toolbar";
import { useMediaQuery } from "@/lib/use-client-store";
import { useUserLocation } from "@/lib/user-location";
// eslint-disable-next-line structural/saved-city-render -- painted inside the city window, which a tap opens
import { useUserCityInRender } from "@/lib/use-user-city";
import { useCityLabel } from "@/lib/place-names-context";

/**
 * Module:   RescueList
 * Purpose:  «הערב בשכונה» — today's bags for a town, with the five states a
 *           conditional list owes (loading / none / one / many / failed).
 * Does NOT: gate on the feature flag. Its callers do, so this component can
 *           be rendered in a test without touching process.env.
 * Related:  components/rescue/BagRow.jsx, lib/rescue.js (fetchOffers parses
 *           with the generated Zod schema before this sees a row)
 * History:  MEH-2648 (creation); MEH-3117 (alert hint in the empty state);
 *           MEH-3626 (empty state + loading skeleton shaped like /group-buys);
 *           MEH-3702 (tomorrow's bags under «מחר», after today's);
 *           MEH-3704 (sort: time / closest / cheapest / rating);
 *           MEH-4467 27/12/2026: OfferRow and ListDivider, as the other tabs
 */
export default function RescueList({ initialCity = "", limit = null, heading = null, initialOffers = null, initialBusinesses = null }) {
  const day = useIsraelToday(); // MEH-3805: «מחר» turns into «היום» at midnight
  const now = useNow(); // to the minute: a pickup hour that passes leaves its filter while the list is open
  const t = useTranslations("rescue");
  const cityLabel = useCityLabel();
  const tSearch = useTranslations("search.offer_scope");
  const tSort = useTranslations("producers.sort");
  const { query: searchQuery, setQuery: setSearchQuery, filter: searchRows, panelFor: searchPanelFor } = useScopedSearch("/rescue");
  const tSheet = useTranslations("filters.sheet");
  const savedCity = useUserCityInRender();
  const [committedCity, setCommittedCity] = useState(initialCity || "");
  // What the server already read (/rescue only), so the first paint has the final
  // height. null = not loaded yet. Yesterday's rows in a kept page are not listed.
  const [firstRows] = useState(() => initialOffers?.filter((/** @type {any} */ o) => !(o.date < day)) ?? null);
  const [offers, setOffers] = useState(/** @type {any[] | null} */ (firstRows));
  const [failed, setFailed] = useState(false);
  // MEH-3704: "time" is the server's order, so the default list is unchanged.
  // Reset when the destination changes, not when the same list gets distances.
  const [filters, setFilters] = useState(() => new Set());
  const [sort, setSort] = useState(/** @type {import("@/lib/rescue-sort").RescueSort} */ ("time"));
  // A saved location (GPS or a picked town) makes the rows carry distance_km,
  // which «הכי קרוב» sorts by. Without one the option is not offered.
  const loc = useUserLocation();
  const lat = loc?.lat;
  const lng = loc?.lng;
  // Every load gets a number; only the latest one may write state. Without it
  // a slow town-less request that answers after the town's own request paints
  // another town's bags under this town's name (seen on staging 5/11: heading
  // «תל אביב-יפו», a Zichron bag below it).
  const latest = useRef(0);

  const load = useCallback(async (nextCity, at, resetScope = false, keepRows = false) => {
    const ticket = ++latest.current;
    setFailed(false);
    if (!keepRows) setOffers(null);
    if (resetScope) setFilters(new Set());
    try {
      const rows = await fetchOffers({ city: nextCity || undefined, ...at });
      if (ticket !== latest.current) return;
      setOffers(rows);
    } catch {
      if (ticket !== latest.current) return;
      // A failed fetch is NOT an empty list: "nothing tonight" and "we could
      // not ask" are different facts and get different copy.
      setFailed(true);
      setOffers([]);
    }
  }, []);

  // The town the list is filtered by now — the location effect below reloads
  // with it, so a GPS fix never wipes a town the person typed.
  const cityRef = useRef(initialCity || "");
  const latRef = useRef(lat);
  const lngRef = useRef(lng);

  useEffect(() => {
    // The town can arrive after first render (it is read from localStorage in
    // an effect), so the button follows it — or it shows «בחרו עיר» while
    // the list is filtered by a town the field does not name.
    cityRef.current = initialCity || "";
    setCommittedCity(initialCity || "");
    // The server's rows are for no town: they stay on screen while they are asked again.
    load(initialCity, { lat: latRef.current, lng: lngRef.current }, true, !initialCity && firstRows !== null);
  }, [load, initialCity, firstRows]);

  // MEH-3704: a location that arrives (or changes) later only re-asks for the
  // same town with distances; it does not reset the field. Skipped on mount,
  // where the effect above already asked.
  useEffect(() => {
    if (latRef.current === lat && lngRef.current === lng) return;
    latRef.current = lat;
    lngRef.current = lng;
    load(cityRef.current, { lat, lng });
  }, [load, lat, lng]);

  const retry = () => load(cityRef.current, { lat: latRef.current, lng: lngRef.current });

  const commitCity = (selected) => {
    const next = selected.trim();
    if (cityRef.current === next) return;
    cityRef.current = next;
    setCommittedCity(next);
    // A search typed for one town's bags means nothing for another's.
    setSearchQuery("");
    load(next, { lat: latRef.current, lng: lngRef.current }, true);
  };

  // «כל הסלים» from an empty screen: the search, the filters and the town go.
  const showAll = () => {
    setFilters(new Set());
    if (committedCity) commitCity("");
    else setSearchQuery("");
  };

  const dayOf = (/** @type {any} */ o) => bagDay(o.date, day);
  const { withFilters, counts, shown, sortable, hasDistance, order, today, tomorrow } = arrangeBags({ offers, limit, filters, sort, dayOf, now, searchRows });
  const rowTag = heading ? "h3" : "h2";
  const dayRowTag = heading ? "h4" : "h3"; // a row under a day's heading

  const [locationOpen, setLocationOpen] = useState(false);
  const closeLocation = useCallback(() => setLocationOpen(false), []);
  const filterLabel = useRescueFilterLabel();
  // The kinds of bag stand on the row; the sheet holds and counts the rest.
  const pickedTypes = new Set([...filters].filter((key) => BAG_TYPE_KEYS.includes(key)));
  const sheetFilters = new Set([...filters].filter((key) => !pickedTypes.has(key)));
  const setSheetFilters = (/** @type {Set<string>} */ next) => setFilters(new Set([...pickedTypes, ...next]));
  // A panel with no day, hour or diet to offer, and no sort (from lg it is on the
  // row), would be empty, and there is no «סינון».
  const isDesktop = useMediaQuery(wideFrom("lg")) === true;
  // The panel counts what it holds: from lg not the sort.
  const selectedCount = sheetFilters.size + Number(!isDesktop && order !== "time");
  const held = counts ? rescueSheetKeys(counts, sheetFilters) : { days: [], hours: [], diets: [] };
  const { connected: unified, open: panelOpen, onClose: closePanel } = useMobileDiscoveryPanel({
    route: "/rescue",
    ...searchPanelFor(offers === null || offers.length > 0),
    enabled: !limit,
    filters: offers === null || failed || (!isDesktop && sortable) || held.days.length + held.hours.length + held.diets.length > 0,
    filterLabel: tSheet("title"),
    scopeLabel: cityLabel(committedCity),
    locationLabel: cityLabel(committedCity) || null,
    onLocation: () => setLocationOpen(true),
    // 0 or 1 bag on a phone: no button, but its place stays, so the header does
    // not move when the list arrives.
    keepFilterSlot: !isDesktop,
    count: selectedCount,
  });

  // The same button that opens the same window as on every list page. It was a
  // text field here, and under the header's search it read as a second search
  // (Sapir 26/12).
  const cityButton = (
    <DiscoveryEntryRow city={committedCity || null} showFulfillment={false}
      onPick={() => setLocationOpen(true)} testId="rescue-bar-location" chip />
  );
  // The same «מיון» face and words as the business lists (MEH-3080); the
  // order only bags have (pickup hour) keeps its own words.
  const sortLabels = { time: t("list.sort_time"), near: tSort("distance"), cheap: tSort("price_asc"), rating: tSort("top_rated") };
  const sortKeys = ["time", ...(hasDistance ? ["near"] : []), "cheap", "rating"];
  const sortField = () => (
    <SortSelect label={tSort("label")} aria-label={t("list.sort_label")} value={order}
      onChange={(e) => setSort(e.target.value)} data-testid="rescue-list-sort">
      {sortKeys.map((key) => <option key={key} value={key}>{sortLabels[key]}</option>)}
    </SortSelect>
  );
  // In the panel the orders stand in the open, as on the business lists.
  const sortChoice = () => (
    <FilterSheetSection title={tSort("short_label")}>
      <PillChoice hideLabel label={t("list.sort_label")} value={order} testId="rescue-mobile-sort"
        options={sortKeys.map((key) => ({ value: key, label: sortLabels[key] }))}
        onChange={(next) => setSort(/** @type {import("@/lib/rescue-sort").RescueSort} */ (next))} />
    </FilterSheetSection>
  );

  const hasBags = Boolean(offers?.length) && !failed;
  // No row when every bag is of one kind: it would be the same as «הכול».
  const mixedTypes = new Set((offers ?? []).map(bagType)).size > 1;
  const typeChips = (counts ? BAG_TYPE_KEYS : [...pickedTypes]).map((key) => {
    const Icon = TYPE_ICONS[/** @type {keyof typeof TYPE_ICONS} */ (key)];
    return { key, label: filterLabel(key), icon: Icon ? <Icon size={16} className={DISCOVERY_CHIP_ICON} /> : null };
  });
  // One bag left (a new location): a kind already picked is still named.
  const rowChips = dropZeroChips({
    chips: [{ key: "all", label: t("list.filters.all"), icon: null }, ...typeChips],
    counts, active: pickedTypes, keep: ["all"],
  });
  const typeRow = hasBags && ((mixedTypes && rowChips.length > 1) || pickedTypes.size > 0) ? (
    <div data-testid="rescue-types">
      <ChipScrollRow variant="category" ariaLabel={t("list.filters.group_type")} activeKeys={pickedTypes}
        data-chip-gate="dropZeroChips" chips={rowChips}
        onChipClick={(key) => setFilters((previous) => key === "all"
          ? new Set([...previous].filter((k) => !BAG_TYPE_KEYS.includes(k))) : toggleFilter(previous, key))} />
    </div>
  ) : null;

  return (
    <section data-testid="rescue-list" className="flex flex-col gap-4">
      {heading}

      {/* Rescue bags are pickup-only: reuse the area picker without a fulfillment selector. */}
      <LocationModal
        open={locationOpen}
        onClose={closeLocation}
        onSelectCity={commitCity}
        onNearMe={undefined}
        savedCity={savedCity}
        currentCity={committedCity}
        onClearLocation={committedCity ? () => commitCity("") : undefined}
      />

      {/* The full page has one row of controls, and it stays on screen while the
          bags scroll, as on every list page (Sapir 26/12). */}
      {limit ? <div>{cityButton}</div> : (
        <DiscoveryBar phoneChips testId="rescue-controls"
          // Below lg the kinds are the row; without them it is an empty band.
          className={typeRow ? undefined : "max-lg:!hidden"} slots={{ chipRow: "max-md:-mx-4 max-md:px-4", end: "max-lg:hidden" }}
          chipRow={typeRow} end={hasBags && sortable ? sortField() : null} />
      )}
      {unified && panelOpen && (
        <RescueFilterSheet
          counts={counts}
          active={withFilters ? sheetFilters : new Set()}
          resultCount={offers === null || failed ? null : shown?.length ?? 0}
          onChange={setSheetFilters}
          onClose={closePanel}
          onClear={() => {
            setSheetFilters(new Set());
            setSort("time");
          }}
          sort={sortable ? <div className="lg:hidden">{sortChoice()}</div> : null}
          failed={failed}
          onRetry={retry}
        />
      )}

      {!limit && searchQuery && <div aria-live="polite"><AppliedFilterPill
        label={tSearch("active_query", { query: searchQuery })} onRemove={() => setSearchQuery("")}
        testId="rescue-active-search" /></div>}
      {!limit && (committedCity || selectedCount > 0) && (
        <div className="flex flex-wrap gap-2" aria-live="polite" data-testid="rescue-active-refinements">
          {committedCity && <AppliedFilterPill label={cityLabel(committedCity)} onRemove={() => commitCity("")} testId="rescue-active-city" />}
          {[...sheetFilters].map((key) => (
            <AppliedFilterPill key={key} label={filterLabel(key)} onRemove={() => setFilters((previous) => {
              const next = new Set(previous);
              next.delete(key);
              return next;
            })} testId={`rescue-active-${key}`} />
          ))}
          {order !== "time" && <AppliedFilterPill label={sortLabels[order]} onRemove={() => setSort("time")} testId="rescue-active-sort" />}
        </div>
      )}

      {/* MEH-3626: a skeleton, as on the other hub tabs — the loading line
          appeared above the field and vanished, which read as a jump. The
          words stay for screen readers (role="status" permits aria-label).
          The full page holds the room of the longer empty state, so the
          questions under the list do not jump down when it arrives (23/12). */}
      {offers === null && (
        <LoadingRows label={t("list.loading")} roomy={!limit} />
      )}

      {failed && (
        <ListLoadError inline message={t("list.failed")} onRetry={retry} testId="rescue-list-error" />
      )}

      {offers !== null && !failed && offers.length === 0 && (
        // MEH-3626: the same empty state as /group-buys (GroupBuysClient.jsx):
        // title, one line under it, then the way out. Copy approved by Sapir
        // in the thread, 21/11.
        <div data-testid="rescue-list-empty">
          <EmptyState
            quiet
            title={committedCity ? t("list.empty_title_city", { city: cityLabel(committedCity) }) : t("list.empty_title")}
            description={t("list.empty_subtitle")}
            headingLevel={heading ? 3 : 2}
          />
          {/* MEH-3117: the way out of «no bags» — the follower alert. */}
          <HubAlertHint kind="rescue" align="start" cta={Boolean(limit)} className="-mt-3 pb-8" />
          {!limit && <EmptyPageBusinesses kind="visit" initial={initialBusinesses} />}
        </div>
      )}

      {/* The home row's short list has only its order to choose: «מיון» as on
          Too Good To Go and Wolt, from two bags up (MEH-3704). */}
      {limit && hasBags && sortable && <div className="md:w-fit">{sortField()}</div>}

      {/* A choice can match nothing once the data moves under it (midnight
          turns «מחר» into «היום»): say so, with the way back, never a blank. */}
      {offers && offers.length > 0 && shown && shown.length === 0 && (
        <NoMatch searchQuery={searchQuery} onShowAll={showAll} />
      )}

      {shown && shown.length > 0 && (
        <DayGroups today={today} tomorrow={tomorrow} rowTag={rowTag} dayRowTag={dayRowTag} />
      )}
    </section>
  );
}

/**
 * What the list shows of the bags it has: filtered, searched, sorted, and split by day.
 * @param {{ offers: any[] | null, limit: number | null, filters: Set<string>, sort: import("@/lib/rescue-sort").RescueSort, dayOf: (o: any) => import("@/lib/rescue-filters").BagDay, now: any, searchRows: (rows: any[]) => any[] }} props
 */
function arrangeBags({ offers, limit, filters, sort, dayOf, now, searchRows }) {
  // The full page filters; the home module (`limit`) shows a plain slice.
  const withFilters = !limit && offers && offers.length > 1;
  const counts = withFilters ? filterCounts(offers, filters, dayOf, now) : null;
  const shown = limit && offers ? offers.slice(0, limit)
    : offers && searchRows(filterBags(offers, filters, dayOf, now));
  // Before the filters on the full page: narrowing to one bag keeps «מיון».
  const sortable = (limit ? shown : offers)?.length > 1;
  const hasDistance = (shown || []).some((o) => typeof o.distance_km === "number");
  // «הכי קרוב» picked, then the location went away: fall back to the server's
  // order rather than sorting every row as "distance unknown".
  const order = sort === "near" && !hasDistance ? "time" : sort;
  const today = sortBags((shown || []).filter((o) => dayOf(o) === "today"), order);
  const tomorrow = sortBags((shown || []).filter((o) => dayOf(o) === "tomorrow"), order);
  return { withFilters, counts, shown, sortable, hasDistance, order, today, tomorrow };
}

/** Three rows of the list's own shape while it loads. @param {{ label: string, roomy: boolean }} props `roomy` keeps the height of the empty state. */
function LoadingRows({ label, roomy }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} data-testid="rescue-list-loading" className={`skeleton-reveal mt-4 md:border-t border-border ${roomy ? "min-h-[32rem]" : ""}`}>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex gap-3 py-4 border-b border-border">
          <SkeletonBlock watch={i === 0} className="w-16 h-16 rounded-lg shrink-0" />
          <div className="flex-1 grid gap-2 content-start">
            <SkeletonBlock className="w-2/3 h-4 rounded" />
            <SkeletonBlock className="w-1/2 h-3 rounded" />
            <SkeletonBlock className="w-24 h-5 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Nothing left after a search or a filter: say so, with the way back.
 * @param {{ searchQuery: string, onShowAll: () => void }} props
 */
function NoMatch({ searchQuery, onShowAll }) {
  const t = useTranslations("rescue");
  const tSearch = useTranslations("search.offer_scope");
  if (searchQuery) return <OfferSearchNoMatch query={searchQuery} kind="bags" onShowAll={onShowAll} testId="rescue-list-no-match" />;
  return (
    <div className="grid justify-items-start gap-2" data-testid="rescue-list-no-match">
      <p className="font-body-sm text-sm text-fg-muted">{t("list.filters.no_match")}</p>
      <Button variant="outlined" size="sm" onClick={onShowAll}>{tSearch("all_bags")}</Button>
    </div>
  );
}

/**
 * MEH-3702: today's bags, then tomorrow's. The day headings appear only once
 * a tomorrow bag is listed, so a list of today's bags looks as it did.
 * @param {{ today: any[], tomorrow: any[], rowTag: "h2" | "h3", dayRowTag: "h3" | "h4" }} props
 */
function DayGroups({ today, tomorrow, rowTag, dayRowTag }) {
  const tDay = useTranslations("events.list");
  const tRescue = useTranslations("rescue");
  const groups = tomorrow.length && today.length
    ? [
        { key: "today", rows: today },
        { key: "tomorrow", rows: tomorrow },
      ].filter((g) => g.rows.length > 0)
    : [{ key: null, rows: today.length ? today : tomorrow }];
  return (
    <>
      {groups.map((group, groupIndex) => (
        <div key={group.key || "all"} data-testid={group.key ? `rescue-list-group-${group.key}` : undefined}>
          {group.key && (
            // The same «היום» / «מחר» the events list shows, under the same heading as its months.
            <ListDivider as={rowTag} testId="rescue-list-day">
              {tDay(group.key === "tomorrow" ? "when_tomorrow" : "when_today")}
            </ListDivider>
          )}
          <ul className={group.key ? "" : "mt-4"} data-testid="rescue-list-rows">
            {group.rows.map((offer, index) => (
              <li key={offer.id}>
                <BagRow offer={offer} pickupLabel={!group.key && tomorrow.length ? tRescue("offer_page.pickup_title_tomorrow") : undefined} headingTag={group.key ? dayRowTag : rowTag} lead={groupIndex === 0 && index === 0} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}
