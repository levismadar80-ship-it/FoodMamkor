// @ts-check
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CATEGORY_LEGEND, CATEGORY_STYLES } from "@/lib/category-registry";
import { groupOf } from "@/lib/category-taxonomy";
import {
  CATEGORY_CHIPS,
  SERVICE_CHIP_KEYS,
  TOGGLE_CHIPS,
  chipStateToParams,
  resolveCategoryId,
  withResolvedIcons,
  visibleMapToggleChips,
} from "@/lib/map-chips";
// MEH-2131: the chip-state default is derived from the taxonomy — see the
// useState below for the three-way drift that made a hand-written copy a bad
// idea, and for why `categoryKeys` stays out of it.
import {
  applyAxisToggle,
  defaultsForKeys,
  homeParamFor,
} from "@/lib/filter-taxonomy";
import { activeOfferMarks } from "@/lib/map-offer-marks";
import { chipsFromQuery, mapFiltersFromQuery, writeMapFilters, readDiscoveryScope, writeDiscoveryScope, discoveryApiScope, discoveryFulfillmentChips } from "@/lib/filter-url";
import { DELIVERY_DAYS } from "@/lib/delivery-days";
import { haversineKm } from "@/lib/distance";
import { weightedRating } from "@/lib/rating-gate";
import { producerInBounds, producerPoints } from "@/lib/producer-points";
import { useMountMoment } from "@/lib/use-client-store";

/**
 * Pure client-side ordering for the /map card list — the sort dropdown's
 * first real consumer (the select previously wrote `sortBy` state that
 * nothing read). Returns a NEW array; never mutates the input.
 *
 *   - "nearest": haversine ASC to userLoc; producers without coords last.
 *     Callers must only offer this mode when userLoc exists (the option is
 *     disabled without GPS); with a null userLoc it degrades to feed order.
 *   - "rating":  weightedRating DESC (Bayesian, MEH-2617), tiebreak
 *     reviews_count DESC; unreviewed / null-rating producers last.
 *   - "newest":  the feed's original index order. `created_at` is NOT in the
 *     serialized list payload (ProducerListOut, schemas/schemas.py:702) and
 *     the Zod ProducerDetailSchema would strip it anyway — but GET /producers's
 *     default order IS created_at DESC (producer_listing.py:127), so feed
 *     order == newest-first. (The id-desc alternative is meaningless on
 *     UUID4 ids.) Caveat: after a geo re-query ("חפשו באזור זה") the feed
 *     arrives distance-ordered, and "newest" then reflects that order.
 */
export function sortProducers(list, sortBy, userLoc) {
  if (!Array.isArray(list) || list.length < 2) return list ?? [];
  if (sortBy === "nearest" && userLoc) {
    // MEH-1938 chunk 3: distance to the CLOSEST point via producerPoints()
    // instead of Producer.lat/lng directly (mirrors ProducerCard.jsx /
    // the backend's haversine_min_km COALESCE).
    const dist = (p) => {
      const pts = producerPoints(p);
      return pts.length > 0
        ? Math.min(...pts.map((pt) => haversineKm(userLoc.lat, userLoc.lng, pt.lat, pt.lng)))
        : Infinity;
    };
    return [...list].sort((a, b) => dist(a) - dist(b));
  }
  if (sortBy === "rating") {
    // MEH-2617: same order as the backend's ?sort=rating — unreviewed (no
    // average, or zero reviews) last, then the Bayesian score, then
    // reviews_count. One 5.0 review no longer outranks a 4.8 from twelve.
    const unrated = (p) => p.avg_rating == null || !(Number(p.reviews_count) >= 1);
    return [...list].sort((a, b) => {
      const aNull = unrated(a);
      const bNull = unrated(b);
      if (aNull !== bNull) return aNull ? 1 : -1;
      return (
        weightedRating(b) - weightedRating(a) ||
        (b.reviews_count ?? 0) - (a.reviews_count ?? 0)
      );
    });
  }
  // "newest" (and any unknown key): feed order — see docblock.
  return list;
}

/** MEH-2049: whether a category chip key has a row in this catalog. */
const inCatalogOf = (categories) => (k) =>
  resolveCategoryId(CATEGORY_CHIPS.find((c) => c.key === k), categories) != null;

/**
 * Owns all filter / selection state for the /map page and the derived
 * filtered/visible producer lists. Verbatim extraction from
 * MapClient.jsx:41-78, :232-296, :458-500, :503-524.
 *
 * Shape of the state machine (preserved from source):
 *   - `chipState.categoryKeys` ⊆ CATEGORY_CHIPS keys (MEH-1465 multi-select OR;
 *     `[]` = "all"/nothing selected — the reset sentinel)
 *   - `chipState.<attribute keys>` — independent toggles, one per axis whose
 *     `surfaces` includes "map" (lib/filter-taxonomy.js). Named individually
 *     here until MEH-2131: the list said `organic / has_delivery / verified /
 *     grass_fed`, which had been wrong since MEH-1259 removed `organic` and
 *     omitted every diet axis added after it. A docblock enumerating a derived
 *     set is a fourth copy of it, so this one describes the rule instead.
 *   - `cityFilter` is the city-search input (text)
 *   - `committedBounds` is the bounds the LIST is filtered by — set
 *     either by chip changes (cleared) or by the "search this area"
 *     button (set, via useMapSync.handleSearchThisArea)
 *   - `activeCategoryNames === null` means "all enabled" (legend default).
 *     MEH-3076: it holds GROUP keys (meat, produce, …), one per legend row —
 *     the name is kept so MapPane's props did not churn.
 *
 * Cross-hook dependencies are passed in:
 *   - `loadProducers` from useProducersFeed
 *   - `userCity` / `setUserCity` / `setShowCityPicker` from useFirstVisitHints
 *
 * The selection state (selectedProducer / activeProducerId / hoveredProducerId)
 * lives here because chip changes need to clear them in onCategoryChipClick
 * etc; useMapSync also writes them, but reads/writes are purely setter calls
 * passed across the hook boundary.
 */
export function useMapFilters({
  allProducers,
  categories,
  loadProducers,
  userCity,
  setUserCity,
  setShowCityPicker,
  // MEH-2170: the one-time mount catalog from useProducersFeed. null = not
  // loaded yet, and then no toggle is hidden.
  catalogSnapshot = null,
  // true while that mount fetch is in flight — gated chips wait for it
  // rather than render and vanish (see map-chips.js).
  snapshotPending = false,
  // MEH-4109: the server's counts for the count-gated chips; they decide
  // those chips while the mount fetch is in flight. null = no server answer.
  pendingCounts = null,
}) {
  const [cityFilter, setCityText] = useState("");
  // MEH-2049: the city the URL carries — the COMMITTED one, not the field's
  // live text. A keystroke is not a filter: «תל» on the way to «תל אביב-יפו»
  // must not become a link, nor a reload that applies a half-typed city.
  // Committed = CitySearch says the value is a known city (its onChange's
  // second argument, `{ known }`), or code set it (URL hydration, the city
  // picker, a reset — callers that pass no second argument), or the visitor
  // submitted the search (handleCityFilter, which also fetches with it).
  const [urlCity, setUrlCity] = useState("");
  const [discovery, setDiscovery] = useState(() => readDiscoveryScope(null, { nearby: true }));
  // Same signature as the state setter it replaces (MapClient passes it to
  // CitySearch's onChange and calls it with one argument). Plain values only.
  const setCityFilter = useCallback((value, meta) => {
    setCityText(value);
    if (meta === undefined || meta?.known === true) setUrlCity(value);
  }, []);
  const [committedBounds, setCommittedBounds] = useState(null);
  const [activeProducerId, setActiveProducerId] = useState(null);
  const [hoveredProducerId, setHoveredProducerId] = useState(null);
  const [mapMoved, setMapMoved] = useState(false);
  const [selectedProducer, setSelectedProducer] = useState(null);
  const [activeCategoryNames, setActiveCategoryNames] = useState(null);

  // MEH-30 follow-up: when the bottom sheet is open, mark the body so
  // CSS can hide the CookieBanner (which otherwise peeks below the
  // sheet's bottom edge — see globals.css `.sheet-open` rule).
  // Co-located with selectedProducer ownership; was MapClient.jsx:185-193.
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (selectedProducer) {
      document.body.classList.add("sheet-open");
    } else {
      document.body.classList.remove("sheet-open");
    }
    return () => document.body.classList.remove("sheet-open");
  }, [selectedProducer]);

  // MEH-14: chip state per the new spec. MEH-1465: categoryKeys is a
  // multi-select OR array (`[]` = "all"/nothing selected); the attribute
  // toggles are independent of it.
  //
  // MEH-1075 completed this to "all TOGGLE_CHIPS keys" by hand, and by MEH-2131
  // the hand-written copy had drifted three ways: it still carried `organic`
  // (the chip and its backend filter were removed in MEH-1259), and it was
  // MISSING `vegetarian` (MEH-1438) and `no_added_sugar` (MEH-1934). Those two
  // worked only through `!undefined` toggling — the exact defect MEH-1075 wrote
  // this literal to fix, reintroduced by the next two axes to land.
  //
  // MEH-2131: derived from the taxonomy instead, so it cannot drift again and
  // `open_for_orders_now` arrives without a fourth hand edit. Behaviour is
  // unchanged for the two missing keys (`undefined` and `false` are both falsy
  // to `chipStateToParams`) and for the dead one (nothing reads `organic`).
  // `categoryKeys` stays explicit — it is not an attribute axis.
  const [chipState, setChipState] = useState(
    /** @returns {{ categoryKeys: string[], has_delivery?: boolean, pickup_points?: boolean } & Record<string, unknown>} */
    () => ({
    categoryKeys: [],
    ...defaultsForKeys(TOGGLE_CHIPS.map((c) => c.key)),
    }),
  );
  const urlHydrated = useRef(false);
  // MEH-2049: the catalog-arrival effect's two flags (see that effect).
  const skipCatalogOnce = useRef(false);
  const catalogApplied = useRef(false);

  // MEH-2598: mirror the attribute chips into the URL so a refresh, the back
  // button, a shared link and the «הצגה ברשימה»-style hops all keep them. The
  // shallow History API, not router.replace — the MEH-1293 reason (a router
  // navigation re-runs the server page and its SSR fetch on every toggle).
  // Other params on the URL (utm_*, …) are kept; only axis params are rewritten.
  //
  // First run: READ instead of write — a filter set on the list
  // (lib/filter-url) arrives switched on. Done after mount rather than in the
  // initial state so the server render and hydration agree and /map stays a
  // static route; useProducersFeed reads the same URL for its first fetch.
  //
  // MEH-2049: + the category selection and the committed city (urlCity), through
  // the same lib/filter-url reader/writer pair (one owner for the param names).
  // Bounds and camera stay out of the URL. Invalid values are dropped by the
  // reader, and the run after hydration rewrites the URL without them.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!urlHydrated.current) {
      urlHydrated.current = true;
      const query = new URLSearchParams(window.location.search);
      const found = chipsFromQuery(query, TOGGLE_CHIPS.map((c) => c.key));
      const { categoryKeys, city } = mapFiltersFromQuery(query);
      const scope = readDiscoveryScope(query, { nearby: true });
      if (categoryKeys.length > 0) found.categoryKeys = categoryKeys;
      // The documented two-pass for a value only the browser has (react.dev,
      // «Displaying different content on the server and the client»): the
      // URL is read after hydration so /map stays static and the first client
      // render equals the server's. It seeds state the visitor then changes,
      // so it cannot be a store read.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- post-hydration URL seed (MEH-2049), see above
      if (city) setCityFilter(city);
      if (scope.city || scope.text || scope.orderDate || scope.categoryIds.length) {
        setDiscovery({ ...scope, intent: query.get("city_intent") === "delivery" ? "delivery" : "" });
      }
      if (Object.keys(found).length > 0) setChipState((prev) => ({ ...prev, ...found }));
      if (Object.keys(found).length > 0 || scope.city || scope.text || scope.orderDate || scope.categoryIds.length) {
        // The catalog effect below runs in this same commit, before these
        // updates land — it must wait for the next one to see them.
        skipCatalogOnce.current = true;
        return;
      }
    }
    const url = new URL(window.location.href);
    // homeParamFor: home's `?delivery=1` alias is read on arrival, then
    // rewritten to the one spelling so the URL never says it twice.
    for (const c of TOGGLE_CHIPS) {
      url.searchParams.delete(c.key);
      url.searchParams.delete(homeParamFor(c.key));
    }
    for (const c of TOGGLE_CHIPS) if (chipState[c.key]) url.searchParams.set(c.key, "1");
    writeMapFilters(url.searchParams, { categoryKeys: chipState.categoryKeys, city: urlCity });
    writeDiscoveryScope(url.searchParams, {
      ...discovery, city: urlCity, explicitDelivery: discovery.intent === "delivery",
      intent: chipState.has_delivery || discovery.intent === "delivery" ? "delivery" : "nearby",
    }, { map: true });
    const next = `${url.pathname}${url.search}${url.hash}`;
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (next === current) return;
    // MEH-2049: Safari throws (SecurityError) once a page passes its
    // replaceState rate limit. The URL is a convenience; the filter must not
    // crash over it — the next change writes the URL again.
    try {
      window.history.replaceState(window.history.state, "", next);
    } catch {
      // ignored on purpose, see above
    }
  }, [chipState, urlCity, discovery, setCityFilter]);

  // MEH-14: build the backend params from the current chip state +
  // optional city. `overrides` lets callers swap in the not-yet-committed
  // chip toggle without waiting for React state.
  const buildParams = useCallback(
    (overrideState = chipState, extras = {}, city = urlCity, scope = discovery) => {
      const params = chipStateToParams(overrideState, categories);
      const intent = overrideState.has_delivery || scope.intent === "delivery" ? "delivery" : "nearby";
      return { ...params, ...discoveryApiScope({ ...scope, city, intent }), ...extras };
    },
    [chipState, urlCity, categories, discovery],
  );

  // MEH-1075: the sheet's debounced refetch (below) must never outlive a
  // newer instant fetch — a pending timer firing after e.g. a quick-chip
  // click would clobber the fresher results with stale params. Every
  // instant-fetch handler cancels it first (the pending fetch is always
  // subsumed by the newer full-state fetch). Exported for MapClient's
  // inline onResetAll, which fetches through feed.loadProducers directly.
  const sheetFetchTimer = useRef(null);
  const cancelPendingSheetFetch = useCallback(() => clearTimeout(sheetFetchTimer.current), []);
  useEffect(() => cancelPendingSheetFetch, [cancelPendingSheetFetch]);

  // MEH-2049: when the catalog (/categories) first arrives, a category selection
  // can finally become ids — a URL category, or a chip tapped before then
  // (that tap's own fetch had no ids to send). So:
  //  1. drop keys with no row in THIS catalog. Such a chip is not on screen
  //     (visibleCategoryChips hides it), so a URL that selected it would leave
  //     a filter with no way to switch it off; it adds no id to a fetch anyway.
  //     MEH-4467: done while rendering (React's «adjusting state when a prop
  //     changes»), not from an effect.
  //  2. if a selection remains, load with buildParams of the CURRENT state —
  //     toggles, city and any tap made in between included. The feed's
  //     latest-wins guard drops the older mount loads behind it. This part
  //     talks to the server, so it stays an effect (below), with no setState.
  // The load goes through `loadProducers` like every other handler here.
  // Whenever a selected key has no row in the loaded catalog (a URL key read
  // after hydration, or one selected before the catalog came): converges in
  // one extra render, since the pruned state no longer matches. The catalog
  // is read once per visit (useProducersFeed's mount effect); if it were ever
  // reloaded, a key it dropped would need the load below to run again too.
  const catalogReady = Array.isArray(categories) && categories.length > 0;
  if (catalogReady && !chipState.categoryKeys.every(inCatalogOf(categories))) {
    setChipState((prev) => ({ ...prev, categoryKeys: prev.categoryKeys.filter(inCatalogOf(categories)) }));
  }
  useEffect(() => {
    if (skipCatalogOnce.current) {
      skipCatalogOnce.current = false;
      return;
    }
    if (catalogApplied.current || !catalogReady) return;
    catalogApplied.current = true;
    const keys = chipState.categoryKeys.filter(inCatalogOf(categories));
    if (keys.length === 0) return;
    // A pending debounced sheet fetch was built without ids; this one covers it.
    cancelPendingSheetFetch();
    loadProducers(buildParams({ ...chipState, categoryKeys: keys }));
    // The refs above make this do its work once; `loadProducers` comes from
    // the feed hook and may be new on a render, which only re-checks them.
  }, [categories, catalogReady, chipState, cityFilter, buildParams, cancelPendingSheetFetch, loadProducers]);

  const onCategoryChipClick = (key) => {
    cancelPendingSheetFetch();
    // MEH-1465: multi-select OR. "all" clears the whole set; re-tapping a
    // selected category removes it; any other category is added to the union.
    let categoryKeys;
    if (key === "all") categoryKeys = [];
    else if (chipState.categoryKeys.includes(key))
      categoryKeys = chipState.categoryKeys.filter((k) => k !== key);
    else categoryKeys = [...chipState.categoryKeys, key];
    const next = { ...chipState, categoryKeys };
    setChipState(next);
    const scope = { ...discovery, categoryIds: [] };
    setDiscovery(scope);
    loadProducers(buildParams(next, {}, urlCity, scope));
    setCommittedBounds(null);
    setMapMoved(false);
    setSelectedProducer(null);
    setActiveProducerId(null);
  };

  // MEH-2046 (Option C — non-blocking). The משלוח chip used to return EARLY
  // here: no state change, no fetch, chip visibly dead until a city was picked.
  // On /map that was its primary flow, so the chip's own `?has_delivery=true`
  // never reached the API — and, because the modal then sent `delivery_city`,
  // the parameter was discarded by the service ladder anyway.
  // Now the toggle always applies first and the modal is offered AFTER, as an
  // optional refinement. Dismissing it (MapClient.jsx `onClose` only clears
  // `showCityPicker`) therefore leaves the chip ON and unscoped — "delivers
  // anywhere" — which is a real, useful answer rather than a dead end.
  const applyToggle = (key, { fetch }) => {
    const next = applyAxisToggle(chipState, key); // MEH-4379
    setChipState(next);
    const stopsDelivery = (key === "has_delivery" && !next.has_delivery)
      || (key === "pickup_points" && next.pickup_points);
    const scope = stopsDelivery ? { ...discovery, intent: "", days: [] } : discovery;
    if (stopsDelivery) setDiscovery(scope);
    fetch(next, scope);
    setCommittedBounds(null);
    setMapMoved(false);
    setSelectedProducer(null);
    setActiveProducerId(null);
    if (key === "has_delivery" && next.has_delivery && !userCity) {
      setShowCityPicker(true);
    }
  };

  const onToggleChipClick = (key) => {
    cancelPendingSheetFetch();
    applyToggle(key, { fetch: (next, scope) => loadProducers(buildParams(next, {}, urlCity, scope)) });
  };

  // MEH-1075: sheet-originated toggles — chipState updates IMMEDIATELY (one
  // shared state; the quick chips sync live) but the refetch is debounced so
  // ticking several chips in the open sheet fires one request, not one per
  // click. Quick-chip clicks outside the sheet keep the instant fetch above.
  // MEH-2046: both entry points now share `applyToggle`, so the Option C
  // behaviour cannot drift between the chip row and the sheet — the previous
  // shape duplicated the guard in two places and relied on both being edited
  // together. Only the fetch differs: instant here, debounced there.
  const SHEET_FETCH_DEBOUNCE_MS = 300;

  const onSheetToggleChip = (key) => {
    applyToggle(key, {
      fetch: (next, scope) => {
        clearTimeout(sheetFetchTimer.current);
        sheetFetchTimer.current = setTimeout(
          () => loadProducers(buildParams(next, {}, urlCity, scope)),
          SHEET_FETCH_DEBOUNCE_MS,
        );
      },
    });
  };

  // MEH-1075: "ניקוי הכל" inside FilterSheet — resets the 7 toggles only.
  // categoryKeys + cityFilter survive (the tag strip's clear-all,
  // resetAllFilters below, still resets everything). Single action → the
  // fetch is instant, and any pending debounced sheet fetch is superseded.
  const clearSheetFilters = (preserveArea = false) => {
    cancelPendingSheetFetch();
    // MEH-2131 follow-up: derived, for the same reason the chipState default
    // above is. This was the file's SECOND hand-written key list and it had
    // drifted the same way — it still cleared the long-removed `organic`
    // (MEH-1259) and did NOT clear `vegetarian` (MEH-1438) or `no_added_sugar`
    // (MEH-1934), so "ניקוי הכל" in /map's FilterSheet left those two toggles
    // standing while clearing everything around them. Adding
    // `open_for_orders_now` to it by hand would have made a fourth omission
    // inevitable; deriving fixes all three and cannot drift again.
    //
    // `categoryKeys` is deliberately untouched: MEH-1368's tag-strip rule keeps
    // a category SELECTION out of this control — its exit affordance is the
    // "כל" chip, and `resetAllFilters` is what clears both dimensions.
    const next = { ...chipState, ...defaultsForKeys(TOGGLE_CHIPS.map((c) => c.key)),
      ...(preserveArea ? { has_delivery: chipState.has_delivery, pickup_points: chipState.pickup_points } : {}) };
    setChipState(next);
    const scope = preserveArea ? { ...discovery, orderDate: "" } : { ...discovery, intent: "", days: [], orderDate: "" };
    setDiscovery(scope);
    loadProducers(buildParams(next, {}, urlCity, scope));
    setCommittedBounds(null);
    setMapMoved(false);
    setSelectedProducer(null);
    setActiveProducerId(null);
  };

  const handleCityPickerSelect = (city) => {
    cancelPendingSheetFetch();
    setUserCity(city);
    setShowCityPicker(false);
    setCityFilter(city);
    const next = { ...chipState, has_delivery: true };
    setChipState(next);
    loadProducers(buildParams(next, {}, city));
    setCommittedBounds(null);
    setMapMoved(false);
  };

  const resetAllFilters = () => {
    cancelPendingSheetFetch();
    // MEH-2131 follow-up: the THIRD hand-written key list in this file, found
    // by grepping for it after the CI reviewer named the second — a finding is
    // a sample, not an inventory.
    //
    // Its omissions bite harder than clearSheetFilters' did, because this one
    // REPLACES chipState instead of spreading it: any key missing here does not
    // merely survive the reset, it becomes `undefined`. That is precisely the
    // `!undefined` toggling state MEH-1075 wrote these literals to eliminate,
    // reintroduced for `vegetarian` (MEH-1438), `no_added_sugar` (MEH-1934) and
    // — before this fix — `open_for_orders_now`.
    //
    // Same shape as the default and the sheet-clear above, so the same
    // derivation. `categoryKeys: []` stays explicit: it is not an attribute
    // axis, and unlike clearSheetFilters this control DOES clear it.
    const next = {
      categoryKeys: [],
      ...defaultsForKeys(TOGGLE_CHIPS.map((c) => c.key)),
    };
    setChipState(next);
    const scope = { ...readDiscoveryScope(null), intent: discovery.intent };
    setDiscovery(scope);
    loadProducers(buildParams(next, {}, urlCity, scope));
    setCommittedBounds(null);
    setMapMoved(false);
    setSelectedProducer(null);
    setActiveProducerId(null);
  };

  const handleCityFilter = (submittedCity = cityFilter) => {
    cancelPendingSheetFetch();
    // CitySearch emits the selected option and submits in one event. Read the
    // submitted value rather than the render's previous draft.
    setCityText(submittedCity);
    setUrlCity(submittedCity);
    const scope = submittedCity ? discovery : { ...discovery, intent: "", days: [] };
    if (!submittedCity) setDiscovery(scope);
    loadProducers(buildParams(undefined, {}, submittedCity, scope));
    // When the user changes city, clear any committed bounds filter so
    // the grid shows ALL matches for the new city — not a stale viewport
    // from the previous city.
    setCommittedBounds(null);
    setMapMoved(false);
  };

  const updateDiscovery = (changes, reset = false) => {
    cancelPendingSheetFetch();
    const scope = { ...discovery, ...changes };
    setDiscovery(scope);
    if (reset) loadProducers();
    else loadProducers(buildParams(undefined, {}, urlCity, scope));
    setCommittedBounds(null);
    setMapMoved(false);
    setSelectedProducer(null);
    setActiveProducerId(null);
  };

  const handleFulfillmentChange = (mode) => {
    cancelPendingSheetFetch();
    const next = { ...chipState, ...discoveryFulfillmentChips(mode) };
    const scope = { ...discovery, intent: next.has_delivery ? "delivery" : "", days: next.has_delivery ? discovery.days : [] };
    setChipState(next);
    setDiscovery(scope);
    loadProducers(buildParams(next, {}, urlCity, scope));
    setCommittedBounds(null);
    setMapMoved(false);
    setSelectedProducer(null);
    setActiveProducerId(null);
  };

  const selectDeliveryDay = (day) => {
    if (!urlCity || !DELIVERY_DAYS.includes(day)) return;
    const days = discovery.days.includes(day) ? discovery.days.filter((d) => d !== day) : [...discovery.days, day];
    updateDiscovery({ days, orderDate: "", intent: "delivery" });
  };

  // docs/archive/MAP_IMPROVEMENTS.md #8 — toggle one legend row.
  // MEH-3076: a row is a GROUP (`name` is its key); before, rows were 8
  // category names, 2 of them stale, so a vegetable or soap business matched
  // no row and vanished whenever any row was switched off.
  const toggleCategory = (name) => {
    setActiveCategoryNames((prev) => {
      if (prev === null) {
        // start from "all active" and deselect this one
        return CATEGORY_LEGEND.map((c) => c.key).filter((n) => n !== name);
      }
      if (prev.includes(name)) {
        const next = prev.filter((n) => n !== name);
        return next.length === 0 ? null : next;
      }
      return [...prev, name];
    });
  };

  const isCategoryActive = (name) =>
    activeCategoryNames === null || activeCategoryNames.includes(name);

  // Apply category + bounds filters to the full list
  const filteredByCategory = useMemo(() => {
    if (activeCategoryNames === null) return allProducers;
    const set = new Set(activeCategoryNames);
    return allProducers.filter((p) => {
      const group = groupOf(p.categories?.[0]);
      return group && set.has(group);
    });
  }, [allProducers, activeCategoryNames]);

  // MEH-3054: the «איסוף עצמי» chip expands every business's pickup points on
  // the map (mapPinPoints); the list filter below tests the same pins.
  const showAllPickupPoints = !!chipState.pickup_points;
  // MEH-3824: the offer switches that are on — the pins of matching
  // businesses carry that switch's mark while it is on (lib/map-offer-marks).
  const offerMarks = useMemo(() => activeOfferMarks(chipState), [chipState]);

  // Bug #14 fix: filter the grid by `committedBounds`, NOT the live
  // `mapBounds`, so panning doesn't continuously reshuffle the list.
  // When `committedBounds` is null (initial state or after a reset) we
  // show everything.
  const visibleProducers = useMemo(() => {
    if (!committedBounds) return filteredByCategory;
    // MEH-1670: was a direct Producer.lat/lng comparison, which dropped a
    // delivery-only business (coords NULL, MEH-1402) out of the list while its
    // pickup pin sat on screen. producerInBounds derives points the same way the
    // marker layer does, so map and list agree by construction.
    return filteredByCategory.filter((p) =>
      producerInBounds(p, committedBounds, { pins: true, expanded: showAllPickupPoints }),
    );
  }, [filteredByCategory, committedBounds, showAllPickupPoints]);

  // MEH-722: per-category producer counts for the CURRENT viewport, computed
  // PRE category filter (from allProducers ∩ committedBounds, NOT visibleProducers
  // which is already category-filtered). Lets the legend disable a category with
  // 0 businesses in view. committedBounds null (initial / post-reset) → count the
  // whole country. Recomputes on pan via committedBounds change.
  const viewportCategoryCounts = useMemo(() => {
    const inView = !committedBounds
      ? allProducers
      // MEH-1670: same derivation as the list above — otherwise a chip could
      // read 0 while its card is visible in the list.
      : allProducers.filter((p) =>
          producerInBounds(p, committedBounds, { pins: true, expanded: showAllPickupPoints }),
        );
    const counts = {};
    for (const p of inView) {
      // MEH-3076: counted per legend row, i.e. per group.
      const group = groupOf(p.categories?.[0]);
      if (group) counts[group] = (counts[group] ?? 0) + 1;
    }
    return counts;
  }, [allProducers, committedBounds, showAllPickupPoints]);

  // Category chips visible in the current DB (hidden if no matching category loaded yet)
  const visibleCategoryChips = useMemo(
    () =>
      categories.length > 0
        ? withResolvedIcons(
            CATEGORY_CHIPS.filter(
              (c) => c.key === "all" || resolveCategoryId(c, categories) != null,
            ),
            categories,
            CATEGORY_STYLES,
          )
        : CATEGORY_CHIPS,
    [categories],
  );

  // Active filters — each tag carries the key needed to remove it.
  // MEH-1368 / MEH-1181-A tag-strip rule: removable tags represent ATTRIBUTES
  // ONLY. A category selection is shown by its chip ring in the category row,
  // never mirrored as a removable tag — its exit affordance is the "כל" chip.
  // ("נקו הכל" → resetAllFilters still clears BOTH categories and attributes.)
  // MEH-2425: the promoted service chips (SERVICE_CHIP_KEYS) are skipped too —
  // they show their own on/off state one row up, so a "× משלוח" tag under a lit
  // משלוח chip was the same filter twice (Sapir's screenshot, 27/10). Tags are
  // only for filters whose state is otherwise hidden inside FilterSheet.
  const activeFilterTags = useMemo(() => {
    const tags = [];
    TOGGLE_CHIPS.forEach((c) => {
      if (SERVICE_CHIP_KEYS.includes(c.key)) return;
      // MEH-2748: no label here — FilterChipsBar attaches it via useChipCopy().
      if (chipState[c.key]) tags.push({ kind: "toggle", key: c.key });
    });
    return tags;
  }, [chipState]);

  // MEH-1368: count of ALL active attribute toggles. MEH-2505: the
  // "סינון · N" button count now reads activeFilterTags.length (sheet-only
  // tags, so a lit service chip is not counted twice); this count only feeds
  // hasActiveFilters below.
  const activeAttributeCount = useMemo(
    () => TOGGLE_CHIPS.filter((c) => chipState[c.key]).length,
    [chipState],
  );

  // MEH-2425: any filter at all — a category or an attribute. Lets an empty
  // result say "the filters did this" (and offer to clear them) instead of
  // reading as an empty area.
  // The desktop legend's category toggles (activeCategoryNames) and the city
  // search narrow the list too, so they count — resetEverything clears both.
  // MEH-2639: the city is split out. A city that returns nothing is a
  // different event from a chip combination that returns nothing — "אין בתי
  // עסק בבנימינה" is an answer worth giving, and offering to "clear the
  // filter" there would be offering to un-ask the question. Everything EXCEPT
  // the city:
  const hasNonCityFilters =
    activeAttributeCount > 0 ||
    chipState.categoryKeys.length > 0 ||
    activeCategoryNames !== null ||
    Boolean(discovery.text || discovery.orderDate || discovery.days.length || discovery.categoryIds.length);

  const hasActiveFilters = hasNonCityFilters || urlCity.trim() !== "";

  // MEH-2170: which toggle chips FilterSheet offers. Derived from the mount
  // snapshot + the active state only — NOT from allProducers, which reloads
  // with the chip params after every toggle (circular) and is replaced by a
  // viewport-bounded list after «חפשי באזור זה» (frame-dependent).
  //
  // MEH-2767: + the open-now gate, which needs a clock. Same discipline as
  // home and /producers: null until mounted, so the gate's answer cannot
  // differ between the server and the first client render.
  // MEH-4467: read once on mount as a store, not set from an effect.
  const openNowClock = useMountMoment();
  const visibleToggleChips = useMemo(
    () =>
      visibleMapToggleChips({
        catalogSnapshot,
        chipState,
        snapshotPending,
        now: openNowClock,
        pendingCounts,
      }),
    [catalogSnapshot, chipState, snapshotPending, openNowClock, pendingCounts],
  );

  return {
    // state
    chipState,
    discovery,
    updateDiscovery,
    selectDeliveryDay,
    showAllPickupPoints,
    offerMarks, // MEH-3824
    setChipState,
    visibleToggleChips,
    urlCity,
    cityFilter,
    setCityFilter,
    activeCategoryNames,
    setActiveCategoryNames,
    committedBounds,
    setCommittedBounds,
    mapMoved,
    setMapMoved,
    selectedProducer,
    setSelectedProducer,
    activeProducerId,
    setActiveProducerId,
    hoveredProducerId,
    setHoveredProducerId,
    // handlers
    buildParams,
    onCategoryChipClick,
    onToggleChipClick,
    onSheetToggleChip,
    clearSheetFilters,
    handleFulfillmentChange,
    cancelPendingSheetFetch,
    handleCityPickerSelect,
    resetAllFilters,
    hasActiveFilters,
    handleCityFilter,
    hasNonCityFilters,
    toggleCategory,
    isCategoryActive,
    // derived
    filteredByCategory,
    visibleProducers,
    viewportCategoryCounts,
    visibleCategoryChips,
    activeFilterTags,
    activeAttributeCount,
  };
}
