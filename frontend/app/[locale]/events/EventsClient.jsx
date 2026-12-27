// @ts-check
"use client";

import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { optionalChunk } from "@/lib/optional-chunk";
// MEH-2245: the tab is the ROUTE (/events vs /experiences). MEH-3463: the URL
// is the ONLY source of the tab — read through usePathname; a switch is a real
// router.push, and the shared (whats-on)/layout.js keeps this screen mounted.
import { usePathname, useRouter } from "@/i18n/navigation";
import {
  ArrowCounterClockwise,
  ArrowRight,
  CalendarBlank,
  Faders,
  Plus,
  Rows,
} from "@phosphor-icons/react";
import { useTranslations, useLocale } from "next-intl";
import DiscoveryEntryRow from "@/components/DiscoveryEntryRow";
import DiscoveryBar from "@/components/DiscoveryBar";
import LocationModal from "@/components/LocationModal";
import { useSavedCityOffer } from "@/components/SavedCityOffer";
import { unstable_serialize, useSWRConfig } from "swr";
import { apiKey, useApi } from "@/lib/use-api";
import { formatEventDate } from "@/lib/format-date";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import OfferSearchNoMatch from "@/components/OfferSearchNoMatch";
import { useScopedSearch } from "@/lib/use-scoped-search";
import FilterSheetSection from "@/components/FilterSheetSection";
// eslint-disable-next-line structural/saved-city-render -- the city dialog is closed until she taps, and the city button offers it from the first frame (spec 49)
import { useUserCityInRender } from "@/lib/use-user-city";
import { useMobileDiscoveryPanel } from "@/lib/mobile-discovery-toolbar";
import { WHEN_CHIP_PREFIX, WHEN_KEYS, matchesWhen } from "@/lib/event-date-filter";
import { dropZeroChips } from "@/lib/chip-gate"; // MEH-3128
import useIsraelToday from "@/lib/use-israel-today";
import ChipScrollRow from "@/components/ChipScrollRow";
import CalendarView from "@/components/CalendarView";
// MEH-2497: the date-rail row (and its row normalizer) now lives in one shared
// component, so the home «אירועים קרובים» preview renders the same row.
import EventEntryRow, { toEventEntry } from "@/components/EventEntryRow";
import { EVENT_CATEGORIES, EXPERIENCE_CATEGORIES, withAll } from "@/lib/event-categories";
// MEH-3124: a category chip shows only when it has results in this city.
import { presentCategories, visibleCategoryChips } from "@/lib/event-category-gate";
// MEH-2199 chunk 3: this page shipped the tablist keyboard layer inline in
// chunk 2; /settings then needed the identical behaviour, so it was lifted to
// a shared hook and this file retrofitted onto it. Two copies of the RTL arrow
// mapping would drift, and a drifted arrow direction is invisible in review —
// it reads as a plausible line either way.
import useTabsKeyboard from "@/hooks/useTabsKeyboard";
import HubShell from "@/components/HubShell";
import EmptyPageBusinesses from "@/components/EmptyPageBusinesses";
import { FEW_ROWS } from "@/lib/empty-page-businesses";
import HostAddCta from "@/components/HostAddCta";
import Button from "@/components/ui/Button";
import SectionHeading from "@/components/ui/SectionHeading";
import { SkeletonBlock } from "@/components/Skeleton";
import Pressable from "@/components/ui/Pressable";
import { FILTER_TRIGGER_CLASS, DISCOVERY_SWITCH, DISCOVERY_SWITCH_TAB } from "@/components/ui/discovery-chip";
import { useCityLabel } from "@/lib/place-names-context";
import { cityMatchKey } from "@/lib/order-delivery-days";
import { releaseOfferCityGate } from "@/lib/offer-city-gate-inline";

// MEH-134: S10 "The Almanac" visual port. Events API + filter logic +
// date formatting (lib/format-date.js) untouched — layout layer only.
// EventCard rewritten as the date-rail EventEntryRow (components/) (the page's signature
// gesture); experiences render through the SAME EventEntryRow (gold accent),
// so the old experience card is no longer imported here (the route-as-tab
// merge deleted its last route consumer, the old /experiences client, and
// MEH-2248 deleted the component itself). MEH-2771: the calendar view
// lists its month through the same EventEntryRow (renderItem).

// MEH-869: category sets moved to the shared lib/event-categories.js
// (were duplicated across 5 call-sites). withAll() prepends the "all" chip.
const FilterSheet = dynamic(optionalChunk(() => import("@/components/FilterSheet"), "FilterSheet"));

const CATEGORY_KEYS = withAll(EVENT_CATEGORIES);

const EXPERIENCE_CATEGORY_KEYS = withAll(EXPERIENCE_CATEGORIES);

// MEH-2847: clearing an already-empty selection keeps the SAME array, so it
// is not a state change and does not refetch — as setCategory("") on "" was.
const clearCategories = (prev) => (prev.length ? [] : prev);
const ELSEWHERE_ROWS = 3;

// MEH-2980: which hub tab a pathname names — null for anything else (tests
// render on "/"). Works with or without the /en prefix.
const tabFromPath = (path) =>
  /\/experiences\/?$/.test(path || "") ? "experiences" : /\/events\/?$/.test(path || "") ? "events" : null;

// MEH-2847 / MEH-2980: the URL's ?category= values that belong to `tab`'s
// vocabulary (one bad value is dropped without dropping the good ones).
const categoriesFor = (tab, values) => {
  const vocab = tab === "experiences" ? EXPERIENCE_CATEGORIES : EVENT_CATEGORIES;
  const known = new Set(vocab.map((c) => c.key));
  return [...new Set(values)].filter((k) => known.has(k));
};

// MEH-2245: one hub behind two routes. MEH-3463: rendered once by
// app/[locale]/(whats-on)/layout.js; the tab comes from the URL. `initialTab`
// is only the fallback for a path that names no tab (unit tests render on "/").
// MEH-3626: useLayoutEffect in the browser, useEffect on the server (no warning).
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** @param {{ initialTab?: string, initialRows?: { events?: any[] | null, experiences?: any[] | null }, initialBusinesses?: import("@/lib/empty-page-businesses").StripBusiness[] | null }} props */
export default function EventsPage({ initialTab = "events", initialRows = undefined, initialBusinesses = null }) {
  const t = useTranslations("events.list");
  const cityLabel = useCityLabel();
  const tWhen = useTranslations("experiences.new"); // MEH-4020
  const tErr = useTranslations("error");
  const tFilters = useTranslations("filters");
  const tSearch = useTranslations("search.offer_scope");
  const [locationOpen, setLocationOpen] = useState(false);
  const tCat = useTranslations("events.categories");
  const tExpCat = useTranslations("events.experience_categories");
  const locale = useLocale();
  const router = useRouter();
  // MEH-3463: the URL decides the tab. Before, the tab was component state
  // kept in step with the URL by an in-place history.pushState plus two sync
  // paths (usePathname and popstate, MEH-2980 / MEH-3090), and Next could show
  // one URL with the other page's tree — on a phone the screen came out half
  // events, half experiences (20/11). One source cannot disagree with itself.
  const pathname = usePathname();
  const pathTab = tabFromPath(pathname);
  // The tab tapped while the router is still on its way there — so the row,
  // the hero and the list answer on the tap's own tick (MEH-2245). It is
  // dropped as soon as the URL moves, whichever way it moved.
  const [pending, setPending] = useState(/** @type {null | {tab: string, from: string | null}} */ (null));
  // Dropped once the URL has arrived (or moved anywhere else), so it can never
  // outlive the navigation it stands in for (reviewer, MEH-3463: A→B→A).
  if (pending && (pending.from !== pathTab || pending.tab === pathTab)) setPending(null);
  const tab = (pending && pending.tab) || pathTab || initialTab;
  // View mode — list (default) vs calendar. Independent of tab; applies
  // to whichever data set (events / experiences) is loaded.
  const [view, setView] = useState("list");
  const [deskFiltersOpen, setDeskFiltersOpen] = useState(false);

  // MEH-1085 (DISC-08): city + category are deep-linkable. MEH-2847: categories
  // are MULTI-select (ProducersClient.jsx:227), carried as repeated
  // ?category=A&category=B; each value is checked against the tab's vocabulary
  // on its own, so a cross-tab link can't silently filter to zero rows.
  // MEH-2984: read from window.location in an effect, NOT useSearchParams —
  // that would force a <Suspense> and drop the H1 from the static HTML.
  const [city, setCity] = useState("");
  const savedCity = useUserCityInRender();
  const [categories, setCategories] = useState([]);
  // MEH-3118: date shortcut — null | "today" | "tomorrow" | "weekend". One at
  // a time; filters the rows already loaded (no refetch).
  const [when, setWhen] = useState(null);
  // MEH-3861: the Israel day these rows are filtered and counted on. The
  // server's day while hydrating (the cached HTML was drawn with it), the
  // visitor's right after.
  const today = useIsraelToday();
  // Sapir 22/12: the header's search looks in this tab's list, not in businesses.
  const { query: searchQuery, setQuery: setSearchQuery, filter: searchRows, panelFor: searchPanelFor } = useScopedSearch(`/${tab}`, { ownsUrl: false });
  // MEH-3463: the tab whose filters have been read from its URL. Until it
  // equals `tab`, nothing is fetched or written, so every arrival (first
  // load, Back, Forward) costs exactly one request, with the URL's filters.
  const [readTab, setReadTab] = useState(/** @type {string | null} */ (null));
  const urlReady = readTab === tab;
  // MEH-3626: a layout effect in the browser, so a Back to the other tab puts
  // its known list up before the first paint — not one frame of skeleton.
  useIsomorphicLayoutEffect(() => {
    if (readTab === tab) return;
    const p = new URLSearchParams(window.location.search);
    const urlCity = p.get("city") || "";
    const urlCategories = categoriesFor(tab, p.getAll("category"));
    setCity(urlCity);
    setCategories(urlCategories);
    setSearchQuery(p.get("q")?.trim().slice(0, 120) ?? "");
    setWhen(null);
    // A tab change starts on the list. MEH-3626: a Back/Forward to the other
    // tab with no filter shows its known list (the read below has it cached).
    if (readTab !== null) setView("list");
    setReadTab(tab);
    releaseOfferCityGate(); // the row itself is drawn before the next paint
  }, [tab, readTab, setSearchQuery]);

  // A tab tap: the filters belong to the old tab's vocabulary, so they reset
  // here (and the URL writer below mirrors that), then the router moves the
  // URL. scroll:false — the reader stays where the tab row is.
  // DO NOT write the URL by hand (history.pushState) — that is the MEH-3463 bug.
  const switchTab = (next) => {
    if (next === tab) return;
    // Back to the tab the URL already names (a quick A→B→A): nothing is
    // pending — the URL is right — only the B push has to be overridden.
    setPending(next === pathTab ? null : { tab: next, from: pathTab });
    setCategories(clearCategories);
    setWhen(null);
    setSearchQuery("");
    setCity("");
    setView("list");
    setReadTab(next);
    router.push(`/${next}`, { scroll: false });
  };

  // MEH-1085 (DISC-08): single URL writer — the query string mirrors
  // {city, category}, so filters survive refresh/share. Shallow
  // history.replaceState of the CURRENT entry's query only; the path is the
  // router's. Not while a tab switch is on its way (the entry is still the old
  // tab's) and not before the URL's own filters have been read.
  useEffect(() => {
    if (!urlReady || pending) return;
    if (pathTab && pathTab !== tab) return;
    const p = new URLSearchParams();
    if (city) p.set("city", city);
    // MEH-2847: one ?category= per selected key — the /producers format.
    for (const c of categories) p.append("category", c);
    if (searchQuery) p.set("q", searchQuery);
    const qs = p.toString();
    const current = window.location.search.replace(/^\?/, "");
    if (qs === current) return;
    const path = window.location.pathname;
    // Keep Next's own history state on the entry (it restores the tree on Back).
    window.history.replaceState(window.history.state, "", qs ? `${path}?${qs}` : path);
  }, [urlReady, pending, pathTab, tab, city, categories, searchQuery]);

  // MEH-4467: the list is a keyed read (useApi, SWR), not a load() that an
  // effect calls. Each {tab, city, categories} is its own key, so an older
  // answer never lands under newer filters (MEH-2396 kept a ticket for that).
  // MEH-2984 / MEH-3463: nothing is fetched until this tab's URL filters are
  // read, so an arrival costs exactly one request, with the URL's filters.
  // MEH-2233 / MEH-3626: the layout's server rows are each tab's unfiltered
  // list until the first answer (then the cache is): drawn in the server HTML
  // and on a tab switch with no skeleton, refreshed quietly, and kept on
  // screen if that refresh fails. A filtered list it has not read yet shows
  // the skeleton, as before.
  const endpoint = tab === "experiences" ? "/experiences" : "/events";
  const unfiltered = !city && !categories.length;
  const serverRows = Array.isArray(initialRows?.[tab]) ? initialRows[tab] : undefined;
  /** @type {Record<string, unknown>} */
  const listParams = {};
  if (city) listParams.city = city;
  // MEH-2847: the whole array — lib/api.js serializes it as repeated
  // ?category= (paramsSerializer { indexes: null }); the server ORs it.
  if (categories.length) listParams.category = categories;
  const list = useApi(endpoint, {
    params: listParams,
    enabled: urlReady,
    fallbackData: unfiltered ? serverRows : undefined,
    // MEH-3463: every arrival (a tab tap, Back, Forward) reads the list once,
    // even when the last read of the same key is under 2 s old: a quick
    // A→B→A must still refresh A (e2e 46-hub-tab-switch). Only one hook reads
    // this key, so there is nothing for the 2 s dedupe to share.
    dedupingInterval: 0,
  });
  /** @type {any[]} */
  const rows = useMemo(() => (Array.isArray(list.data) ? list.data : []), [list.data]);
  // MEH-2396: a failed load is its own state, not the editorial empty state —
  // unless rows are on screen (the server's, MEH-2233).
  const loadError = Boolean(list.error) && list.data === undefined && !list.isValidating;
  // MEH-3463: no rows of THIS query yet (another tab's never show), or a retry.
  const busy = list.data === undefined && (!list.error || list.isValidating);
  const load = () => list.mutate();
  // MEH-4239 (26/12): while a town's own list loads, the server's whole list
  // already says which of its rows are in that town, so the chips and the
  // «סינון» sheet are right from their first frame instead of losing choices
  // when the answer lands. No row found (or a server list that never came) =
  // unknown, and the sheet waits for the answer.
  const serverTownRows = useMemo(() => {
    const inTown = (serverRows ?? []).filter((row) => !city || cityMatchKey(row.city) === cityMatchKey(city));
    return inTown.length > 0 ? inTown : null;
  }, [serverRows, city]);
  const townRows = busy ? serverTownRows : null;
  // MEH-3124: the categories with at least one result for {tab, city}, read
  // from the category-less list of {tab, city} when it is cached — never a
  // second request for it (MEH-2984). Unknown → every chip shows.
  const { cache } = useSWRConfig();
  const categorylessRows = categories.length
    ? (cache.get(unstable_serialize(apiKey(endpoint, { params: city ? { city } : {} })))?.data ??
      // Also once the answer is in: it holds the picked categories only, and
      // «unknown» would put every category back into the open panel.
      (!city ? serverRows : undefined) ?? serverTownRows)
    : undefined;
  const presentRows = categories.length ? categorylessRows : (list.data ?? townRows);
  const present = {
    tab,
    city,
    cats: loadError || !Array.isArray(presentRows) ? null : presentCategories(presentRows),
  };

  const isExp = tab === "experiences";
  // Backward-compatibility alias so the render code keeps using `events`
  // even when the tab is experiences.
  // The search first: the date shortcuts below count what it leaves.
  const found = useMemo(() => searchRows(rows), [rows, searchRows]);
  // MEH-3118: the date shortcut narrows the loaded rows on the Israel calendar.
  const events = useMemo(
    () => {
      if (!when) return found;
      // MEH-4020: a by-arrangement workshop has no date to match.
      return found.filter((row) => !row.by_arrangement && matchesWhen(row.event_date, when, today));
    },
    [found, when, today],
  );
  const activeCategories = isExp ? EXPERIENCE_CATEGORY_KEYS : CATEGORY_KEYS;
  const categoryLabel = (entry) =>
    isExp ? tExpCat(entry.labelKey) : tCat(entry.labelKey);

  // Chips → shared ChipScrollRow. The wire value for "all" is "" but
  // ChipScrollRow's reset sentinel is "all" — bridge the two so its
  // scroll-pinning behaves like /producers + /map.
  // MEH-3118: «הכל» stays first (it clears everything), then the three date
  // shortcuts, then the categories — one row, no second strip (Eventbrite and
  // Meetup lead with the date pills).
  const categoryChips = activeCategories.map((c) => ({
    key: c.key || "all",
    label: categoryLabel(c),
  }));
  const whenChips = WHEN_KEYS.map((k) => ({ key: `${WHEN_CHIP_PREFIX}${k}`, label: t(`when_${k}`) }));
  const chips = [
    ...categoryChips.filter((c) => c.key === "all"),
    ...whenChips,
    ...categoryChips.filter((c) => c.key !== "all"),
  ];
  // MEH-2847: multi-select, as on /producers (ProducersClient.jsx:498-509).
  // «הכל» clears the set (and is the active chip while it is empty); tapping
  // a selected chip removes it; any other chip is added.
  const activeChipKeys = useMemo(
    () => new Set(when ? [...categories, `${WHEN_CHIP_PREFIX}${when}`] : categories),
    [categories, when],
  );
  const onChipClick = (k) => {
    if (k.startsWith(WHEN_CHIP_PREFIX)) {
      const next = k.slice(WHEN_CHIP_PREFIX.length);
      setWhen((prev) => (prev === next ? null : next)); // tap again = off
      // The calendar opens on the current month; a weekend that crosses into
      // next month would show an empty grid. A shortcut reads as a list.
      setView("list");
      return;
    }
    if (k === "all") setWhen(null);
    setCategories((prev) => {
      if (k === "all") return clearCategories(prev);
      return prev.includes(k) ? prev.filter((c) => c !== k) : [...prev, k];
    });
  };

  // MEH-2199: one handler per tablist. The hook reads each row's own tabs out
  // of the DOM, so the two rows on this page cannot interfere with each other.
  // MEH-2859: the main tablist's handler moved into ListingHubTabs with the
  // row itself; only the list/calendar view toggle is still this page's own.
  const onViewTabsKeyDown = useTabsKeyboard(setView);

  // Group rows into consecutive month buckets (same logic as before —
  // restyled into the month-divider). Stores month + year labels split so
  // the year renders as an upright Frank Ruhl numeral (MEH-4487).
  const groupedByMonth = useMemo(() => {
    const groups = [];
    const index = {};
    for (const row of events) {
      // MEH-4020: by-arrangement workshops get one group of their own, last
      // (the API sorts them after the dated ones).
      const arranged = Boolean(row.by_arrangement);
      const monthLabel = arranged ? tWhen("when_by_arrangement") : formatEventDate(row.event_date, locale, { month: "long" });
      const yearLabel = arranged ? "" : formatEventDate(row.event_date, locale, { year: "numeric" });
      const key = `${yearLabel}-${monthLabel}`;
      if (index[key] == null) {
        index[key] = groups.length;
        groups.push({ key, monthLabel, yearLabel, items: [] });
      }
      groups[index[key]].items.push(row);
    }
    return groups;
  }, [events, locale, tWhen]);

  const resetFilters = () => {
    setCity("");
    setCategories(clearCategories);
    setWhen(null);
    setSearchQuery("");
  };

  // MEH-1865: a zero row count means two different things, and the page used
  // to render one surface for both. No new data signal is needed to tell them
  // apart: load() only ever sends city + category, so with NEITHER applied the
  // response IS the dataset for this tab. `filtersActive` therefore decides,
  // and it can only err in the safe direction — a genuinely empty dataset
  // reached WITH a filter on renders the filtered-to-zero surface, whose
  // "clear filters" action then reveals the true empty state one click later.
  // The reverse mistake (hiding the filters on a filtered-to-zero) is the one
  // that traps the reader with no way back but editing the URL, and it cannot
  // happen here.
  const filtersActive = Boolean(city || categories.length || when || searchQuery);
  // MEH-2396: an error is not a zero. Neither zero surface may render on a
  // failed load, or the page claims a dataset it never received.
  const isZero = !busy && !loadError && events.length === 0;
  const datasetEmpty = isZero && !filtersActive;
  const filteredToZero = isZero && filtersActive;
  // Only a town is picked: the empty line can name it.
  const onlyCityFilters = Boolean(city) && !categories.length && !when && !searchQuery;
  // MEH-3080 (Sapir 23/12): on a phone the chat launcher lay over a row's save
  // heart and its link, so it steps aside while rows (or their skeletons) are
  // on screen. A screen with nothing in it keeps the chat: help is useful there.
  const elsewhereShown = filteredToZero && !searchQuery && Boolean(serverRows?.length);
  const feedHasRows = busy || !(loadError || isZero) || elsewhereShown;
  // Sapir 23/12/2026: one or two rows leave most of the page blank, so places
  // to visit follow them. The whole tab only: a filter is a narrower question.
  const fewRows = !busy && !loadError && !filtersActive && view === "list" && rows.length > 0 && rows.length <= FEW_ROWS;

  // MEH-3124: hide a category chip with no results here (a picked one stays).
  // With nothing picked, the last set for this tab stands in while a new city
  // loads (no flicker); with a category picked, only this city's set counts.
  const presentKnown =
    present.tab === tab && (!categories.length || present.city === city); // guard-ok: is the answer on screen the one for the town now picked
  const shownChips = /** @type {typeof chips} */ (visibleCategoryChips({
    chips,
    vocabulary: new Set((isExp ? EXPERIENCE_CATEGORIES : EVENT_CATEGORIES).map((c) => c.key)),
    present: presentKnown ? present.cats : null,
    active: activeChipKeys,
  }));
  // MEH-3128: a date shortcut with no row in what is loaded (this tab, city
  // and categories) is not drawn either; the picked one stays. Counted on the
  // loaded rows, so no request; unknown while loading or after a failure →
  // every shortcut (fail open).
  const datedRows = useMemo(() => {
    if (loadError) return null;
    if (!busy) return found;
    return townRows && searchRows(townRows.filter((row) => !categories.length || categories.includes(row.category)));
  }, [busy, loadError, found, townRows, categories, searchRows]);
  const whenCounts = useMemo(() => {
    if (!datedRows) return null;
    return Object.fromEntries(
      WHEN_KEYS.map((k) => [
        `${WHEN_CHIP_PREFIX}${k}`,
        datedRows.filter((row) => !row.by_arrangement && matchesWhen(row.event_date, k, today)).length,
      ]),
    );
  }, [datedRows, today]);
  const settledChips = /** @type {typeof chips} */ (dropZeroChips({ chips: shownChips, counts: whenCounts, active: [...activeChipKeys] }));
  // MEH-3626: while a list loads, nothing is known about the chips, and the
  // gates above fail open — drawing every chip, then dropping the empty ones
  // when the answer lands (the flash Sapir saw on staging 21/11). Instead the
  // row this tab last drew stays as it was (a city search does not flicker);
  // with no earlier row for this tab, only «הכל» and the picked chips — the
  // way back — are drawn, so the row grows once rather than shrinking.
  // Held in state, not a ref, so render never reads a ref (react-hooks/refs):
  // the documented "adjust state while rendering" pattern, guarded by a value
  // compare so it settles after one extra render.
  const [lastChipKeys, setLastChipKeys] = useState(/** @type {{ tab: string | null, keys: string[] }} */ ({ tab: null, keys: [] }));
  const settled = !busy && !loadError;
  const settledKeys = settledChips.map((c) => c.key);
  if (settled && (lastChipKeys.tab !== tab || lastChipKeys.keys.join("\u0000") !== settledKeys.join("\u0000"))) {
    setLastChipKeys({ tab, keys: settledKeys });
  }
  const chipsKnown = !busy || Boolean(townRows);
  const gatedChips = chipsKnown
    ? settledChips
    : chips.filter((c) =>
        c.key === "all" ||
        activeChipKeys.has(c.key) ||
        (lastChipKeys.tab === tab && lastChipKeys.keys.includes(c.key)),
      );
  // MEH-3080: «מתי» (inside «סינון») and «קטגוריה» (the row, «הכל» first)
  // stay behind the same gate.
  const gatedWhenChips = gatedChips.filter((c) => c.key.startsWith(WHEN_CHIP_PREFIX));
  const gatedCategoryChips = gatedChips.filter((c) => !c.key.startsWith(WHEN_CHIP_PREFIX));
  // «הכל» alone filters nothing — then the row is not drawn at all.
  const showChipRow = gatedChips.some((c) => c.key !== "all");
  const savedCityOffered = useSavedCityOffer(savedCity, setCity);
  const mobileFilters = useMobileDiscoveryPanel({
    route: pathname || `/${initialTab}`,
    filterLabel: tFilters("button"),
    ...searchPanelFor(!settled || rows.length > 0),
    scopeLabel: cityLabel(city) || undefined,
    locationLabel: cityLabel(city) || null, onLocation: () => setLocationOpen(true), savedCity: savedCityOffered,
    count: categories.length + Number(Boolean(when)),
    // MEH-3080: no chip to offer (after load) → no «סינון» button with an empty
    // sheet. An empty list still registers its city: the header shows the city
    // button by path, and a tap on it did nothing (sweep, 22/12).
    filters: !datasetEmpty && (showChipRow || !settled),
  });
  // The sheet's button counts what is on the page, as on every list (unknown while loading).
  const sheetCount = { resultCount: settled ? events.length : null, resultKind: isExp ? "experiences" : "events", holdBeforeGroups: !chipsKnown };
  const appliedChips = gatedChips.filter((chip) => activeChipKeys.has(chip.key));

  // MEH-3080 (Sapir 15/12, «הכפתורים לא נראים מסודרים»): the desktop bar is
  // the shared DiscoveryBar, one row: city · «סינון» · categories · view
  // toggle, the order of /producers. «מתי» moves into «סינון», as the
  // delivery day and «למתי?» do there; the phone sheet holds the same two
  // groups (web.dev: same content on every width, only the place changes).
  const hasWhenChips = gatedWhenChips.length > 0;
  const renderSheetGroups = (groups) => showChipRow && <div className="contents" data-testid="events-sheet-refinements">{groups.map(([group, title, inGroup]) => {
    const groupChips = gatedChips.filter(inGroup);
    if (groupChips.length === 0) return null;
    return <FilterSheetSection key={group} title={title}>
      <div className="flex flex-wrap gap-2" data-testid={`events-sheet-${group}`}>
        {groupChips.map((chip) => {
          const selected = activeChipKeys.has(chip.key);
          return <Pressable key={chip.key} type="button" aria-pressed={selected} data-key={chip.key}
            className={`min-h-touch rounded-lg border px-3 py-2 text-sm font-medium focus-ring ${selected ? "bg-primary border-primary text-white" : "bg-surface border-border text-text"}`}
            onClick={() => onChipClick(chip.key)}>
            {chip.label}
          </Pressable>;
        })}
      </div>
    </FilterSheetSection>;
  })}</div>;
  const WHEN_GROUP = ["when", t("sheet_when"), (c) => c.key.startsWith(WHEN_CHIP_PREFIX)];
  const CATEGORY_GROUP = ["category", tWhen("field_category"), (c) => c.key !== "all" && !c.key.startsWith(WHEN_CHIP_PREFIX)];
  const hideOnConnectedPhone = mobileFilters.connected ? "max-md:hidden" : "";

  const discoveryToolbar = !datasetEmpty && (
    <DiscoveryBar testId="events-discovery-toolbar" className="contents md:w-full" slots={{
      city: `max-md:col-span-2 max-md:row-start-2 ${hideOnConnectedPhone}`,
      filter: hideOnConnectedPhone,
      chipRow: `max-md:col-span-2 ${hideOnConnectedPhone}`,
      // ms-auto: when the tabs need the whole line, this switch sits on the next
      // one, first beside the fallback city control and then alone. Without it the
      // switch jumped 170px across as that control left (MEH-4821).
      end: "max-md:ms-auto max-md:col-start-2 max-md:row-start-1 max-md:self-center",
    }}
      city={<div data-discovery-fallback="whats-on">
        {/* MEH-3080 (Sapir 15/12): the city row and dialog of every discovery page. */}
        <DiscoveryEntryRow city={city || null} showFulfillment={false}
          onPick={() => setLocationOpen(true)} testId="events-bar-location" savedCity={savedCityOffered} chip />
      </div>}
      filter={showChipRow && hasWhenChips && <>
        <Pressable type="button" data-discovery-fallback="whats-on"
          onClick={(event) => { event.currentTarget.focus(); setDeskFiltersOpen((v) => !v); }}
          aria-haspopup="dialog" aria-expanded={deskFiltersOpen} aria-controls="filter-sheet-panel"
          data-testid="events-filters-button"
          // REUSES: components/ProducersClient.jsx «סינון» — same trigger, same count.
          className={FILTER_TRIGGER_CLASS}>
          <Faders size={16} aria-hidden="true" />
          {tFilters("button")}
          {when && <span className="numeric">{" · 1"}</span>}
        </Pressable>
        {deskFiltersOpen && <FilterSheet open onClose={() => setDeskFiltersOpen(false)}
          chipState={{}} data-chip-gate="none: event sheet has no business facet chips" chips={[]} onToggleChip={() => {}}
          onClearAll={() => setWhen(null)} {...sheetCount} align="start"
          beforeGroups={renderSheetGroups([WHEN_GROUP])} />}
      </>}
      chipRow={showChipRow && gatedCategoryChips.some((c) => c.key !== "all") && (
        <div data-discovery-fallback="whats-on" data-testid="events-chips-category">
          <ChipScrollRow
            variant="category"
            ariaLabel={tWhen("field_category")}
            data-chip-gate="visibleCategoryChips" chips={gatedCategoryChips}
            activeKeys={activeChipKeys}
            onChipClick={onChipClick}
          />
        </div>
      )}
      end={<>
              {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- APG tabs: the tablist only routes arrow keys; each tab is its own (roving) tab stop */}
              <div
                role="tablist"
                aria-label={t("view_mode_label")}
                className={DISCOVERY_SWITCH}
                onKeyDown={onViewTabsKeyDown}
              >
                <Pressable
                  role="tab"
                  data-tab-value="list"
                  aria-selected={view === "list"}
                  tabIndex={view === "list" ? 0 : -1}
                  // Text label on every viewport since 15/12 (NN/g: icon-only toggles are
                  // ambiguous on touch); keep a stable
                  // accessible name on every viewport (MEH-134 — a11y + E2E locator).
                  aria-label={t("view_list")}
                  onClick={() => setView("list")}
                  className={`${DISCOVERY_SWITCH_TAB} ${
                    view === "list" ? "bg-primary text-white" : "text-fg-muted hover:text-primary"
                  }`}
                >
                  <Rows size={18} weight={view === "list" ? "fill" : "regular"} />
                  <span>{t("view_list")}</span>
                </Pressable>
                <Pressable
                  role="tab"
                  data-tab-value="calendar"
                  aria-selected={view === "calendar"}
                  tabIndex={view === "calendar" ? 0 : -1}
                  aria-label={t("view_calendar")}
                  onClick={() => setView("calendar")}
                  className={`${DISCOVERY_SWITCH_TAB} ${
                    view === "calendar" ? "bg-primary text-white" : "text-fg-muted hover:text-primary"
                  }`}
                >
                  <CalendarBlank size={18} weight={view === "calendar" ? "fill" : "regular"} />
                  <span>{t("view_calendar")}</span>
                </Pressable>
              </div>
      </>} />
  );

  return (
    <div>
      <LocationModal open={locationOpen} onClose={() => setLocationOpen(false)} savedCity={savedCity} currentCity={city}
        onSelectCity={(next) => { setCity(next); setLocationOpen(false); }}
        onClearLocation={city ? () => setCity("") : undefined} />
      {/* no breadcrumb on this list page — no other top-level list
          (/producers, /group-buys) carries one, and «בית › חוויות» on a
          first-level page only repeats the bottom nav. Detail pages keep theirs. */}

      {/* MEH-3013: head + tab row come from the shared HubShell, so all four
          hub tabs keep one frame (components/HubShell.jsx). */}
      {/* MEH-2859: the row is now the shared four-tab hub row (events ·
          experiences · group buys · surprise baskets) in
          components/ListingHubTabs.jsx, so /group-buys and /rescue render the
          same one instead of a second copy. `onSelect` keeps this page's
          same-tick local switch for its own two tabs (MEH-2245); the other two
          are plain route changes. The add link moves in as `action`. */}
      <HubShell
        active={isExp ? "experiences" : "events"}
        title={isExp ? t("h1_experiences") : t("title")}
        subtitle={isExp ? t("subtitle_experiences") : t("subtitle")}
        onSelect={switchTab}
        toolbar={discoveryToolbar}
      />

      {/* Toolbar + category chips — the tab's filter controls. MEH-1865: on an
          empty dataset there is nothing to filter and nothing to re-view, so
          the whole control layer is withheld; on a filtered-to-zero it stays,
          because it is the only way back. */}
      {!datasetEmpty && (
        <>
          {searchQuery && <div className="max-w-5xl mx-auto px-4 pt-2" aria-live="polite"><AppliedFilterPill
            label={tSearch("active_query", { query: searchQuery })} onRemove={() => setSearchQuery("")}
            testId="events-active-search" /></div>}
          <div data-offer-city-slot="">
          {(city || appliedChips.length > 0) && (
            <div className={`max-w-5xl mx-auto px-4 pt-2 flex flex-wrap gap-2 ${city || when ? "" : "md:hidden"}`} data-testid="events-applied-filters">
              {city && <AppliedFilterPill label={cityLabel(city)} onRemove={() => setCity("")} testId="events-active-city" />}
              {appliedChips.map((chip) => (
                <AppliedFilterPill key={chip.key} label={chip.label} onRemove={() => onChipClick(chip.key)}
                  // From md the category row is on screen with the picked ones pressed.
                  className={chip.key.startsWith(WHEN_CHIP_PREFIX) ? "" : "md:hidden"}
                  testId={`events-active-${chip.key}`} />
              ))}
            </div>
          )}
          </div>
        </>
      )}

      {mobileFilters.open && <FilterSheet
        open
        onClose={mobileFilters.onClose}
        chipState={{}}
        data-chip-gate="none: event sheet has no business facet chips" chips={[]}
        onToggleChip={() => {}}
        onClearAll={() => { setCategories(clearCategories); setWhen(null); }}
        {...sheetCount}
        beforeGroups={<>
        {/* MEH-3080 (Sapir 15/12): the city is picked in the top bar's city
            control only; the sheet keeps «when» and category. */}
        {/* MEH-3080 (review 15/12): two short headings, like the /producers
            sheet groups, instead of one «סינון לפי…» line under the «סינון»
            title. «מתי» is single-select, «קטגוריה» multi-select. */}
        {renderSheetGroups([WHEN_GROUP, CATEGORY_GROUP])}
        </>}
      />}

      {/* Feed */}
      <section className="max-w-5xl mx-auto px-4 pt-4 pb-16" data-testid="events-feed" data-chat-hide={feedHasRows ? "" : undefined}>
        {busy ? (
          <EventListSkeleton srLabel={isExp ? t("loading_experiences") : t("loading_events")} />
        ) : loadError ? (
          <LoadError tErr={tErr} onRetry={() => load()} />
        ) : filteredToZero && searchQuery ? (
          <OfferSearchNoMatch query={searchQuery} onClear={() => setSearchQuery("")} testId="events-search-empty" />
        ) : filteredToZero ? (
          <>
            <NoResults
              title={onlyCityFilters ? t(isExp ? "no_experiences_in_city" : "no_events_in_city", { city: cityLabel(city) }) : t("no_results_title")}
              t={t} onReset={resetFilters} />
            {/* 24/12/2026: what is on elsewhere, so a town or category with
                nothing is not the end of the page. */}
            {serverRows?.length > 0 && (
              <section data-testid="events-elsewhere">
                <SectionHeading size="content" className="leading-none pb-1.5">
                  {onlyCityFilters
                    ? t(isExp ? "more_experiences_elsewhere" : "more_events_elsewhere")
                    : t(isExp ? "more_experiences_heading" : "more_events_heading")}
                </SectionHeading>
                {serverRows.slice(0, ELSEWHERE_ROWS).map((row) => (
                  <EventEntryRow key={row.id} entry={toEventEntry(row, tab, t)} freeLabel={t("free")} />
                ))}
              </section>
            )}
          </>
        ) : datasetEmpty ? (
          <EmptyState tab={tab} t={t} businesses={initialBusinesses} />
        ) : view === "calendar" ? (
          <CalendarView
            items={events}
            kind={isExp ? "experiences" : "events"}
            renderItem={(row) => (
              <EventEntryRow entry={toEventEntry(row, tab, t)} freeLabel={t("free")} />
            )}
          />
        ) : (
          <div className="space-y-2">
            {groupedByMonth.map((group, groupIndex) => (
              <section key={group.key}>
                <div className="flex items-baseline gap-2.5 pt-6 pb-1.5">
                  {/* MEH-858 F4: month divider is the h2 rung (was a span) so
                      the outline is h1 → h2 → h3 with no skipped level. */}
                  <SectionHeading size="content" className="leading-none">
                    {group.monthLabel}
                  </SectionHeading>
                  <span dir="ltr" className="font-headline-display text-base font-semibold text-accent numeric">
                    {group.yearLabel}
                  </span>
                  <span className="flex-1 h-px bg-border" />
                </div>
                <div>
                  {group.items.map((row, index) => (
                    <EventEntryRow key={row.id} entry={toEventEntry(row, tab, t)} freeLabel={t("free")} lead={groupIndex === 0 && index === 0} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        {fewRows && (
          <EmptyPageBusinesses
            kind="visit"
            more
            cols={3}
            initial={initialBusinesses}
            exclude={rows.map((row) => row.producer_id ?? row.host?.producer_id)}
            className="mt-10"
          />
        )}
      </section>

      {/* Design pass 09/12 (Sapir chose it): «הוסיפו אירוע / חוויה» is for
          business owners, so it left the tab row at the top, where every
          visitor read it before the first date, for the end of the list. The
          empty experiences shelf already carries its own add button
          (EmptyState), so the end line is left out there. An admin gets no
          button (HostAddCta returns null), and empty:hidden drops the strip.
          Not drawn while the list loads: under a skeleton taller than the
          result it would sit below the fold and then jump up into view when
          the rows land, a layout shift the load guard (MEH-3809) measured at
          0.375 on /events?city=… at 390. Drawn with the rows, it is inserted,
          not moved. */}
      {!busy && !(datasetEmpty && isExp) && (
        <div className="max-w-5xl mx-auto px-4 pt-8 pb-4 flex justify-center empty:hidden" data-testid="events-add-footer">
          {/* MEH-3969: owner → the dashboard form; anyone else → a short
              dialog to business sign-up. */}
          <HostAddCta
            href={isExp ? "/producer/dashboard/experiences/new" : "/producer/dashboard/events/new"}
            kind={isExp ? "experiences" : "events"}
            variant="text"
            size="sm"
            testId="events-add-cta"
            className="min-w-0 hover:underline"
            /* MEH-990: raw → dingbat → Phosphor ArrowRight; rtl:rotate-180 = reading-forward in he (MEH-938 pattern) */
            trailingIcon={<ArrowRight size={16} weight="bold" aria-hidden="true" className="rtl:rotate-180" />}
          >
            {isExp ? t("submit_experience") : t("add_event")}
          </HostAddCta>
        </div>
      )}
    </div>
  );
}

// Per-tab EMPTY DATASET state — editorial, not apologetic. Phosphor glyph in
// gold, headline + body. MEH-1865: this surface now renders only when nothing
// exists for the tab, so the events tab's old "clear the filter" button is gone
// — with no filter applied it was a no-op, and it is a filter control on the
// one state whose whole point is that there is nothing to filter. The heading
// and body are untouched. What replaces it is the one forward action that is
// real on BOTH tabs when the shelf is bare: go look at the businesses.
function EmptyState({ tab, t, businesses }) {
  const isExp = tab === "experiences";
  return (
    <div className="pt-6 pb-4">
      <div data-testid="events-empty-dataset">
        {/* 24/12/2026: two lines at the start of the page, no icon in a circle,
            so the businesses under them are in the first screen. */}
        {/* MEH-858 F4: h2 under the page's h1, with no skipped level. */}
        <SectionHeading size="content" className="leading-snug">
          {isExp ? t("empty_experiences_title") : t("empty_events_title")}
        </SectionHeading>
        <p className="text-base text-fg-muted mt-1">
          {isExp ? t("empty_experiences_body") : t("empty_events_body")}
        </p>
        {isExp && (
          <HostAddCta
            href="/producer/dashboard/experiences/new"
            kind="experiences"
            testId="events-empty-add-cta"
            variant="text"
            size="sm"
            className="mt-1 -ms-3 hover:underline"
            leadingIcon={<Plus size={16} weight="bold" aria-hidden="true" />}
          >
            {t("empty_experiences_cta")}
          </HostAddCta>
        )}
      </div>
      {/* Sapir 23/12/2026: shops to walk into today, then the way to the list. */}
      <EmptyPageBusinesses kind="visit" initial={businesses} className="mt-7" />
    </div>
  );
}

// LOAD FAILED (MEH-2396) — the request timed out or errored. Same shape as
// NoResults (fact + one action), because the reader's situation is the same:
// the chrome is still there, one click puts the page back on track. The
// filter controls stay for the same reason they stay on filtered-to-zero.
// Strings are the shared `error.*` pair — no copy of its own.
function LoadError({ tErr, onRetry }) {
  return (
    <div data-testid="events-load-error" role="alert" className="flex flex-col items-center text-center px-6 py-16">
      <SectionHeading size="content" className="max-w-[22ch] leading-snug">
        {tErr("generic")}
      </SectionHeading>
      <Button
        type="button"
        onClick={onRetry}
        data-testid="events-retry"
        variant="primary" size="sm" className="mt-6"
      >
        <ArrowCounterClockwise size={18} />
        {tErr("retry")}
      </Button>
    </div>
  );
}

// FILTERED TO ZERO (MEH-1865) — rows exist for this tab, the active filters
// matched none of them. Deliberately NOT the editorial empty state above: the
// filter controls stay on screen alongside this, so all it owes the reader is
// the fact and the undo. Same tab, same chrome, one click back to results.
function NoResults({ title, t, onReset }) {
  return (
    <div data-testid="events-no-results" className="pt-4 pb-6">
      <SectionHeading size="content" className="leading-snug">
        {title}
      </SectionHeading>
      <Button
        type="button"
        onClick={onReset}
        data-testid="events-clear-filters"
        variant="text" size="sm" className="mt-1 -ms-3 underline"
      >
        {t("no_results_cta")}
      </Button>
    </div>
  );
}

// Loading skeleton — mirrors the rail geometry so the layout doesn't jump
// on hydrate. Cream-toned (opacity-on-cream per ADR-019), not gray blocks.
function EventListSkeleton({ srLabel }) {
  return (
    // MEH-1957: role="status" is what makes aria-label permitted here. Without
    // a role this is a generic div, and aria-label on one is `aria-prohibited-attr`
    // (serious) — only reachable while the skeleton is on screen, so warm loads
    // never showed it. Mirrors app/[locale]/loading.js:8-12.
    <div role="status" aria-busy="true" aria-label={srLabel} className="skeleton-reveal">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="grid grid-cols-[64px_1fr] md:grid-cols-[104px_1fr] border-b border-border">
          <div className="py-5 grid justify-items-center content-start gap-2">
            <SkeletonBlock className="w-8 h-8 rounded" />
            <SkeletonBlock className="w-7 h-2.5 rounded" />
          </div>
          <div className="py-5 ps-3 pe-4 grid gap-2.5">
            <SkeletonBlock className="w-12 h-2.5 rounded" />
            <SkeletonBlock className="w-3/4 h-4 rounded" />
            <SkeletonBlock className="w-1/2 h-3 rounded" />
            <SkeletonBlock className="w-24 h-5 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
