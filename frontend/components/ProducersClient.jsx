// @ts-check
"use client";

import { Fragment, useState, useCallback, useEffect, useEffectEvent, useRef } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { useNoteChosenWay } from "@/lib/chosen-way";
import { producersToMapQuery, readDiscoveryScope, discoveryApiScope, discoveryFulfillmentMode, discoveryFulfillmentChips } from "@/lib/filter-url";
import { useTranslations } from "next-intl";
import Breadcrumb from "@/components/Breadcrumb";
import BusinessListHeading from "@/components/BusinessListHeading";
import ProducerCard from "@/components/ProducerCard";
import SearchProductRow from "@/components/SearchProductRow"; // 14/12/2026 product results
import { useSearchProductsByPrice } from "@/components/SearchProductsByPrice";
import SearchOfferRow, { useSearchOffers } from "@/components/SearchOffers";
import ChipScrollRow from "@/components/ChipScrollRow";
import ProducersServiceRail from "@/components/ProducersServiceRail";
import { SERVICE_CHIP_KEYS } from "@/lib/map-chips";
import { useCategoryChips } from "@/lib/use-category-chips"; // MEH-3080
import LocationModal from "@/components/LocationModalLazy";
import HomeFulfillmentChoice from "@/app/[locale]/home/HomeFulfillmentChoice";
// MEH-1825: day axis on the canonical listing surface — same component home
// mounts, and the same whitelist the backend validates delivery_day against.
import OrderDateRow, { initOrderDate } from "@/components/OrderDateRow"; // MEH-4074
import { keepFocusedChipClear } from "@/lib/keep-focused-chip-clear";
import BackToTop from "@/components/BackToTop";
import { SkeletonProducerGrid } from "@/components/Skeleton";
import { useAnsweredSearch } from "@/lib/use-answered-search";
import { rowOffWhenNothingFound } from "@/lib/row-off-when-nothing-found";
import { useListReturn } from "@/lib/use-list-return";
import { SORT_DEFAULT, SORT_DISTANCE, sortValuesFor, initSortFromParams, sortRequestParams, hasOrder } from "@/lib/producers-sort";
import {
  buildChipParams,
  visibleAxisChips,      // MEH-2767: the one chip gate (was MEH-1934 + MEH-2131)
  // MEH-1881: the /producers-specific pair. The bare CHIPS_CONFIG /
  // CHIPS_DEFAULT are SHARED with the home grid (HomeProducersGrid.jsx:70), so
  // importing those here and appending to them leaks the open-now chip onto a
  // surface this ticket does not touch.
  PRODUCERS_CHIPS_CONFIG as CHIPS_CONFIG,
  PRODUCERS_CHIPS_DEFAULT as CHIPS_DEFAULT,
  withChipGroups,        // MEH-1862
} from "@/lib/producer-filters";
// MEH-1862: the same sheet /map mounts (FilterChipsBar.jsx:96), now given this
// surface's own axes. A second copy would be the two-mechanisms smell the
// workflow rules name — /map and /producers are both discovery surfaces and
// their filter IA should not diverge again.
import { applyAxisToggle, normalizeAxisState } from "@/lib/filter-taxonomy"; // MEH-4379
import { useFiltersOnArrival, useMobileDiscoveryToolbar, useSortOnArrival } from "@/lib/mobile-discovery-toolbar";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";
import { optionalChunk } from "@/lib/optional-chunk";
import usePersonalMatch from "@/lib/use-personal-match";
import { orderForMatch, personalMatchOn } from "@/lib/personal-match";
import { withChipIcons } from "@/lib/chip-icons";
// eslint-disable-next-line structural/saved-city-render -- painted inside the location dialog and the filter sheet, closed until she taps
import { readUserCity, useUserCity, useUserCityInRender } from "@/lib/use-user-city";
import { useUserLocation } from "@/lib/user-location";
import { canLocate, getDeviceFix } from "@/lib/locate-city";
import { cityMatchKey } from "@/lib/order-delivery-days";
import { useLatestRef } from "@/lib/use-latest-ref";
import { useSeededState } from "@/lib/use-seeded-state";
import { useOrderReset } from "@/lib/use-order-reset";
import { joinPages, nextListPage } from "@/lib/next-list-page";
import { showToast } from "@/lib/toast";
import { trackEvent } from "@/lib/analytics";
import CatalogEmptyState from "@/components/ProducersCatalogEmptyState";
import api from "@/lib/api";
import { useFacetCounts } from "@/lib/use-facet-counts";
import { fetchCatalogSnapshot, useCatalogSnapshot } from "@/lib/use-catalog-snapshot";
import EnSearchNotice from "@/components/EnSearchNotice";
import SearchCorrectionNote from "@/components/SearchCorrectionNote"; // MEH-4562
import { readCorrectedQuery, readSearchRelated } from "@/lib/corrected-query"; // MEH-4562
import SearchResultsTitle from "@/components/SearchResultsTitle";
import { CategoriesResponseSchema } from "@/lib/api-responses";
import Button from "@/components/ui/Button";
import ListLoadError from "@/components/ui/ListLoadError";
import ButtonSpinner from "@/components/ButtonSpinner";
import SlowLoadingWatch from "@/components/ui/SlowLoadingWatch";
import { cardImagePriority } from "@/lib/card-image-priority";
import { PageOverflowState, ServerPageLinks } from "@/components/ProducersPageLinks";
import DiscoveryAppliedFilters, { AppliedFiltersNote, AppliedFiltersRow } from "@/components/DiscoveryAppliedFilters";
import BusinessCardGrid from "@/components/BusinessCardGrid";
import BusinessListBar from "@/components/BusinessListBar";
import ListCount from "@/components/ListCount";
import DiscoveryLocationFilters from "@/components/DiscoveryLocationFilters";
import { useHydrated, useMountMoment } from "@/lib/use-client-store";
import { reportSearchImpressions } from "@/lib/search-impressions"; // MEH-4613
import useIsraelToday from "@/lib/use-israel-today";
import PageTitle from "@/components/ui/PageTitle";
import DiscoverySort from "@/components/DiscoverySort";
import ProducersResultsCount from "@/components/ProducersResultsCount";
import Card from "@/components/ui/Card";
import Pressable from "@/components/ui/Pressable";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import { ArrangementHeading, WhenPill, useWhenLabel } from "@/components/WhenFilter";
import { byDateMatch, startsArrangement } from "@/lib/date-match";
import { DISCOVERY_CHIP, DISCOVERY_CHIP_SELECTED, DISCOVERY_PINNED } from "@/components/ui/discovery-chip";
import { restoreTypedBeforeSubmit, typedBeforeHydration } from "@/lib/replay-prehydration-input"; // MEH-4710
import { useCityLabel } from "@/lib/place-names-context";

// MEH-4360: opens only after a tap, so its code loads then (spec 60, first-load budget).
// Drawn only when nothing was found, so a list with results does not carry it.
const FilterEmptyState = dynamic(
  optionalChunk(() => import("@/components/ProducersFilterEmptyState").then((file) => ({ default: file.FilterEmptyState })), "FilterEmptyState"),
  { loading: () => <SkeletonProducerGrid followsView count={8} /> },
);
const PersonalMatchSheet = dynamic(windowChunk(() => import("@/components/PersonalMatchSheet"), "PersonalMatchSheet"), { ssr: false, loading: WindowLoading });
const FilterSheet = dynamic(windowChunk(() => import("@/components/FilterSheet"), "FilterSheet"), { ssr: false, loading: WindowLoading });

const FILTER_LIMIT = 100;
const PAGE_SIZE = 24; // matches PER_PAGE in page.jsx

// MEH-2634: the empty state offers the live `categoryChips` (`?category=<id>`, MEH-1081),
// not the old hardcoded free-text escape chips that could lead to a second empty state.

function initChipsFromParams(searchParams) {
  const result = { ...CHIPS_DEFAULT };
  for (const chip of CHIPS_CONFIG) {
    if (searchParams.get(chip.key) === "1") result[chip.key] = true;
  }
  return normalizeAxisState(result); // MEH-4379
}

function initDaysFromParams(searchParams) {
  return readDiscoveryScope(searchParams).days;
}

// MEH-4519: a hand on its way to «סינון» asks for the catalog, so the open-now
// row (it needs the catalog and the clock) is there when the sheet opens. The
// waiting useCatalogSnapshot takes the same answer; it handles a failure.
const askCatalogEarly = () => {
  fetchCatalogSnapshot().catch(() => { /* only a head start: the waiting useCatalogSnapshot reads it again and handles a failure */ });
};

// MEH-4467: the list's title, so the cards' h3 have an h2 above them. A role,
// not a tag: with no count the line is empty and is no heading.
const countHeadingProps = (text) => (text ? { role: "heading", "aria-level": 2 } : {});

export default function ProducersClient({
  initialItems,
  initialTotal,
  initialPage,
  totalPages,
  perPage,
  // MEH-1864: server-computed rating-data gate. Defaults to false so any caller
  // that has not measured the catalog gets the conservative (hidden) state.
  ratingSortEnabled = false,
  // MEH-4063: the server's /categories and its counts for the gated chips, so
  // both rows are in the first HTML. The reads below still run and replace them.
  initialCategories = null,
  initialChipGate = null,
}) {
  const t = useTranslations("producers");
  const cityLabel = useCityLabel();
  const tLoad = useTranslations("map.errors"); // shared with /map's list
  const tGeo = useTranslations("map.client.errors"); // MEH-2616: shared with /map's GPS button
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();
  const appliedQuery = useRef(queryString);
  const observedQuery = useRef(queryString);
  // The address the filters on screen were read from; behind `queryString` for one draw after a move (MEH-4821).
  const [readQuery, setReadQuery] = useState(queryString);

  // MEH-990: city chip is text-only like the rest of CHIPS_CONFIG (Emoji LOCK,
  // MEH-657) — dropped the 📍 icon string that ChipScrollRow rendered raw.
  const cityChipDef = { key: "city", label: t("filters.city_chip") };

  const [chips, setChips] = useState(() => initChipsFromParams(searchParams));
  // MEH-2131: the clock for the open-now zero-result guard. `null` on the
  // server pass AND on the first client render, so both produce the same DOM;
  // the effect below fills it in afterwards. Reading `new Date()` during render
  // is exactly what lib/order-window-status.js's header warns against — the status is
  // time-derived, so a server pass and hydration can disagree.
  // MEH-4467: read once on mount as a store (see useMountMoment).
  const openNowClock = useMountMoment();
  const [cityFilter, setCityFilter] = useState(() => searchParams.get("city") || null);
  const cityIntent = useRef(readDiscoveryScope(searchParams).intent || "delivery");
  const [shownIntent, setShownIntent] = useState(() => readDiscoveryScope(searchParams).intent || "delivery"); // render reads this mirror
  const setCityIntent = (intent) => { cityIntent.current = intent; setShownIntent(intent); };
  // MEH-1825: delivery-day axis. Two guards on hydration, both from the
  // acceptance criteria: an unknown ?delivery_day= value is dropped against
  // the DELIVERY_DAYS whitelist (so a hand-edited URL never reaches the API
  // and 422s), and a day WITHOUT a city is dropped because the backend
  // semantics are same-row EXISTS over (delivery_city, delivery_day) — a day
  // alone filters nothing meaningful. `dayFilterRef` mirrors the state for
  // the same reason `sortOrderRef` does: syncUrl/fetchFiltered are
  // useCallback([]) and must read the current value without being recreated
  // or growing a parameter at every existing call site. Set synchronously in
  // the handlers below, before any callback that reads it fires.
  // MEH-2036: the axis is a SET. Hydration reads the plural first and falls
  // back to the legacy singular, so an old shared ?delivery_day= deep-link
  // keeps working verbatim. Unknown and duplicate members are dropped rather
  // than 422'd (the MEH-1645 asymmetry: untrusted at the API, recoverable typo
  // in the browser), and the whole set still requires a city.
  const [dayFilters, setDayFilters] = useState(() => initDaysFromParams(searchParams));
  const dayFilterRef = useRef(dayFilters);
  useEffect(() => { dayFilterRef.current = dayFilters; }, [dayFilters]);
  // MEH-4074: «למתי?» — a date replaces the weekday chip; the ref as dayFilterRef.
  const today = useIsraelToday();
  const [orderDate, setOrderDate] = useState(() => initOrderDate(searchParams, today));
  const orderDateRef = useRef(orderDate); const [orderDateEpoch, bumpOrderDate] = useState(0); // remounts the row on clear / Back
  const [filteredItems, setFilteredItems] = useState(null);
  // A failed request is an error with a retry, never an empty list (ListLoadError).
  const [filterFailed, setFilterFailed] = useState(false);
  const [sortedPage, setSortedPage] = useState({ status: "ok", attempt: 0 }); // "ok" | "waiting" (new order, first page on its way) | "failed" | "retrying"
  const [moreFailed, setMoreFailed] = useState(false);
  // MEH-1483: sort axis. `sortOrderRef` mirrors it so the stable-identity
  // callbacks (syncUrl / fetchFiltered / loadNextPage, all useCallback([])) can
  // read the current value without being recreated on every sort change; the
  // ref is set synchronously in handleSortChange (before any callback fires).
  const [sortOrder, setSortOrder] = useState(() =>
    initSortFromParams(searchParams, ratingSortEnabled),
  );
  const sortOrderRef = useRef(sortOrder);
  useEffect(() => { sortOrderRef.current = sortOrder; }, [sortOrder]);
  // MEH-2294: the visitor's location fix (null until one exists). Updates live
  // on the user-location event — a GPS grant on /map or the LocationModal
  // enables the distance option without a reload. `locRef` mirrors it for the
  // useCallback([]) fetchers, exactly like sortOrderRef.
  const userLoc = useUserLocation();
  // MEH-2616: true while a "מרחק" pick waits on the browser's location answer.
  // Disables the select (as on /map) so a second pick cannot race the first.
  const [geoSortPending, setGeoSortPending] = useState(false);
  const locRef = useRef(userLoc);
  useEffect(() => { locRef.current = userLoc; }, [userLoc]);
  // The order actually requested: a distance choice with no fix (deep-link
  // before hydration, or a cleared location) falls back to the default.
  const effectiveSort = sortOrder === SORT_DISTANCE && !userLoc ? SORT_DEFAULT : sortOrder;
  const distanceOrigin =
    effectiveSort === SORT_DISTANCE ? `${userLoc.lat},${userLoc.lng}` : null;
  // Unfiltered-mode base list: the SSR page by default; replaced with a freshly
  // fetched sorted page 1 when a non-default sort is active (the [sortOrder]
  // effect below). Infinite-scroll pages accumulate in appendItems on top.
  const [baseItems, setBaseItems] = useState(initialItems);
  const [loading, setLoading] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  // MEH-2569: the day panel portals here, under the one filter row — a state
  // ref, so the chip re-renders with the node once it exists (as on home).
  // MEH-1862: the attribute sheet's open state. Per-instance, like /map's.
  const [sheetOpen, setSheetOpen] = useState(false);
  // MEH-2767: the unfiltered catalog the chip gate counts (see visibleChipDefs).
  // MEH-4519: with the server's counts here, the whole list is asked for only
  // when the sheet opens (as on home, HomeProducersGrid.jsx), not on every load.
  const catalogSnapshot = useCatalogSnapshot(null, { defer: Boolean(initialChipGate) && !sheetOpen });
  // Stable identity on purpose (PR #1565 review, carried over from /map): an
  // inline arrow would be a new function every render, and `chips` changes on
  // every toggle — that would tear down and re-arm FilterSheet's [open, onClose]
  // keydown effect mid-interaction and yank focus back to the first row.
  const closeSheet = useCallback(() => setSheetOpen(false), [setSheetOpen]);
  const savedUserCity = useUserCityInRender();
  const { setCity: setUserCity } = useUserCity();
  const mountFetched = useRef(false);

  // Infinite scroll state (unfiltered mode only)
  const [appendItems, setAppendItems] = useState([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(initialPage < totalPages);
  const [nextPage, setNextPage] = useState(initialPage + 1);

  // MEH-159: live total so the counter stays accurate after admin deletes.
  const [liveTotal, setLiveTotal] = useState(initialTotal);
  const sentinelRef = useRef(null);

  const [searchQ, setSearchQ] = useState(() => searchParams.get("q") || "");
  // MEH-4562: the query the backend searched instead of searchQ, when it
  // corrected a misspelt word (X-Corrected-Query); null otherwise.
  const [searchMeta, setSearchMeta] = useState({ corrected: null, related: false });
  const correctedQ = searchMeta.corrected;
  // MEH-4562: «לחפש בכל זאת» was pressed for this exact query — ask for it as
  // typed. A new query differs from it, so the next search corrects again.
  const asTypedRef = useRef("");

  // MEH-1081 (MEH-1077 DISC-04): canonical category axis — chip row backed by
  // ?category=<id>. MEH-1465: multi-select — categoryFilter is now an ARRAY of
  // selected category-id strings, serialized as repeated ?category=<id> (the
  // backend + api paramsSerializer `{ indexes: null }` OR over the list). A
  // legacy single ?category=X deep-link hydrates identically (getAll → ["X"]).
  const [categoryFilter, setCategoryFilter] = useState(
    () => searchParams.getAll("category"),
  );
  const [categories, setCategories] = useState(() => {
    const parsed = CategoriesResponseSchema.safeParse(initialCategories);
    return parsed.success ? parsed.data : [];
  });

  // MEH-820: free-text search box driving the existing q filter.
  // Re-seeded in render when q changes elsewhere (chip ×, clear all, Back).
  const [searchInput, setSearchInput] = useSeededState(searchQ, () => searchQ);
  // MEH-3080: the in-page search gives way to the Header's once the Header
  // connects. Text she typed into it before hydration (it shows when the reveal
  // gate times out) keeps it until she submits, or her text and Enter vanish
  // with the field. The server renders the form either way: no mismatch.
  const [fallbackHeld, setFallbackHeld] = useState(() => typedBeforeHydration("producers-search-input").trim() !== "");
  const searchInputRef = useRef(null);
  const shouldFocus = searchParams.get("focus") === "1";

  // ?focus=1 → focus the input on mount. The header search button lands here
  // with it (MEH-819).
  // MEH-2987: the header search pushes /producers?focus=1 even when she is
  // already here, which wipes q / category / chips from the URL while the page
  // keeps showing them (a refresh or a shared link then loses the search).
  // Once focused, write the live filter state back over that URL.


  const hasActiveChips =
    Object.values(chips).some(Boolean) || !!cityFilter || !!searchQ || categoryFilter.length > 0 || !!orderDate;
  // Filters with no list yet (a shared link before its fetch) is loading too:
  // the first frame is the skeleton, not «נמצאו 0» (rule 44).
  const listLoading = loading || (hasActiveChips ? filteredItems === null && !filterFailed : sortedPage.status === "retrying");
  const listFailed = !listLoading && (hasActiveChips ? filterFailed : sortedPage.status === "failed");
  const displayItems = hasActiveChips
    ? (filteredItems ?? [])
    : joinPages(baseItems, appendItems);
  // MEH-4360: «התאמה אישית» — the matching businesses first, none hidden.
  // MEH-4360 (Sapir 7/12): the quiz waits for a large enough catalogue. The
  // server's whole-catalogue total, so the chip never appears after load.
  const matchOn = personalMatchOn(initialTotal);
  const match = usePersonalMatch({ noMatchText: t("personal_match.no_match"), enabled: matchOn });
  const shownItems = byDateMatch(orderForMatch(displayItems, { ...match, whole: !hasActiveChips }));
  // MEH-4613: which businesses this search showed, for their owners' insights.
  // Not while a fetch is in flight: the list on screen still answers the last search.
  useEffect(() => {
    if (searchQ && !listLoading) reportSearchImpressions(searchQ, shownItems);
  }, [searchQ, listLoading, shownItems]);
  // MEH-4239: the list on screen, as the server was asked for it, so the panel's
  // numbers are counted over the same list.
  const [listParams, setListParams] = useState({});
  const listParamsOf = useCallback((chipState, city, q, category) => ({
    ...buildChipParams(chipState),
    ...discoveryApiScope({
      city, intent: chipState.has_delivery ? "delivery" : cityIntent.current, days: dayFilterRef.current, orderDate: orderDateRef.current,
      text: q, categoryIds: category,
    }),
    ...(q && asTypedRef.current === q ? { as_typed: true } : null), // MEH-4562
  }), []);
  // MEH-3810: Back from a card brings back the loaded pages and the place (lib/use-list-return.js).
  const restoredOnReturn = useRef(false);
  const rereadingPages = useRef(false); // lib/next-list-page.js
  const orderChanges = useRef(0); // which order a request in flight was sent for
  useListReturn({ key: "producers",
    enabled: !listFailed && (!loading || displayItems.length > 0),
    rememberFirstPage: true,
    pages: { items: hasActiveChips ? (filteredItems ?? []) : appendItems, nextPage, hasMore, total: liveTotal },
    restore: (p) => {
      restoredOnReturn.current = true; // the mount fetch and the sort effect's mount pass leave these rows alone
      if (hasActiveChips) { setFilteredItems(p.items); setListParams(listParamsOf(chips, cityFilter, searchQ, categoryFilter)); return; }
      setAppendItems(p.items); setNextPage(p.nextPage); setHasMore(p.hasMore); setLiveTotal(p.total);
    },
  });
  // A selected service can sit off-screen in the category rail on a phone.
  // Keep it in the visible summary; the desktop quick control stays put.
  const activeChipDefs = CHIPS_CONFIG.filter((chip) => chips[chip.key]);

  const syncUrl = useCallback(
    // MEH-1081: category rides the same URL sync as chips/city/q.
    // MEH-1084 (MEH-1077 DISC-06): `method` picks the history verb — "push"
    // for a category *selection* (perceived as a new view → Back cancels the
    // category and returns to the prior view), "replace" (default) for chip /
    // city / search refinement and category *clear* (transient — a push there
    // would force a double-Back to escape). The param set written is identical
    // for both verbs, so the MEH-1081/1083 serializer is untouched.
    (chipState, city, q, category, method = "replace") => {
      const params = new URLSearchParams();
      // MEH-1465: category is an array → repeated ?category=<id> (OR union),
      // matching the api paramsSerializer. The `?? []` guards the legacy
      // call-sites (city-× / search-×) that omit the arg (→ no category params).
      for (const id of category ?? []) params.append("category", id);
      for (const chip of CHIPS_CONFIG) {
        if (chipState[chip.key]) params.set(chip.key, "1");
      }
      if (city) params.set("city", city);
      if (city && cityIntent.current === "nearby" && !chipState.has_delivery) params.set("city_intent", "nearby");
      // MEH-1825: the day rides the URL only alongside a city — the same
      // precondition the ghost row states, enforced here so a shared link can
      // never carry a day that the page would then ignore on load.
      // MEH-2036: repeated ?delivery_days= keys, matching the api
      // paramsSerializer and the category loop above. The legacy singular is
      // READ on hydration but never written back — one canonical serialization.
      if (city) for (const d of dayFilterRef.current) params.append("delivery_days", d);
      if (orderDateRef.current) params.set("available_on", orderDateRef.current); // MEH-4074
      if (q) params.set("q", q);
      // MEH-1483: mirror the active sort to ?sort= (omitted at the default so
      // the plain /producers URL is unchanged). Read from the ref so this
      // callback stays referentially stable.
      if (sortOrderRef.current !== SORT_DEFAULT) params.set("sort", sortOrderRef.current);
      const qs = params.toString();
      appliedQuery.current = qs;
      // MEH-1294: mirror to the URL via the shallow History API, NOT router.push/
      // replace. A Next navigation here is an RSC round-trip (Phase 0: 2 route
      // ?_rsc per filter action) that also re-suspends the page.jsx Suspense
      // boundary (the MEH-1085 DISC-08 state-reset class). Same-URL guard first;
      // window.location.pathname keeps the locale prefix on /en (the old
      // hardcoded "/producers" dropped it). MEH-1084 push/replace semantics are
      // preserved verbatim: pushState for a category selection (Back cancels it),
      // replaceState for chip/city/search refinement and category clear.
      // REUSES: frontend/app/[locale]/events/EventsClient.jsx:159-170.
      if (typeof window === "undefined") return;
      const current = window.location.search.replace(/^\?/, "");
      if (qs === current) return;
      const path = window.location.pathname;
      const url = qs ? `${path}?${qs}` : path;
      if (method === "push") window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    [],
  );

  // MEH-2987: the ?focus=1 effect (see above); the event reads live filters.
  const restoreUrl = useEffectEvent(() => syncUrl(chips, cityFilter, searchQ, categoryFilter));
  useEffect(() => {
    if (!shouldFocus) return;
    searchInputRef.current?.focus();
    restoreUrl();
  }, [shouldFocus]);

  const filterReqRef = useRef(0);
  const metaQ = useRef(searchQ);
  const fetchFiltered = useCallback((chipState, city, q, category) => {
    const params = listParamsOf(chipState, city, q, category);
    setListParams({ ...params });
    if (Object.keys(params).length === 0) {
      filterReqRef.current += 1; // drop any fetch still in flight
      setFilteredItems(null); setFilterFailed(false);
      setSearchMeta({ corrected: null, related: false });
      setLoading(false);
      return;
    }
    // MEH-1483: sort added AFTER the no-filters check so a bare sort never
    // keeps the page in filtered mode — clearing the last filter still returns
    // to the unfiltered (infinite-scroll) list, whose sort the effect drives.
    // MEH-2294: distance carries lat+lng (and nothing when there is no fix).
    Object.assign(params, sortRequestParams(sortOrderRef.current, locRef.current));
    // MEH-2987: last request wins. Back/Forward (and fast chip taps) can put two
    // fetches in flight; without this an older response landing last would
    // overwrite the list the URL and chips now describe.
    const reqId = ++filterReqRef.current;
    const isLatest = () => reqId === filterReqRef.current;
    setLoading(true); setFilterFailed(false);
    // MEH-4562: never the previous query's note. The same words keep theirs until the answer, so nothing jumps.
    if (metaQ.current !== q) setSearchMeta({ corrected: null, related: false });
    metaQ.current = q;
    api
      .get("/producers", { params: { ...params, limit: FILTER_LIMIT, offset: 0 } })
      .then((r) => {
        if (!isLatest()) return;
        const items = Array.isArray(r.data) ? r.data : [];
        setFilteredItems(items);
        setSearchMeta({ corrected: readCorrectedQuery(r.headers), related: readSearchRelated(r.headers) });
        trackEvent("producers_filter_results", { count: items.length });
      })
      .catch(() => { if (isLatest()) { setFilteredItems(null); setFilterFailed(true); } })
      .finally(() => { if (isLatest()) setLoading(false); });
  }, [listParamsOf]);

  // A cached listing can return from the map with a new query without
  // remounting or emitting popstate. Observe Next navigations as well as
  // browser Back/Forward, while ignoring shallow URL writes made by this list.
  const restoreFromUrl = useCallback(() => {
    if (!/\/producers\/?$/.test(window.location.pathname)) return;
    const nextQuery = window.location.search.slice(1);
    if (appliedQuery.current === nextQuery) return;
    appliedQuery.current = nextQuery;
    const sp = new URLSearchParams(nextQuery);
    const nextChips = initChipsFromParams(sp);
    const nextCity = sp.get("city") || null;
    cityIntent.current = readDiscoveryScope(sp).intent || "delivery"; setShownIntent(cityIntent.current);
    const nextDays = initDaysFromParams(sp);
    const nextQ = sp.get("q") || "";
    const nextCategory = sp.getAll("category");
    setChips(nextChips); setCityFilter(nextCity);
    setDayFilters((dayFilterRef.current = nextDays));
    setOrderDate((orderDateRef.current = initOrderDate(sp))); bumpOrderDate((n) => n + 1);
    setSearchQ(nextQ); setSearchInput(nextQ);
    asTypedRef.current = ""; // MEH-4562: as_typed is not in the URL
    setCategoryFilter(nextCategory);
    // fetchFiltered clears to the unfiltered list itself when nothing is set.
    fetchFiltered(nextChips, nextCity, nextQ, nextCategory);
    // Sort is not restored from the entry (it has its own refetch effect),
    // so rewrite this entry with the sort the view is actually in — the URL
    // must never claim a sort the list is not showing.
    syncUrl(nextChips, nextCity, nextQ, nextCategory);
  }, [fetchFiltered, syncUrl, setSearchQ, setSearchInput, setChips, setCityFilter, setDayFilters, setOrderDate, setCategoryFilter, setShownIntent]);
  useEffect(() => {
    if (observedQuery.current === queryString) return;
    observedQuery.current = queryString; restoreFromUrl(); setReadQuery(queryString);
  }, [queryString, restoreFromUrl]);
  // MEH-4100: the first draw judges ?order_date= by the server's day, which a cached page can keep past
  // midnight. When the visitor's own day answers differently, the URL is read again, as on Back.
  const judgedDay = useRef(today);
  useEffect(() => {
    if (judgedDay.current === today) return;
    judgedDay.current = today;
    if (initOrderDate(new URLSearchParams(window.location.search), today) === orderDateRef.current) return;
    appliedQuery.current = null; restoreFromUrl();
  }, [today, restoreFromUrl]);
  useEffect(() => {
    window.addEventListener("popstate", restoreFromUrl);
    return () => window.removeEventListener("popstate", restoreFromUrl);
  }, [restoreFromUrl]);

  const loadNextPage = useCallback(() => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true); setMoreFailed(false);
    // An answer that lands after the order changed belongs to the old list.
    const sentFor = orderChanges.current;
    const isCurrent = () => sentFor === orderChanges.current;
    api
      .get("/producers", {
        params: {
          limit: PAGE_SIZE,
          offset: (nextPage - 1) * PAGE_SIZE,
          // MEH-1483: carry the active sort into every infinite-scroll page so
          // the order holds across pages (omitted at the default).
          // MEH-2294: distance pages carry the same lat+lng origin.
          ...sortRequestParams(sortOrderRef.current, locRef.current),
        },
      })
      .then((r) => {
        if (!isCurrent()) return;
        const items = Array.isArray(r.data) ? r.data : [];
        // MEH-3810: by id, so a page that lands twice (an observer from before a
        // Back restore, or a day's order that changed under the list) is not drawn twice.
        const shownIds = new Set([...baseItems, ...appendItems].map((p) => p.id));
        const fresh = items.filter((it) => !shownIds.has(it.id));
        setAppendItems((prev) => [...prev, ...fresh.filter((it) => !prev.some((p) => p.id === it.id))]);
        // MEH-159: sync total from fresh header on every page load.
        const freshTotal = Number(r.headers["x-total-count"]);
        if (!Number.isNaN(freshTotal) && freshTotal >= 0) setLiveTotal(freshTotal);
        const next = nextListPage({
          page: nextPage, got: items.length, pageSize: PAGE_SIZE, shown: shownIds.size + fresh.length,
          // A list opened at ?page=2 is short of page 1 on purpose.
          total: initialPage === 1 ? freshTotal || 0 : 0, rereading: rereadingPages.current,
        });
        rereadingPages.current = Boolean(next?.rereading);
        if (next) setNextPage(next.page);
        else setHasMore(false);
      })
      .catch(() => { if (isCurrent()) setMoreFailed(true); }) // there are more; asking again is the visitor's tap
      .finally(() => setLoadingMore(false));
  }, [loadingMore, hasMore, nextPage, baseItems, appendItems, initialPage]);

  // Paging before the new order's first page lands would skip businesses.
  const awaitingFirstPage = sortedPage.status === "waiting";
  // IntersectionObserver — fires when the sentinel enters the viewport.
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || hasActiveChips || moreFailed || listFailed || listLoading || awaitingFirstPage) return;
    const observer = new IntersectionObserver(
      // The LAST entry is the current state: a busy phone delivers «not yet» and
      // «now» in one call, and the first of the two left the list stuck at 24.
      (entries) => { if (entries.at(-1)?.isIntersecting) loadNextPage(); },
      { rootMargin: "300px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, hasActiveChips, moreFailed, listFailed, listLoading, awaitingFirstPage, loadNextPage]);

  // Effect event: the effects below read the filters, not keyed on them.
  const refetchActiveFilters = useEffectEvent(() => {
    if (hasActiveChips) fetchFiltered(chips, cityFilter, searchQ, categoryFilter);
  });

  // Fetch on mount if URL already has active chips/search (shared link / back-nav).
  // Until it lands, listLoading shows the skeleton.
  useEffect(() => {
    if (mountFetched.current) return;
    mountFetched.current = true;
    if (restoredOnReturn.current) return;
    refetchActiveFilters();
  }, []);

  // MEH-1483: keep the unfiltered base list in sync with the sort axis. Keyed on
  // sortOrder ONLY (not on the filters) so toggling a filter never resets the
  // infinite-scroll position — this fires on mount (only for a non-default
  // deep-link) and on every real sort change. It refetches page 1 even while
  // filters are active, so the base is already correct the moment the last
  // filter is cleared. `prevSortRef` skips the default-sort mount no-op so the
  // first paint stays byte-identical to the SSR order.
  // MEH-2294: keyed on the EFFECTIVE sort plus the distance origin, so a fix
  // arriving after a ?sort=distance deep-link (or the origin moving) refetches
  // too. On a real change the filtered list is refetched here as well — this
  // effect is the single owner of "the order changed", so the select handler
  // and a live location event cannot double-fetch.
  // MEH-4467: reset in render (lib/use-order-reset.js); the fetch is below.
  useOrderReset(
    { sort: effectiveSort, origin: distanceOrigin, items: initialItems, page: initialPage, pages: totalPages, isDefault: effectiveSort === SORT_DEFAULT },
    (restoreServerPage) => {
      setAppendItems([]); setMoreFailed(false);
      setSortedPage((s) => ({ ...s, status: restoreServerPage ? "ok" : "waiting" }));
      if (!restoreServerPage) return;
      setBaseItems(initialItems); // the exact SSR order + pagination
      setNextPage(initialPage + 1);
      setHasMore(initialPage < totalPages);
    },
  );
  const prevSortRef = useRef(effectiveSort);
  const prevOriginRef = useRef(distanceOrigin);
  useEffect(() => {
    const changed =
      prevSortRef.current !== effectiveSort || prevOriginRef.current !== distanceOrigin;
    prevSortRef.current = effectiveSort;
    prevOriginRef.current = distanceOrigin;
    if (changed) {
      restoredOnReturn.current = false; // the restored pages went with the old order
      orderChanges.current += 1;
      rereadingPages.current = false;
    }
    const keepPages = restoredOnReturn.current;
    if (changed) refetchActiveFilters();
    if (effectiveSort === SORT_DEFAULT) return; // the render above restored the SSR page
    // No global `loading` flip here — keep the current grid + the sort select
    // visible and swap baseItems in when the sorted page 1 arrives (avoids a
    // skeleton flash + hiding the control the user just used).
    let cancelled = false;
    api
      .get("/producers", {
        params: { ...sortRequestParams(effectiveSort, locRef.current), limit: PAGE_SIZE, offset: 0 },
      })
      .then((r) => {
        if (cancelled) return;
        const items = Array.isArray(r.data) ? r.data : [];
        setBaseItems(items);
        setSortedPage((s) => ({ ...s, status: "ok" }));
        const freshTotal = Number(r.headers["x-total-count"]);
        if (!Number.isNaN(freshTotal) && freshTotal >= 0) setLiveTotal(freshTotal);
        if (keepPages) return;
        setHasMore(items.length === PAGE_SIZE);
        setNextPage(2);
      })
      .catch(() => {
        if (!cancelled) setSortedPage((s) => ({ ...s, status: "failed" }));
      });
    return () => { cancelled = true; };
    // Filter state is read (refetchActiveFilters), not keyed: a filter toggle
    // must never reset the infinite-scroll base (MEH-1483). A new server page
    // refetches the sorted page 1 too.
  }, [effectiveSort, distanceOrigin, initialItems, initialPage, totalPages, sortedPage.attempt]);

  const retryList = () => (hasActiveChips
    ? fetchFiltered(chips, cityFilter, searchQ, categoryFilter)
    : setSortedPage((s) => ({ status: "retrying", attempt: s.attempt + 1 })));

  // MEH-1081: load the DB categories for the radio row. Rule-19: shape
  // validated; on parse/network failure the row self-hides (categories=[]).
  useEffect(() => {
    api
      .get("/categories")
      .then((r) => {
        const parsed = CategoriesResponseSchema.safeParse(r.data);
        setCategories(parsed.success ? parsed.data : []);
      })
      .catch(() => { /* no category chips; lib/api.js reported a 5xx or a lost answer to Sentry */ });
  }, []);

  // MEH-159: revalidate total on tab focus so the counter stays fresh if
  // producers were deleted while the user had the tab in the background.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      api.get("/producers/count").then((r) => {
        const n = Number(r.data?.count);
        if (!Number.isNaN(n) && n >= 0) setLiveTotal(n);
      }).catch(() => { /* the shown total stays; lib/api.js reported a 5xx */ });
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, []);

  const toggleChip = (key) => {
    const next = applyAxisToggle(chips, key); // MEH-4379
    setChips(next);
    syncUrl(next, cityFilter, searchQ, categoryFilter);
    fetchFiltered(next, cityFilter, searchQ, categoryFilter);
    trackEvent("producers_chip_toggle", { chip: key, active: !chips[key] });
  };

  // Match the home/map sheet: clear refinements, not the location, category
  // or text. Changing the city is a separate explicit action.
  const clearAttributeChips = (preserveArea = false) => {
    const next = preserveArea ? { ...CHIPS_DEFAULT, has_delivery: chips.has_delivery, pickup_points: chips.pickup_points } : CHIPS_DEFAULT;
    setChips(next);
    if (!preserveArea) setDayFilters((dayFilterRef.current = []));
    setOrderDate((orderDateRef.current = "")); bumpOrderDate((n) => n + 1); // «מתי?» is in the panel (MEH-4074)
    syncUrl(next, cityFilter, searchQ, categoryFilter);
    fetchFiltered(next, cityFilter, searchQ, categoryFilter);
    trackEvent("producers_chips_clear");
  };

  // MEH-1465: multi-select OR. "הכל" ("all") is ChipScrollRow's reset sentinel →
  // clears the whole set; re-tapping a selected category removes it; any other
  // category is added to the union.
  // MEH-2783: a chip is a GROUP (same 6 as /map) → it toggles all its ids.
  const handleCategorySelect = (key) => {
    const next = categoryRowState.nextSelection(key); // MEH-3080: lib/use-category-chips.js
    setCategoryFilter(next);
    // MEH-1084: ADDING a category is a new view → push (Back removes it);
    // removing one or clearing to baseline is refinement → replace (a push there
    // would need a double-Back to escape).
    const method = next.length > categoryFilter.length ? "push" : "replace";
    syncUrl(chips, cityFilter, searchQ, next, method);
    fetchFiltered(chips, cityFilter, searchQ, next);
    trackEvent("producers_category_filter", { category: next });
  };

  // MEH-1483: sort select. Set the ref synchronously (before syncUrl/fetch read
  // it), flip state (fires the [sortOrder] effect → re-establishes the
  // unfiltered base), and refetch the filtered list in place when filters are
  // active so the visible results re-order immediately.
  //
  // MEH-2616: "מרחק" is a trigger, not a disabled option — the /map decision
  // (MEH-2014, MapClient.jsx handleSortChange). This page has no other way to
  // give a location, so a grey option here could never become usable. Picking
  // it without a fix asks the browser once; success stores the fix and applies
  // the sort, failure leaves the order as it was and says why. The request is
  // in-context only, never on page load.
  const handleSortChange = (value) => {
    if (value === SORT_DISTANCE && !userLoc) {
      requestDistanceSort();
      return;
    }
    applySort(value);
  };

  const applySort = (value) => {
    // hasLocation=true: applySort is only reached for distance once a fix
    // exists (or is being stored this tick by requestDistanceSort).
    const next = sortValuesFor(ratingSortEnabled, true).includes(value) ? value : SORT_DEFAULT;
    if (next === sortOrderRef.current) return;
    sortOrderRef.current = next;
    setSortOrder(next);
    syncUrl(chips, cityFilter, searchQ, categoryFilter);
    // MEH-2294: the filtered refetch now happens in the [effectiveSort] effect.
    trackEvent("producers_sort_change", { sort: next });
  };
  // MEH-2616: the location answer can land seconds after the pick, while the
  // chips/search stay usable. The callback calls the LATEST applySort through
  // this ref, so it syncs the URL with the current filters, not the ones
  // captured at pick time. `mountedRef` drops an answer that lands after unmount.
  const applySortRef = useLatestRef(applySort);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const requestDistanceSort = async () => {
    if (geoSortPending) return;
    if (!canLocate()) {
      showToast.error(tGeo("no_gps"));
      return;
    }
    setGeoSortPending(true);
    // Some browsers call NEITHER callback when the permission prompt is
    // dismissed (the 8 s timeout only starts after permission resolves), which
    // would leave the select disabled for good. Release it after 15 s; a late
    // answer still applies normally.
    const release = setTimeout(() => {
      if (mountedRef.current) setGeoSortPending(false);
    }, 15000);
    const fix = await getDeviceFix(
      { timeout: 8000, enableHighAccuracy: true },
      { shouldKeep: () => mountedRef.current },
    );
    clearTimeout(release);
    if (!mountedRef.current) return;
    setGeoSortPending(false);
    if ("error" in fix) {
      if (fix.error === "invalid") {
        showToast.error(tGeo("gps_unknown"));
        return;
      }
      // Never surface GeolocationPositionError.message. These strings name no
      // city picker — /producers has none that sets a sort origin, unlike
      // /map's sort.geo_* copy.
      const msgs = {
        denied: tGeo("permission_denied"),
        unavailable: tGeo("position_unavailable"),
        timeout: tGeo("timeout"),
      };
      showToast.info(msgs[fix.error] ?? tGeo("gps_unknown"));
      // sortOrder is untouched, so the controlled <select> snaps back.
      return;
    }
    applySortRef.current(SORT_DISTANCE);
  };

  const handleChipClick = (key) => {
    if (key === "city") {
      if (cityFilter) {
        setCityFilter(null);
        // MEH-1825: the day cannot outlive its city — drop it in the same
        // action, or re-picking a city later would silently restore a filter
        // the user never re-selected.
        dayFilterRef.current = [];
        setDayFilters([]);
        syncUrl(chips, null, searchQ, categoryFilter);
        fetchFiltered(chips, null, searchQ, categoryFilter);
      } else if (readUserCity()) {
        // MEH-1503: a saved city (localStorage user_city — seeded from the
        // profile on login by MEH-1485) filters instantly, no modal. Reuse
        // handleCitySelected so the apply path is identical to a modal pick
        // (setCityFilter + setUserCity → MEH-1485 write-back + syncUrl +
        // fetchFiltered + trackEvent).
        handleCitySelected(readUserCity());
      } else {
        setLocationModalOpen(true);
      }
    } else {
      toggleChip(key);
    }
  };

  const handleFulfillmentChange = (mode) => {
    const next = { ...chips, ...discoveryFulfillmentChips(mode) };
    setCityIntent(next.has_delivery ? "delivery" : "nearby");
    if (!next.has_delivery) setDayFilters((dayFilterRef.current = []));
    setChips(next);
    syncUrl(next, cityFilter, searchQ, categoryFilter);
    fetchFiltered(next, cityFilter, searchQ, categoryFilter);
  };

  const handleCitySelected = (city, { fromAreaPicker = false } = {}) => {
    if (fromAreaPicker || !cityFilter) setCityIntent(!chips.has_delivery && (fromAreaPicker || chips.pickup_points) ? "nearby" : "delivery");
    setLocationModalOpen(false);
    setCityFilter(city);
    setUserCity(city);
    syncUrl(chips, city, searchQ, categoryFilter);
    fetchFiltered(chips, city, searchQ, categoryFilter);
    trackEvent("producers_city_filter", { city });
  };

  // MEH-2186: drop the WHOLE day set at once — the ✕ of the days tag. The CITY is deliberately untouched — the day is the
  // narrowest axis and the point of the ✕ is to relax only it, which is what
  // separates it from the city chip's own ×.
  //
  // Days reach this page only from an older link (MEH-4074: «מתי?» replaced the
  // weekday chip), always with a city, so the city is passed as is. The ref is
  // set synchronously before syncUrl/fetchFiltered because both are
  // useCallback([]) and read the ref, not the state.
  const handleClearDays = () => {
    if (!dayFilterRef.current.length) return;
    dayFilterRef.current = [];
    setDayFilters([]);
    syncUrl(chips, cityFilter, searchQ, categoryFilter);
    fetchFiltered(chips, cityFilter, searchQ, categoryFilter);
    trackEvent("delivery_days_filter", { count: 0 });
  };

  // MEH-4074: a date or "" (cleared). An old link's weekdays give way to it.
  const handleOrderDate = (date) => {
    setOrderDate((orderDateRef.current = date));
    setDayFilters((dayFilterRef.current = []));
    syncUrl(chips, cityFilter, searchQ, categoryFilter);
    fetchFiltered(chips, cityFilter, searchQ, categoryFilter);
    trackEvent("order_date_filter", { set: Boolean(date) });
  };

  // MEH-4562: «לחפש בכל זאת» — the same filters, the query exactly as typed.
  const searchAsTyped = () => {
    asTypedRef.current = searchQ;
    trackEvent("search_as_typed", { surface: "producers" });
    fetchFiltered(chips, cityFilter, searchQ, categoryFilter);
  };

  // One listing search: both the shared Header and the no-Header fallback
  // commit locally, preserving every current discovery facet.
  const submitListingSearch = (value) => {
    const term = value.trim();
    asTypedRef.current = ""; // MEH-4562: a fresh submit is corrected again
    setSearchInput(term);
    setSearchQ(term);
    syncUrl(chips, cityFilter, term, categoryFilter);
    fetchFiltered(chips, cityFilter, term, categoryFilter);
  };
  const handleSearchSubmit = (e) => {
    e.preventDefault();
    // MEH-4710: restore text React wiped hydrating here; MEH-3153: read the field, not state.
    restoreTypedBeforeSubmit(e.currentTarget);
    submitListingSearch(searchInputRef.current?.value ?? searchInput);
    setFallbackHeld(false); // the Header shows the term from here on
  };

  const clearAll = () => {
    setChips(CHIPS_DEFAULT);
    setCityFilter(null);
    // MEH-1825: day is part of "everything". MEH-4074: and the date.
    dayFilterRef.current = [];
    setDayFilters([]);
    setOrderDate((orderDateRef.current = "")); bumpOrderDate((n) => n + 1);
    setSearchQ("");
    asTypedRef.current = ""; // MEH-4562
    setSearchMeta({ corrected: null, related: false });
    setCategoryFilter([]);
    setFilteredItems(null);
    syncUrl(CHIPS_DEFAULT, null, "", []);
    trackEvent("producers_clear_all");
  };

  // MEH-2987: the empty state's category chips. They were `<Link href=
  // "/producers?category=X">` — a navigation to the SAME route, and this
  // component reads q / category from the URL only once (the useState
  // initialisers above), so the URL changed and the page did not: the search
  // stayed, the list stayed empty. Same outcome the link meant (a fresh view
  // of that one category, everything else cleared), done through state.
  // DO NOT turn these back into same-route Links — MEH-2987.
  const pickEscapeCategory = (id) => {
    const next = [String(id)];
    setChips(CHIPS_DEFAULT);
    setCityFilter(null);
    dayFilterRef.current = [];
    setDayFilters([]);
    setOrderDate((orderDateRef.current = "")); bumpOrderDate((n) => n + 1);
    setSearchQ("");
    setCategoryFilter(next);
    // A new view, like any category selection (MEH-1084) → push, so Back
    // returns to the search she typed.
    syncUrl(CHIPS_DEFAULT, null, "", next, "push");
    fetchFiltered(CHIPS_DEFAULT, null, "", next);
    trackEvent("producers_empty_category_pick", { category: next });
    // The chips sit at the bottom of the empty state; the results start at the
    // top of the page, with the picked category lit in the row above them.
    if (typeof window !== "undefined") window.scrollTo({ top: 0 });
  };

  const cityChip = cityFilter ? { ...cityChipDef, label: cityLabel(cityFilter) } : cityChipDef;
  // MEH-1418: Phosphor leading icons on the attribute chips; the city chip has
  // no icon entry, so it passes through text-only (byte-identical).
  const activeKeys = { ...chips, city: !!cityFilter };
  // MEH-1088 Part A: hide dead-end category chips — a category with 0 approved
  // producers is not rendered (fewer chips > disabled chips at this catalog
  // size). Counted client-side from the UNFILTERED loaded catalog (each
  // ProducerListOut carries `categories`), so no new endpoint. Only hidden once
  // the whole catalog is loaded (`!hasMore`); while more pages are unfetched a
  // category whose producers sit on a later page must NOT be hidden, so nothing
  // is filtered until then. "הכל" always shows; a category active via the URL
  // stays visible even at 0 so its active-tag + clear flow keep working.
  const loadedCategoryIds = new Set();
  // MEH-2131: the order-window coverage count moved into `openNowChipVisible`,
  // which counts from the same UNFILTERED loaded catalog for the same
  // anti-circularity reason (count the FILTERED result and coverage instantly
  // reads 100%, so the gate could never close again). The local accumulator is
  // gone rather than left in place unread.
  // MEH-1483: derive from the same source as displayItems (baseItems is the SSR
  // page, or the sorted page 1 when a non-default sort is active) so the
  // MEH-1088 dead-end-category hiding stays consistent with what's rendered.
  // MEH-1934: hoisted so the diet gate below counts from the SAME unfiltered
  // source, for the same anti-circularity reason spelled out above.
  const loadedCatalog = [...baseItems, ...appendItems];
  for (const p of loadedCatalog) {
    for (const c of p?.categories ?? []) loadedCategoryIds.add(String(c.id));
  }

  // MEH-1881: below the coverage threshold the open-now chip is ABSENT, not
  // disabled — zero trace in the DOM, so nothing hints at a filter that would
  // return an empty list today.
  //
  // MEH-2131 adds the second half: even WITH coverage, the chip is hidden when
  // no loaded business is inside its window right now, so the filter can never
  // land the visitor on an empty list. Both conditions live in
  // `openNowChipVisible`; the active-filter carve-out (a deep-linked
  // ?open_for_orders_now=1 must keep its chip, or the visitor is stranded with
  // a filter she can see the effect of and cannot switch off) is inside it too.
  //
  // `openNowClock` is null until mounted — see the state declaration for why
  // reading the clock during render would be a hydration mismatch.
  //
  // MEH-2767: both gates now run through visibleAxisChips over the UNFILTERED
  // catalog snapshot — the same function and the same kind of input home and
  // /map use, so one catalog yields one chip set on all three surfaces
  // (surfaceParity.test.js). `loadedCatalog` above still drives the category
  // row; it is only the CHIP gate that moved.
  const visibleChipDefs = visibleAxisChips({
    chips: CHIPS_CONFIG,
    catalog: catalogSnapshot.catalog,
    status: catalogSnapshot.status,
    complete: catalogSnapshot.complete,
    // A failed snapshot gates on what this page loaded (the pre-MEH-2767
    // source), so the open-now guard never drops out on a network blip.
    fallbackCatalog: loadedCatalog,
    fallbackComplete: !hasMore,
    chipState: chips,
    now: openNowClock,
    pendingCounts: initialChipGate,
  });
  // MEH-1862: the row and the sheet split what used to be one array.
  //
  // The CITY chip stays INLINE and is deliberately not filed into the sheet. It
  // is not an attribute: tapping it opens the LocationModal (or applies a saved
  // city) rather than toggling a boolean, and "where do you deliver to me" is
  // the common criterion the Baymard/Airbnb pattern keeps visible while the
  // long tail moves behind a panel. Burying it would also strand the day row
  // below, which is a ghost until a city is chosen (MEH-1825).
  //
  // `visibleChipDefs` is the ALREADY-GATED attribute list, so MEH-1881's
  // open-now gate and MEH-1934's diet gates still decide what exists — this
  // ticket changes WHERE a chip renders, never WHETHER it is offered.
  const { counts: optionCounts, settled: optionCountsSettled } = useFacetCounts(sheetOpen, listParams);
  const cityRowChips = withChipIcons([cityChip]);
  const sheetChips = withChipGroups(visibleChipDefs);
  // Attribute filters only — the badge must not count the city chip, which
  // sits outside the sheet and carries its own visible active state.
  const activeAttributeCount = activeChipDefs.filter(chip => chip.key !== "has_delivery" && chip.key !== "pickup_points").length;
  const catalogFullyLoaded = !hasMore;
  const visibleCategories = categories.filter(
    (c) =>
      !catalogFullyLoaded ||
      loadedCategoryIds.has(String(c.id)) ||
      categoryFilter.includes(String(c.id)),
  );
  // MEH-1081 / MEH-1441 / MEH-2783: the category row — «כל הקטגוריות», then
  // the 6 department groups with their glyphs. MEH-3080: built by
  // lib/use-category-chips.js, which home's sticky row shares.
  const categoryRowState = useCategoryChips({ categories, visibleCategories, selected: categoryFilter });
  const { chips: categoryChips, activeKeys: activeCategoryKeys } = categoryRowState;
  const mapHref = `/map${producersToMapQuery({
    chips, categoryKeys: [...activeCategoryKeys],
    scope: { city: cityFilter || "", intent: chips.has_delivery ? "delivery" : shownIntent, days: dayFilters, orderDate, text: searchQ, categoryIds: categoryFilter },
  })}`;
  // On phones the same header as home opens this route's one existing sheet.
  // Keep the anchored trigger on larger screens and as a standalone fallback.
  useNoteChosenWay(discoveryFulfillmentMode(chips));
  const headerConnected = useMobileDiscoveryToolbar({
    route: "/producers", searchQuery: searchQ, onSearch: submitListingSearch,
    locationLabel: cityLabel(cityFilter) || null, onLocation: () => setLocationModalOpen(true),
    scopeLabel: dayFilters.length ? dayFilters.join(" · ") : undefined,
    filterLabel: t("filters.filter_label"),
    onOpen: () => setSheetOpen(true), onFilterIntent: askCatalogEarly,
    open: sheetOpen,
    count: activeAttributeCount + Number(Boolean(orderDate)),
    connectedOnServer: true,
  });
  useFiltersOnArrival("/producers", !listLoading, () => setSheetOpen(true));
  // Not before the new address is read: this page is kept hidden with its old filters, and a sort writes the address.
  useSortOnArrival("/producers", !listLoading && readQuery === queryString, handleSortChange);
  const hydrated = useHydrated();
  // Drawn with the list, never after it. Their sort stands in the one «סינון» panel (Sapir 30/12).
  const { products, sortChoice: productSortChoice } = useSearchProductsByPrice(searchQ, chips);
  const offers = useSearchOffers(searchQ);
  const rowsStay = useAnsweredSearch(searchQ, listLoading, products.pending, offers.pending);
  const showFilterEmpty =
    hasActiveChips && !listLoading && filteredItems !== null && filteredItems.length === 0;
  const showPageOverflow =
    !hasActiveChips && !listFailed && baseItems.length === 0 && liveTotal > 0;
  const showCatalogEmpty = !hasActiveChips && !listFailed && liveTotal === 0;
  const showGrid = !listLoading && !listFailed && !showFilterEmpty && !showPageOverflow && !showCatalogEmpty;

  // MEH-4821: the sort stands beside the count, only where there is an order to choose.
  const shownCount = hasActiveChips ? (filteredItems?.length ?? 0) : liveTotal;
  const sortable = hasOrder(shownCount, [!showGrid, geoSortPending]);
  const renderSort = (testId) => (
    <DiscoverySort testId={testId} value={effectiveSort} onChange={handleSortChange}
      distanceValue={SORT_DISTANCE} ratingEnabled={ratingSortEnabled} pending={geoSortPending} />
  );
  // 15/12 the phone's count line named the category («בשר ודגים · 3 בתי עסק»).
  // 26/12 (Sapir's screenshot: the name three times above one card) it no
  // longer does: the lit chip in the category row names it (and, beside other
  // filters, the removable category tag).
  const activeCategoryLabels = categoryChips.filter((c) => c.key !== "all" && activeCategoryKeys.has(c.key)).map((c) => c.label);
  const counterText = countText();
  // From md up the line is drawn only when it has something to say.
  const hasWideLine = Boolean(counterText) || hasActiveChips || sortedPage.status !== "ok";
  function countText() {
    if (!showGrid) return null;
    if (hasActiveChips) return t("discovery.result_count", { count: filteredItems?.length ?? 0 });
    // MEH-1483: baseItems (SSR page, or sorted page 1 when a non-default sort
    // is active) is the effective unfiltered base — matches displayItems. In
    // the default flow baseItems === initialItems (byte-identical).
    // MEH-4360: matched businesses not paged in yet are shown first, so count them.
    const loaded = Math.max(baseItems.length + appendItems.length, shownItems.length);
    // MEH-159: use liveTotal (refreshed on scroll + tab focus) so the counter
    // stays correct after admin deletes producers mid-session.
    return <ListCount loaded={loaded} total={liveTotal} />;
  }

  const activeRefinements = activeChipDefs.length + [categoryFilter.length, cityFilter, dayFilters.length, orderDate, searchQ].filter(Boolean).length;
  const showReset = activeRefinements > 1;
  const categoryPill = activeCategoryLabels.length > 0 && { key: "category", label: activeCategoryLabels.join(" · ") };
  // Everything that narrows the list, by name: what an empty list offers to take off.
  // The searched words join them only beside another filter; alone, the row above holds them.
  const clearSearch = () => { setSearchQ(""); syncUrl(chips, cityFilter, "", categoryFilter); fetchFiltered(chips, cityFilter, "", categoryFilter); };
  const removeFilter = (key) => ({ search: clearSearch, city: () => handleChipClick("city"), category: () => handleCategorySelect("all"),
    days: handleClearDays, date: () => handleOrderDate("") }[key] ?? (() => toggleChip(key)))();
  const whenLabel = useWhenLabel(orderDate);
  const appliedFilters = [
    searchQ && activeRefinements > 1 && { key: "search", label: searchQ },
    cityFilter && { key: "city", label: cityLabel(cityFilter) },
    categoryPill,
    dayFilters.length > 0 && { key: "days", label: dayFilters.join(" · ") },
    orderDate && { key: "date", label: whenLabel },
    ...activeChipDefs,
  ].filter(Boolean);
  // An empty list names its filters itself, so the row above it does not repeat them.
  const emptyNamesFilters = showFilterEmpty && appliedFilters.length > 0;
  // The city narrows the offers too; the other filters (kosher, category…) say
  // nothing about an event or a group, so with one of them the row is not drawn.
  const onlySearched = activeRefinements <= (cityFilter ? 2 : 1);
  const hiddenRow = rowOffWhenNothingFound(showFilterEmpty && onlySearched, searchQ, [products, offers]);
  const shownOffers = onlySearched ? offers.offers.filter((offer) => !cityFilter || cityMatchKey(offer.city) === cityMatchKey(cityFilter)) : [];
  const showFilterSummary = activeChipDefs.length > 0 || Boolean(searchQ) || showReset || Boolean(orderDate) || dayFilters.length > 0;

  return (
    <>
      <Breadcrumb
        items={[
          searchQ || activeCategoryLabels.length
            ? { href: "/producers", label: t("breadcrumb.all") }
            : { label: t("breadcrumb.all") },
          ...(searchQ ? [{ label: t("search_input.submit") }]
            : activeCategoryLabels.length ? [{ label: activeCategoryLabels.join(" · ") }] : []),
        ]}
        className="mb-4"
      />
      {/* Keep the page landmark without repeating an already visible
          category on phones. A committed text query still gets its heading. */}
      {/* Sapir 26/12 («למה צריך לכתוב בכלל תוצאות חיפוש»): on a phone the
          query is already in the header box and in its removable tag, so the
          plain heading is screen-reader only, as the category heading is.
          «לא מצאנו…» (related) stays visible: it says the list is a guess. */}
      {searchQ ? <SearchResultsTitle related={searchMeta.related} className={searchMeta.related ? "mb-4" : "max-md:sr-only md:mb-4"} /> : (
        <PageTitle kind="page" className="max-md:sr-only md:mb-6">
          {activeCategoryLabels.length ? activeCategoryLabels.join(" · ") : t("title.all")}
        </PageTitle>
      )}

      {/* MEH-820: free-text search — drives the existing ?q= filter */}
      {/* Server HTML keeps it for a visit without Javascript; CSS hides it
          for as long as the app is on its way (html[data-app-coming], globals.css).
          Text typed into it before hydration keeps it until she submits
          (fallbackHeld, MEH-4710). */}
      {(!headerConnected || !hydrated || fallbackHeld) && <form
        role="search"
        onSubmit={handleSearchSubmit}
        data-discovery-search-fallback=""
        data-testid="producers-search-form"
        className="flex items-center gap-2 mb-3"
      >
        <label htmlFor="producers-search-input" className="sr-only">
          {t("search_input.label")}
        </label>
        <div className="flex-1 min-w-0 flex items-center gap-2 border border-control rounded-full px-4 min-h-touch bg-surface focus-within:ring-2 focus-within:ring-primary">
          <MagnifyingGlass size={18} weight="regular" aria-hidden="true" className="text-fg-muted" />
          <input
            id="producers-search-input"
            // MEH-3153: name="q" is the no-JS / pre-hydration fallback. An Enter
            // before React hydrates is a native GET submit; without a name it
            // reloaded /producers and dropped the term (seen on WebKit/iPhone).
            name="q"
            ref={searchInputRef}
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t("search_input.placeholder")}
            className="flex-1 min-w-0 -my-3 py-3 md:my-0 md:py-0 bg-transparent outline-none text-text placeholder:text-muted text-sm"
          />
        </div>
        <Button
          type="submit"
          variant="primary" size="sm" className="shrink-0"
        >
          {t("search_input.submit")}
        </Button>
      </form>}
      {/* MEH-4562: a misspelt word was corrected («שמן זיית» → «שמן זית»).
          Right under the box and above the filters and the list, where Google,
          Amazon and Etsy put «Showing results for / Search instead for»: the
          first thing read after pressing Enter, before any card. */}
      {searchQ && correctedQ && (
        <SearchCorrectionNote
          corrected={correctedQ}
          original={searchQ}
          onSearchAsTyped={searchAsTyped}
          testId="producers-search-correction"
          className="mb-3 text-sm"
        />
      )}
      {/* MEH-1812 notice, moved here from /search when MEH-819 made this the
          one results page. Renders null outside /en. */}
      <EnSearchNotice className="mb-3 text-muted" />

          {showFilterSummary && (
            <AppliedFiltersRow className="mb-2" testId="producers-active-refinements" placeOnly={emptyNamesFilters} note={<AppliedFiltersNote applied={activeChipDefs} />}>
              {/* MEH-1465 / MEH-1181-A tag-strip rule: a category SELECTION is never
                  mirrored as a removable tag on /producers — its exit affordance is
                  the "הכל" chip or re-tapping the coloured category chip. Only
                  attribute/city/search chips remain removable here; "נקו הכל" still
                  clears both dimensions. */}
              <DiscoveryAppliedFilters
                data-chip-gate="none: filters the visitor already chose, each with an x to remove it"
                chips={activeChipDefs} onRemove={toggleChip}
                pillTestId={(key) => `producers-active-filter-${key}`} />
              {/* MEH-2428: no city × here. The city chip in the row above is
                  lit with the city's name and is its one control — tapping it
                  clears the city AND its delivery day (MEH-1825). The tag that
                  stood here repeated the filter and cleared only the city. */}
              {orderDate && <WhenPill date={orderDate} testId="producers-active-when"
                onRemove={() => { bumpOrderDate((n) => n + 1); handleOrderDate(""); }} />}
              {/* An old link's weekdays: nothing picks them any more, so the tag is their way out. */}
              {dayFilters.length > 0 && <AppliedFilterPill label={dayFilters.join(" · ")} onRemove={handleClearDays} testId="producers-active-days" />}
              {searchQ && (
                <AppliedFilterPill
                  testId="active-search-chip"
                  label={searchQ}
                  leading={<MagnifyingGlass size={14} weight="bold" aria-hidden="true" className="shrink-0" />}
                  // MEH-1470: categoryFilter is threaded through, so the category stays
                  onRemove={clearSearch}
                />
              )}
              {/* Never «clear all» with nothing named beside it (Sapir 22/12): the
                  chosen category may be scrolled out of its row on a phone. */}
              {showReset && categoryPill && <AppliedFilterPill testId="producers-active-category" label={categoryPill.label} onRemove={() => removeFilter("category")} />}
              {showReset && (
                <Pressable
                  type="button"
                  onClick={clearAll}
                  data-testid="producers-clear-all"
                  className="min-h-11 text-xs text-primary underline whitespace-nowrap shrink-0 ms-1"
                >
                  {t("filters.clear_all")}
                </Pressable>
              )}
            </AppliedFiltersRow>
          )}

      {/* MEH-1081: category radio row — the canonical ?category=<id> axis.
          Self-hides while /categories hasn't resolved (or failed).
          MEH-1186: micro-label above the row names the behavior (category
          selection) vs the toggle row below (attribute filtering). */}
      {/* MEH-3075: the category block now renders INSIDE the filter row below
          (categoryBlock), so the phone gets one row. */}

      {/* MEH-1862: the attribute chips moved into the FilterSheet behind a
          "סינון" button — the IA /map has run since MEH-1368
          (FilterChipsBar.jsx:60-100), now shared rather than diverging. What
          stays on the surface is the city chip plus one button with a live
          count; the ~8-chip attribute row is gone.

          NO inventory threshold. The card specced hiding the row below 15
          approved businesses, which would have deleted seven working filters at
          today's catalog size and contradicted the decision recorded at
          producer-filters.js:70-72 ("existing ones are never retro-gated").
          Relocating achieves the card's §1 goal — fewer chips on the surface —
          without removing a single capability. Full rationale on MEH-1862.

 */}
      {/* MEH-2569: ONE row, home's (HomeProducersGrid.jsx, MEH-2537) — «סינון»
          leads (inline-start, pinned at every width), then the city chip, then the
          day chip that used to sit alone on the row below (MEH-1825/MEH-2186:
          with no city a tap opens the LocationModal, with a city it opens the
          day panel, portalled into the host under the row; `onClearDays` is
          its ✕ and leaves the city standing). Same rail geometry as home: a
          sideways scroller bled to the glass below lg (-mx-4/px-4 against the
          page's px-4), py-1/-mt-1 keep focus rings inside the scrollport,
          overscroll-x-none so iOS does not rubber-band the rail (MEH-2574),
          visible overflow at lg+ so the sheet's anchored panel is not clipped;
          lg:flex-wrap so the MEH-2598 service chips wrap instead of pushing
          the row past the viewport at 200% text (WCAG 1.4.4, 44-text-scale;
          same as /map ServiceChipRow). */}
      {/* On phones the search and category rows pin directly below Header;
          the count line and the cards scroll under them. Pinned at every width
          and in both directions, as on home (Sapir 26/12 and 31/12). */}
      <div data-top-bar="always" className={DISCOVERY_PINNED} data-testid="producers-sticky-controls">
      <div
        className={`-mx-4 px-4 max-md:pb-3 md:mb-3 md:bg-background pt-1 lg:mx-0 lg:px-0 ${hiddenRow}`}
        data-testid="producers-filter-bar"
      >
      <div
        className="relative -mx-4 -mt-1 flex items-center gap-2 min-w-0 overflow-x-auto overscroll-x-none px-4 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:-mx-1 lg:px-1 lg:overflow-visible lg:flex-wrap"
        data-testid="producers-filter-row"
        // MEH-3080: read as a discovery bar by e2e spec 76 (same slots as
        // components/DiscoveryBar.jsx), so it is held to
        // the same look and one-row rules as every other bar.
        data-discovery-bar=""
        onFocus={keepFocusedChipClear}
      >
        {/* MEH-4360 (Sapir 6/12, placement A): the quiz chip leads the row, outside
            the sticky «סינון» block (at 200% text the two together outgrew the
            phone, 44-text-scale). A plain button with «סינון»'s own chip classes:
            one control, nothing to scroll. me-2 clears the block's -ms-4. */}
        {matchOn && match.profile && (
        <Pressable
          type="button"
          onClick={() => match.setOpen(true)}
          aria-haspopup="dialog"
          data-testid="personal-match-chip"
          className={`shrink-0 me-2 lg:me-0 ${DISCOVERY_CHIP} ${DISCOVERY_CHIP_SELECTED}`}
        >
          {t("personal_match.edit")}
        </Pressable>
        )}
        {matchOn && match.open && <PersonalMatchSheet open profile={match.profile} onApply={match.apply} onClear={match.clear} onClose={() => match.setOpen(false)} />}
        {/* City and «סינון» are in the header's bar at every width (Sapir 26/12);
            the panel mounts there from lg up and on <body> below it. */}
          {sheetOpen && <FilterSheet
            open
            onClose={closeSheet}
            data-chip-gate="visibleAxisChips"
            chips={sheetChips}
            chipState={chips}
            onToggleChip={toggleChip}
            resultCount={listFailed ? null : shownCount}
            optionCounts={optionCounts}
            optionCountsSettled={optionCountsSettled}
            leading={headerConnected && productSortChoice}
            onClearAll={() => clearAttributeChips()}
            onClearAllPhone={() => clearAttributeChips(true)}
            separatePhoneFulfillment={headerConnected}
            railKeys={SERVICE_CHIP_KEYS}
            areaPickerOutside={headerConnected}
            whenExtra={<OrderDateRow key={orderDateEpoch} value={orderDate} onChange={handleOrderDate} showTitle={false} />}
            beforeGroups={headerConnected ? null : <DiscoveryLocationFilters showHeading city={cityFilter} savedCity={savedUserCity}
                cityInputId="producers-filter-city" fieldTestId="producers-location-filters"
                onSelectCity={handleCitySelected}
                onClearCity={cityFilter ? () => handleChipClick("city") : undefined}
              />}
            align="start"
          />}
        {/* MEH-3075 (Sapir 13/11): the categories ride the SAME rail as «סינון»
            and the service chips — «סינון», categories, a hairline, then
            משלוח/איסוף/city/day: /map's phone order (MEH-3062). This is the DOM
            order at every width, because a CSS reorder is banned
            (VisualOrderGuard, MEH-2747): below lg the rail scrolls (shrink-0),
            at lg+ the block takes the rest of the first line and scrolls inside
            itself if it ever overflows, and a line break sends the service chips
            to a second line. The micro-label is for screen readers only. */}
        {categories.length > 0 && (
          <div className="relative shrink-0 lg:shrink lg:flex-1 lg:min-w-0" data-testid="producers-category-row" data-discovery-slot="chipRow">
            {/* relative: the sr-only label is absolute; with no positioned ancestor
                inside the rail it escaped the rail's clipping, and its static
                position widened the page at 200% text (44-text-scale, MEH-4360). */}
            <p className="sr-only" data-testid="producers-category-label">{t("filters.category_label")}</p>
            <ChipScrollRow
              variant="category"
              data-chip-gate="visibleCategories"
              chips={categoryChips}
              activeKeys={activeCategoryKeys}
              onChipClick={handleCategorySelect}
            />
          </div>
        )}
        <ProducersServiceRail desktopInSheet={headerConnected} hasCategories={categories.length > 0}
          visibleChipDefs={visibleChipDefs} data-chip-gate="none: chip selection state, not a list of options" chips={chips} toggleChip={toggleChip} cityRowChips={cityRowChips}
          activeKeys={activeKeys} onChipClick={handleChipClick} />
      </div>

      </div>
      {/* Sapir 22/12: the count line is the list's title, so it scrolls with
          the cards (Etsy, Wolt); only search and categories stay pinned. */}
      </div>

      {/* Matching products, above the businesses. Both rows are settled by the tap, never by
          the list's answer: one that left while it loaded moved «מפה» (issue 8593). */}
      {rowsStay && onlySearched && <SearchProductRow found={products} />}
      {/* Sapir 22/12: also when no business matches, a workshop may be all there is. */}
      {rowsStay && <SearchOfferRow offers={shownOffers} />}

      {/* One mount of each action, below the pinned rows and, on a search, below
          the product and offer rows, so the count sits on the businesses it counts. MEH-3080
          (Sapir 15/12, «להסיר את השורה»): with the header connected the phone's
          sort had moved into the sheet; since 31/12 it stands here again, beside the
          view switch, because it orders and doesn't narrow. Beside the count the phone has the view
          switch and the map (BusinessListBar.jsx, Sapir 28/12); from md up the
          map floats at the bottom centre. */}
        <div className={`mb-3 text-sm ${hasWideLine ? "" : "md:mb-0 "}${searchQ && (products.pending || offers.pending) ? "invisible " : ""}${hiddenRow} ${headerConnected ? "max-md:mb-2" : "max-md:bg-background max-md:-mx-4 max-md:px-4 max-md:py-1"}`} data-testid="producers-control-line">
          <BusinessListBar mapHref={mapHref} mapLabel={t("title.map_link")} mapTestId="producers-map-link" sort={!showFilterEmpty && sortable && renderSort("producers-sort")}>
          <div className={`flex flex-wrap items-center gap-x-2 ${hasWideLine ? "" : "md:hidden"}`} data-testid="producers-results-toolbar">
            {/* MEH-4709: holds the count's place while a filtered list loads. */}
            <span className={`min-w-0 flex-1 line-clamp-1 font-medium tabular-nums text-fg-muted ${headerConnected ? "max-md:text-base max-md:font-semibold max-md:text-text" : ""}`} aria-live="polite"
              {...countHeadingProps(counterText)}>
              <ProducersResultsCount text={counterText} loading={hasActiveChips && listLoading} withDot={false} />
            </span>
          </div>
          </BusinessListBar>
        </div>

      {/* Content area */}
      {listLoading || products.pending || offers.pending ? (
        // data-route-loader: the footer waits while this shows (MEH-3878), as in page.jsx.
        // key: without it React turns this very box into the list below, and the rows that
        // come in above it count as the list jumping (CLS 0.25 on a search with offers).
        <div key="loading" data-route-loader=""><SkeletonProducerGrid followsView count={8} /></div>
      ) : listFailed ? (
        <ListLoadError message={tLoad("load_failed")} onRetry={retryList} testId="producers-load-error" />
      ) : showFilterEmpty ? (
        <FilterEmptyState
          onClear={clearAll}
          onPickCategory={pickEscapeCategory}
          searchQ={searchQ}
          categories={categories}
          orderDate={orderDate}
          filters={appliedFilters}
          onRemoveFilter={removeFilter}
        />
      ) : showPageOverflow ? (
        <PageOverflowState />
      ) : showCatalogEmpty ? (
        <CatalogEmptyState />
      ) : (
        // MEH-3874: while more pages are coming, a screen of room under the list
        // keeps the site footer off screen until the last page has arrived.
        // Without it the footer was in view when the next page landed above it
        // and jumped down (CLS 0.15, slow phone). Padding, not a spacer block:
        // this box's top never moves, while a spacer would itself be pushed
        // down by every page, and an empty block that moves counts as a shift.
        // A failed page drops the room, or a fast scroll ends on a blank screen below the retry.
        <div className={!hasActiveChips && hasMore && !moreFailed ? "pb-[100svh]" : undefined} data-testid="producers-list" data-footer-anchor={!hasActiveChips || undefined}>
          <BusinessListHeading />
          <BusinessCardGrid data-testid="producers-grid">
            {shownItems.map((p, i) => (
              <Fragment key={p.id}>
              {startsArrangement(shownItems, i) && <ArrangementHeading className="col-span-full mt-2" />}
              <div className="relative">
                <ProducerCard
                  producer={p} referrer="producers-index" highlightQuery={searchQ || undefined} searchTerm={searchQ || undefined}
                  statedCategory={!searchQ && categoryFilter.length === 1 ? categoryFilter[0] : undefined}
                  imagePriority={cardImagePriority(i) /* MEH-2233: the LCP is a first-row photo */}
                />
                {/* MEH-4360: after the card in the DOM, so it paints above it with no z-index. */}
                {match.matchIds.has(p.id) && (
                  <span className="absolute -top-2 start-2 rounded-full bg-primary px-2 py-0.5 text-compact font-medium text-background" data-testid="personal-match-label">
                    {t("personal_match.label")}
                  </span>
                )}
              </div>
              {/* Sapir 31/12: the quiz is a tool, not a category, so it left the chip row for a
                  place of its own after the first whole rows of cards: four cards, or six where a row holds three. */}
              {matchOn && !match.profile && (i === 3 || i === 5) && (
                <Card className={`${i === 3 ? "flex lg:max-xl:hidden" : "hidden lg:max-xl:flex"} col-span-full my-1 flex-wrap items-center gap-3`} data-testid="personal-match-offer">
                  <div className="min-w-32 flex-1">
                    <p className="font-semibold text-text">{t("personal_match.title")}</p>
                    <p className="mt-0.5 text-sm text-fg-muted">{t("personal_match.offer")}</p>
                  </div>
                  <Button variant="outlined" size="sm" onClick={() => match.setOpen(true)} aria-haspopup="dialog">{t("personal_match.entry")}</Button>
                </Card>
              )}
              </Fragment>
            ))}
          </BusinessCardGrid>

          {/* Sapir 15/12: a filter that leaves 1–3 businesses offers the way
              out under them, as Etsy and Airbnb do, instead of half a screen. */}
          {hasActiveChips && shownItems.length > 0 && shownItems.length <= 3 && (
            <div className="mt-6 flex flex-col items-center gap-2 text-center" data-testid="producers-few-results">
              <p className="text-sm text-fg-muted">{t("few_results.hint")}</p>
              <Button variant="outlined" size="sm" onClick={clearAll} data-testid="producers-few-results-all">{t("title.all")}</Button>
            </div>
          )}
          {/* Infinite scroll — unfiltered mode only */}
          {!hasActiveChips && (
            <>
              {/* Sentinel: observer triggers loadNextPage when this enters viewport */}
              {/* MEH-4547: data-has-more tells 69-viewport-parity.spec.ts the list is not done loading. */}
              <div ref={sentinelRef} className="h-px" aria-hidden="true" data-has-more={hasMore || undefined} />
              {loadingMore && (
                <div className="flex justify-center py-8">
                  <span role="status" aria-label={t("discovery.loading_more_aria")} className="text-primary">
                    <ButtonSpinner size={32} />
                    <SlowLoadingWatch />
                  </span>
                </div>
              )}
              {moreFailed && (
                <ListLoadError message={tLoad("load_failed")} onRetry={loadNextPage} testId="producers-more-error" className="py-8" />
              )}
              {!hasMore && appendItems.length > 0 && (
                <p className="text-center text-fg-muted text-sm py-8">
                  {t("discovery.all_shown", { count: liveTotal })}
                </p>
              )}
              {/* SEO fallback — shown when JS pagination is still the only option
                  (e.g. user landed directly on page N via URL) */}
              {!hasMore && appendItems.length === 0 && totalPages > 1 && (
                <ServerPageLinks page={initialPage} totalPages={totalPages} />
              )}
            </>
          )}
        </div>
      )}

      <LocationModal
        open={locationModalOpen}
        onClose={() => setLocationModalOpen(false)}
        onSelectCity={city => handleCitySelected(city, { fromAreaPicker: true })}
        savedCity={savedUserCity}
        currentCity={cityFilter || ""}
        onClearLocation={cityFilter ? () => handleChipClick("city") : undefined}
        fulfillmentControl={<HomeFulfillmentChoice value={discoveryFulfillmentMode(chips)} onChange={handleFulfillmentChange} />}
        fulfillmentFrom={768}
      />

      {/* MEH-1309: floating back-to-top for the paginated catalog scroll. */}
      <BackToTop />
    </>
  );
}
