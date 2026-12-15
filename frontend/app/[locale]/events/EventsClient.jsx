// @ts-check
"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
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
  CalendarX,
  CookingPot,
  Plus,
  Rows,
} from "@phosphor-icons/react";
import { useTranslations, useLocale } from "next-intl";
import api from "@/lib/api";
import { formatEventDate } from "@/lib/format-date";
import CitySearch from "@/components/CitySearch";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import FilterSheetSection from "@/components/FilterSheetSection";
import { LocationCityShortcuts, scopedCityShortcuts } from "@/components/LocationQuickActions";
import { useUserCity } from "@/lib/use-user-city";
import { useMobileDiscoveryPanel } from "@/lib/mobile-discovery-toolbar";
import { WHEN_CHIP_PREFIX, WHEN_KEYS, matchesWhen } from "@/lib/event-date-filter";
import { dropZeroChips } from "@/lib/chip-gate"; // MEH-3128
import { useShownAgain } from "@/lib/route-memory"; // MEH-2863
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
import HostAddCta from "@/components/HostAddCta";
import Button from "@/components/ui/Button";
import SectionHeading from "@/components/ui/SectionHeading";
import { SkeletonBlock } from "@/components/Skeleton";
import Pressable from "@/components/ui/Pressable";

// MEH-134: S10 "The Almanac" visual port. Events API + filter logic +
// date formatting (lib/format-date.js) untouched — layout layer only.
// EventCard rewritten as the date-rail EventEntryRow (components/) (the page's signature
// gesture); experiences render through the SAME EventEntryRow (gold accent),
// so the old experience card is no longer imported here (the route-as-tab
// merge deleted its last route consumer, the old /experiences client, and
// MEH-2248 deleted the component itself). MEH-2771: the calendar view
// lists its month through the same EventEntryRow (renderItem).

// MEH-3013: the MEH-788 hero (photo + scrim) moved to components/HubShell.jsx.

// MEH-869: category sets moved to the shared lib/event-categories.js
// (were duplicated across 5 call-sites). withAll() prepends the "all" chip.
const FilterSheet = dynamic(optionalChunk(() => import("@/components/FilterSheet"), "FilterSheet"));

const CATEGORY_KEYS = withAll(EVENT_CATEGORIES);

const EXPERIENCE_CATEGORY_KEYS = withAll(EXPERIENCE_CATEGORIES);

// MEH-2847: clearing an already-empty selection keeps the SAME array, so it
// is not a state change and does not refetch — as setCategory("") on "" was.
const clearCategories = (prev) => (prev.length ? [] : prev);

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

/** @param {{ initialTab?: string, initialRows?: { events?: any[] | null, experiences?: any[] | null } }} props */
export default function EventsPage({ initialTab = "events", initialRows = undefined }) {
  const t = useTranslations("events.list");
  const tWhen = useTranslations("experiences.new"); // MEH-4020
  const tErr = useTranslations("error");
  const tFilters = useTranslations("filters");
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

  // MEH-2233: the server's unfiltered list for the tab this visit ARRIVED on
  // ((whats-on)/layout.js). It is the first paint, for that first load only,
  // when the URL carries no filter, and is then refreshed quietly (no
  // skeleton): the ISR HTML can be a minute old, and a Back replays the
  // router's cached copy. Every later load (a tab switch, a filter) fetches as
  // before. null = no server data → fetch, exactly as before.
  // The value is fixed at mount (state); the ref only marks it used, in an effect.
  const [initialSeed] = useState(() =>
    Array.isArray(initialRows?.[tab]) ? { tab, rows: initialRows[tab] } : null,
  );
  const seed = useRef(initialSeed);
  // MEH-3626: the last unfiltered list known for EACH tab — the layout's
  // server rows for both tabs at mount, then every unfiltered answer. A tab
  // switch (tap or Back) with no filter shows the known list on the same tick
  // and refreshes it quietly, instead of a skeleton whose chip row first drew
  // every chip and then dropped the empty ones (Sapir, staging 21/11).
  const known = useRef({
    events: Array.isArray(initialRows?.events) ? initialRows.events : null,
    experiences: Array.isArray(initialRows?.experiences) ? initialRows.experiences : null,
  });
  const [rows, setRows] = useState(() => (initialSeed ? initialSeed.rows : []));
  const [loading, setLoading] = useState(() => !initialSeed);
  // Which tab `rows` belong to — lets the server rows render before the URL's
  // filters are read (MEH-3463 shows the skeleton only for another tab's rows).
  const [rowsTab, setRowsTab] = useState(() => (initialSeed ? initialSeed.tab : null));
  // MEH-2396: a failed load is its own state. Before, the catch did
  // setRows([]) and the page rendered the editorial "אין אירועים" empty
  // state — a false statement when the server simply did not answer.
  const [loadError, setLoadError] = useState(false);
  // MEH-2396: a retry (or a filter change) while an earlier request is still
  // pending must not let that earlier request's late result overwrite the
  // newer one. Each load() takes a ticket; only the latest ticket may commit.
  const loadTicket = useRef(0);
  const shownAgain = useShownAgain(); // MEH-2863
  // MEH-3124: the categories that have at least one result for {tab, city},
  // read from a category-less list. cats === null = unknown → all chips show.
  // MEH-4109: the server's rows are a category-less list for this tab with no
  // city, so the set is known in the first render and the chip row is in the
  // server HTML as it will stay (it used to draw every chip, then drop the
  // empty ones once the effect below ran).
  const [present, setPresent] = useState(() =>
    initialSeed
      ? { tab: initialSeed.tab, city: "", cats: presentCategories(initialSeed.rows) }
      : { tab: null, city: null, cats: null },
  );
  // MEH-1085 (DISC-08): city + category are deep-linkable. MEH-2847: categories
  // are MULTI-select (ProducersClient.jsx:227), carried as repeated
  // ?category=A&category=B; each value is checked against the tab's vocabulary
  // on its own, so a cross-tab link can't silently filter to zero rows.
  // MEH-2984: read from window.location in an effect, NOT useSearchParams —
  // that would force a <Suspense> and drop the H1 from the static HTML.
  const [city, setCity] = useState("");
  const { city: savedCity } = useUserCity();
  const [categories, setCategories] = useState([]);
  // MEH-3118: date shortcut — null | "today" | "tomorrow" | "weekend". One at
  // a time; filters the rows already loaded (no refetch).
  const [when, setWhen] = useState(null);
  // MEH-3861: the Israel day these rows are filtered and counted on. The
  // server's day while hydrating (the cached HTML was drawn with it), the
  // visitor's right after.
  const today = useIsraelToday();
  // MEH-3626: put a tab's known unfiltered list on screen now (no skeleton).
  // Returns false when nothing is known — the caller's load shows the skeleton.
  const showKnown = (next) => {
    const list = known.current[next];
    if (!list) return false;
    loadTicket.current += 1; // an older tab's answer in flight must not land here
    setRows(list);
    setRowsTab(next);
    setLoading(false);
    setLoadError(false);
    setPresent({ tab: next, city: "", cats: presentCategories(list) });
    return true;
  };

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
    setWhen(null);
    if (readTab !== null) {
      setView("list"); // a tab change starts on the list
      // MEH-3626: a Back/Forward to the other tab with no filter → its known list.
      if (!urlCity && !urlCategories.length) showKnown(tab);
    }
    setReadTab(tab);
  }, [tab, readTab]);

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
    setCity("");
    setView("list");
    setReadTab(next);
    showKnown(next);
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
    const qs = p.toString();
    const current = window.location.search.replace(/^\?/, "");
    if (qs === current) return;
    const path = window.location.pathname;
    // Keep Next's own history state on the entry (it restores the tree on Back).
    window.history.replaceState(window.history.state, "", qs ? `${path}?${qs}` : path);
  }, [urlReady, pending, pathTab, tab, city, categories]);

  useEffect(() => {
    if (!urlReady) return; // MEH-2984: one request, with the URL's filters
    // MEH-2863: the same tab and filters again = this page was kept alive and
    // shown again (Back). The list on screen is the one she left: refresh it
    // quietly instead of swapping it for the skeleton. Not after a failed
    // load: then nothing real is on screen, and a quiet load would swap the
    // error for a false «nothing here» (MEH-2396).
    if (shownAgain(`${tab}|${city}|${categories.join(",")}`) && rowsTab === tab && !loadError) {
      load({ quiet: true });
      return;
    }
    const first = seed.current;
    seed.current = null; // one use only, whatever happens below
    if (first && first.tab === tab && !city && !categories.length) {
      // MEH-2233: the server answered this exact request; refresh it quietly.
      setPresent({ tab, city, cats: presentCategories(first.rows) });
      load({ quiet: true });
      return;
    }
    // MEH-3626: no filter and a known list for this tab → it is already on
    // screen (showKnown at the switch, or below when a filter was cleared);
    // refresh it quietly. Still exactly one request per switch (MEH-3463).
    if (!city && !categories.length && known.current[tab]) {
      if (rowsTab !== tab || rows !== known.current[tab]) showKnown(tab);
      load({ quiet: true });
      return;
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlReady, tab, city, categories]);

  const load = async ({ quiet = false } = {}) => {
    const ticket = ++loadTicket.current;
    if (!quiet) setLoading(true);
    setLoadError(false);
    try {
      const params = {};
      if (city) params.city = city;
      // MEH-2847: the whole array — lib/api.js serializes it as repeated
      // ?category= (paramsSerializer { indexes: null }); the server ORs it.
      if (categories.length) params.category = categories;
      const endpoint = tab === "experiences" ? "/experiences" : "/events";
      // MEH-2396: lib/api.js sets no timeout, so when the backend hangs (seen
      // 26/10: ~40 s of 502 during a Railway redeploy) the skeleton sat on
      // screen until the proxy gave up. 15 s is per-request on purpose — a
      // global axios timeout would also cut image uploads.
      const r = await api.get(endpoint, { params, timeout: 15000 });
      if (ticket !== loadTicket.current) return; // superseded
      setRows(r.data);
      setRowsTab(tab);
      // MEH-3626: an unfiltered answer is this tab's known list from now on.
      if (!city && !categories.length && Array.isArray(r.data)) known.current[tab] = r.data;
      // MEH-3124: with no category picked, the list IS the category-less set
      // for {tab, city}. No second request for the other case (MEH-2984: a
      // deep link costs one request) — an unknown set shows every chip.
      if (!categories.length) setPresent({ tab, city, cats: presentCategories(r.data) });
    } catch {
      if (ticket !== loadTicket.current) return; // superseded
      if (quiet) return; // MEH-2233: the server's rows stay on screen
      setRows([]);
      setRowsTab(tab);
      setLoadError(true);
      // MEH-3124: a failed load forgets the set — every chip, not last city's.
      setPresent({ tab, city, cats: null });
    } finally {
      if (ticket === loadTicket.current) setLoading(false);
    }
  };

  // MEH-3463: rows still belong to the previous tab (or to no filters yet)
  // until this tab's URL filters are read — show the skeleton, never them.
  // MEH-2233: the server rows of this same tab are shown while the URL is read.
  const busy = loading || (!urlReady && rowsTab !== tab);
  const isExp = tab === "experiences";
  // Backward-compatibility alias so the render code keeps using `events`
  // even when the tab is experiences.
  // MEH-3118: the date shortcut narrows the loaded rows on the Israel calendar.
  const events = useMemo(
    () => {
      if (!when) return rows;
      // MEH-4020: a by-arrangement workshop has no date to match.
      return rows.filter((row) => !row.by_arrangement && matchesWhen(row.event_date, when, today));
    },
    [rows, when, today],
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
  const filtersActive = Boolean(city || categories.length || when);
  // MEH-2396: an error is not a zero. Neither zero surface may render on a
  // failed load, or the page claims a dataset it never received.
  const isZero = !busy && !loadError && events.length === 0;
  const datasetEmpty = isZero && !filtersActive;
  const mobileFilters = useMobileDiscoveryPanel({
    route: pathname || `/${initialTab}`,
    filterLabel: tFilters("button"),
    scopeLabel: city || undefined,
    count: Number(Boolean(city)) + categories.length + Number(Boolean(when)),
    enabled: !datasetEmpty,
  });
  const filteredToZero = isZero && filtersActive;

  // MEH-3124: hide a category chip with no results here (a picked one stays).
  // With nothing picked, the last set for this tab stands in while a new city
  // loads (no flicker); with a category picked, only this city's set counts.
  const presentKnown =
    present.tab === tab && (!categories.length || present.city === city);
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
  const whenCounts = useMemo(() => {
    if (busy || loadError) return null;
    return Object.fromEntries(
      WHEN_KEYS.map((k) => [
        `${WHEN_CHIP_PREFIX}${k}`,
        rows.filter((row) => !row.by_arrangement && matchesWhen(row.event_date, k, today)).length,
      ]),
    );
  }, [rows, busy, loadError, today]);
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
  const gatedChips = settled || loadError
    ? settledChips
    : chips.filter((c) =>
        c.key === "all" ||
        activeChipKeys.has(c.key) ||
        (lastChipKeys.tab === tab && lastChipKeys.keys.includes(c.key)),
      );
  // «הכל» alone filters nothing — then the row is not drawn at all.
  const showChipRow = gatedChips.some((c) => c.key !== "all");
  const appliedChips = gatedChips.filter((chip) => activeChipKeys.has(chip.key));

  const renderCity = (id) => (
    <CitySearch
      id={id}
      label={t("filter_city_label")}
      value={city}
      onChange={setCity}
      placeholder={t("filter_city_placeholder")}
      suggestion={savedCity}
      inlineSuggestions={id === "events-city-mobile"}
    />
  );

  const discoveryToolbar = !datasetEmpty && (
          <div className="contents md:flex md:w-full md:flex-wrap md:items-center md:gap-3 md:pt-4" data-testid="events-discovery-toolbar">
              <div data-discovery-fallback="whats-on" className={`flex-1 max-md:col-span-2 max-md:row-start-2 md:max-w-xs${mobileFilters.connected ? " hidden md:block" : ""}`}>
                {renderCity("events-city")}
              </div>
              {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- APG tabs: the tablist only routes arrow keys; each tab is its own (roving) tab stop */}
              <div
                role="tablist"
                aria-label={t("view_mode_label")}
                className="inline-flex shrink-0 max-md:col-start-2 max-md:row-start-1 max-md:self-center rounded-full border border-border bg-surface-card overflow-hidden"
                onKeyDown={onViewTabsKeyDown}
              >
                <Pressable
                  role="tab"
                  data-tab-value="list"
                  aria-selected={view === "list"}
                  tabIndex={view === "list" ? 0 : -1}
                  // Label is icon-only on mobile (hidden md:inline); keep a stable
                  // accessible name on every viewport (MEH-134 — a11y + E2E locator).
                  aria-label={t("view_list")}
                  onClick={() => setView("list")}
                  className={`inline-flex items-center justify-center gap-1.5 min-w-11 px-0 py-2 min-h-touch md:px-4 text-sm font-medium transition ${
                    view === "list" ? "bg-primary text-white" : "text-fg-muted hover:text-primary"
                  }`}
                >
                  <Rows size={18} weight={view === "list" ? "fill" : "regular"} />
                  <span className="hidden md:inline">{t("view_list")}</span>
                </Pressable>
                <Pressable
                  role="tab"
                  data-tab-value="calendar"
                  aria-selected={view === "calendar"}
                  tabIndex={view === "calendar" ? 0 : -1}
                  aria-label={t("view_calendar")}
                  onClick={() => setView("calendar")}
                  className={`inline-flex items-center justify-center gap-1.5 min-w-11 px-0 py-2 min-h-touch md:px-4 text-sm font-medium transition ${
                    view === "calendar" ? "bg-primary text-white" : "text-fg-muted hover:text-primary"
                  }`}
                >
                  <CalendarBlank size={18} weight={view === "calendar" ? "fill" : "regular"} />
                  <span className="hidden md:inline">{t("view_calendar")}</span>
                </Pressable>
              </div>
          {/* Desktop keeps the existing shortcuts; connected mobile uses the drawer. */}
          {showChipRow && (
            <div data-discovery-fallback="whats-on" className={mobileFilters.connected ? "hidden md:block md:basis-full min-w-0" : "basis-full min-w-0 max-md:col-span-2"}>
              <ChipScrollRow
                variant="category"
                // MEH-4605: the row holds the date chips too (MEH-3118), so
                // «סינון לפי קטגוריה» named only half of it.
                ariaLabel={t("chips_aria")}
                chips={gatedChips}
                activeKeys={activeChipKeys}
                onChipClick={onChipClick}
              />
            </div>
          )}
          </div>
  );

  return (
    <div>
      {/* no breadcrumb on this list page — no other top-level list
          (/producers, /group-buys) carries one, and «בית › חוויות» on a
          first-level page only repeats the bottom nav. Detail pages keep theirs. */}

      {/* MEH-3013: hero + tab row come from the shared HubShell, so all four
          hub tabs keep one frame (components/HubShell.jsx). */}
      {/* MEH-2859: the row is now the shared four-tab hub row (events ·
          experiences · group buys · surprise baskets) in
          components/ListingHubTabs.jsx, so /group-buys and /rescue render the
          same one instead of a second copy. `onSelect` keeps this page's
          same-tick local switch for its own two tabs (MEH-2245); the other two
          are plain route changes. The add link moves in as `action`. */}
      <HubShell
        active={isExp ? "experiences" : "events"}
        eyebrow={isExp ? t("eyebrow_experiences") : t("eyebrow_events")}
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
          {(city || appliedChips.length > 0) && (
            <div className="max-w-5xl mx-auto px-4 pt-2 flex flex-wrap gap-2 md:hidden" data-testid="events-applied-filters">
              {city && <AppliedFilterPill label={city} onRemove={() => setCity("")} testId="events-active-city" />}
              {appliedChips.map((chip) => (
                <AppliedFilterPill key={chip.key} label={chip.label} onRemove={() => onChipClick(chip.key)}
                  testId={`events-active-${chip.key}`} />
              ))}
            </div>
          )}
        </>
      )}

      {mobileFilters.open && <FilterSheet
        open
        onClose={mobileFilters.onClose}
        chipState={{}}
        chips={[]}
        onToggleChip={() => {}}
        onClearAll={resetFilters}
        resultCount={null}
        beforeGroups={<>
        <FilterSheetSection title={t("filter_city_label")}>
          {renderCity("events-city-mobile")}
          {!city && <LocationCityShortcuts onPick={setCity}
            cities={scopedCityShortcuts(rowsTab === tab && !busy && !loadError ? events.map((row) => row.city) : [], savedCity)} />}
        </FilterSheetSection>
        {showChipRow && <FilterSheetSection title={t("chips_aria")}>
          <div className="flex flex-wrap gap-2" data-testid="events-sheet-refinements">
            {gatedChips.filter((chip) => chip.key !== "all").map((chip) => {
              const selected = activeChipKeys.has(chip.key);
              return <Pressable key={chip.key} type="button" aria-pressed={selected}
                className={`min-h-touch rounded-lg border px-3 py-2 text-sm font-medium focus-ring ${selected ? "bg-primary border-primary text-white" : "bg-surface border-border text-text"}`}
                onClick={() => onChipClick(chip.key)}>
                {chip.label}
              </Pressable>;
            })}
          </div>
        </FilterSheetSection>}
        </>}
      />}

      {/* Feed */}
      <section className="max-w-5xl mx-auto px-4 pt-4 pb-16">
        {busy ? (
          <SkeletonRows srLabel={isExp ? t("loading_experiences") : t("loading_events")} />
        ) : loadError ? (
          <LoadError tErr={tErr} onRetry={() => load()} />
        ) : filteredToZero ? (
          <NoResults t={t} onReset={resetFilters} />
        ) : datasetEmpty ? (
          <EmptyState tab={tab} t={t} />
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
            {groupedByMonth.map((group) => (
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
                  {group.items.map((row) => (
                    <EventEntryRow key={row.id} entry={toEventEntry(row, tab, t)} freeLabel={t("free")} />
                  ))}
                </div>
              </section>
            ))}
          </div>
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
function EmptyState({ tab, t }) {
  const isExp = tab === "experiences";
  const Icon = isExp ? CookingPot : CalendarX;
  return (
    <div data-testid="events-empty-dataset" className="flex flex-col items-center text-center px-6 py-16">
      {/* MEH-3466: the shared ui/EmptyState disc (green-50, w-20, size md) —
          the three «מה קורה» tabs show one empty look, not two. */}
      <div className="grid place-items-center w-20 h-20 rounded-full bg-green-50 text-primary" aria-hidden="true">
        <Icon size={32} />
      </div>
      {/* MEH-858 F4: empty-state title is h2 (was h4) — only heading under the
          page h1 when the feed is empty, so h1 → h2 with no skip. */}
      <SectionHeading size="content" className="mt-5 max-w-[22ch] leading-snug">
        {isExp ? t("empty_experiences_title") : t("empty_events_title")}
      </SectionHeading>
      <p className="text-sm text-fg-muted mt-2.5 max-w-[30ch] leading-relaxed">
        {isExp ? t("empty_experiences_body") : t("empty_events_body")}
      </p>
      <div className="mt-6 flex flex-col items-center gap-4 w-full">
        {isExp && (
          <HostAddCta
            href="/producer/dashboard/experiences/new"
            kind="experiences"
            testId="events-empty-add-cta"
            className="w-full max-w-[260px]"
            leadingIcon={<Plus size={18} weight="bold" aria-hidden="true" />}
          >
            {t("empty_experiences_cta")}
          </HostAddCta>
        )}
        <Link
          href="/producers"
          data-testid="events-browse-producers"
          className="min-h-touch inline-flex items-center text-sm font-semibold text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
        >
          {t("empty_browse_producers")}
        </Link>
      </div>
      <span aria-hidden="true" className="mt-6 w-9 h-0.5 bg-accent/50 rounded-full" />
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
function NoResults({ t, onReset }) {
  return (
    <div data-testid="events-no-results" className="flex flex-col items-center text-center px-6 py-16">
      <SectionHeading size="content" className="max-w-[22ch] leading-snug">
        {t("no_results_title")}
      </SectionHeading>
      <Button
        type="button"
        onClick={onReset}
        data-testid="events-clear-filters"
        variant="primary" size="sm" className="mt-6"
      >
        <ArrowCounterClockwise size={18} />
        {t("no_results_cta")}
      </Button>
    </div>
  );
}

// Loading skeleton — mirrors the rail geometry so the layout doesn't jump
// on hydrate. Cream-toned (opacity-on-cream per ADR-019), not gray blocks.
function SkeletonRows({ srLabel }) {
  return (
    // MEH-1957: role="status" is what makes aria-label permitted here. Without
    // a role this is a generic div, and aria-label on one is `aria-prohibited-attr`
    // (serious) — only reachable while the skeleton is on screen, so warm loads
    // never showed it. Mirrors app/[locale]/loading.js:8-12.
    <div role="status" aria-busy="true" aria-label={srLabel}>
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
