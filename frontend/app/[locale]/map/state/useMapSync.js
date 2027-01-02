// @ts-check
import { SCREEN } from "@/lib/screen-widths";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";

import { showToast } from "@/lib/toast";
import { GeoSearchSchema, GEO_SEARCH_ERROR_KEYS } from "@/lib/schemas";
import { boundsToCenterRadius } from "@/lib/map-chips";
import { PEEK } from "@/components/MapBottomSheet";
import { trackEvent } from "@/lib/analytics";
import { scrollBehavior } from "@/lib/reduced-motion";

/**
 * The VISIBLE card wrapper of a business (MEH-1010): the list renders twice and
 * offsetParent is null inside the display:none shell. Prunes nodes that left.
 * @param {Map<any, Set<HTMLElement>>} cards
 * @param {any} id
 */
function visibleCard(cards, id) {
  let el = null;
  for (const n of cards.get(id) ?? []) {
    if (!n.isConnected) cards.get(id)?.delete(n);
    else if (n.offsetParent !== null) el = n;
  }
  return el;
}

/**
 * Map ↔ list synchronization for /map. Owns Leaflet refs, marker /
 * card click+hover handlers, and the "search this area" geo-fetch.
 *
 * ============================================================
 * CRITICAL — DO NOT REWORK WITHOUT READING ALL OF THIS COMMENT.
 * ============================================================
 * `mapPane` renders in TWO places in MapClient.jsx — once inside the
 * desktop split-pane layout (`hidden lg:grid`) and once inside the
 * mobile bottom-sheet shell (`lg:hidden`). Each render mounts its own
 * `<MapComponent/>`, which Leaflet treats as a separate map instance.
 * The HIDDEN container (display:none, 0×0 px) produces degenerate
 * bounds where ne.lat === sw.lat — calling getBounds() on it gives
 * back garbage that survives Zod's number-validity check but fails
 * the radius_km > 0 invariant downstream.
 *
 * `registerMapApi` below disambiguates by container size: it skips
 * any registration whose container is 0×0, so `mapApiRef` always
 * points at the map the user can actually SEE. The same logic
 * underlies `mapRef.current = api.getMap()`. A second guard
 * (`boundsAreValid`) inside `handleSearchThisArea` re-checks at
 * click time and falls back to the React-state `mapBounds` (which
 * is only updated by real moveend events on the visible map) when
 * the live getBounds() call still returns degenerate values. Both
 * guards must remain — removing either silently breaks the search
 * button on whichever pane is hidden at click time.
 *
 * Source: this is the verbatim move of MapClient.jsx:104-127
 * (refs + registerMapApi) and :371-428 (handleSearchThisArea
 * including the boundsAreValid guard at :386-393). The eslint-
 * disable comment + deps array on the useCallback travel verbatim;
 * the deps `[mapBounds, chipState, categories, cityFilter]` match
 * the source — see REFACTOR_PLAN.md §File 1 risk-d for the
 * stale-closure analysis that justifies the suppression.
 * ============================================================
 *
 * MEH-58 Phase 4: card→marker hover sync uses a debounce so fast
 * list scrolling doesn't thrash marker icons. Magic-number 400 from
 * MapClient.jsx:339 extracted here as a named constant per smell #7.
 */
const HOVER_DEBOUNCE_MS = 400;

/** As long as an early tap is kept (lib/prehydration-tap-inline.js MAX_WAIT_MS). */
const ASKED_KEPT_MS = 5_000;

export function useMapSync({
  // from useMapFilters
  chipState,
  cityFilter,
  buildParams,
  setActiveProducerId,
  setSelectedProducer,
  setHoveredProducerId,
  setMapMoved,
  setCommittedBounds,
  // from useProducersFeed
  categories,
  loadArea,
  // from useFirstVisitHints
  setSheetSnap,
}) {
  const t = useTranslations();
  const mapApiRef = useRef(null);
  const askedBeforeMap = useRef(/** @type {{ run: (api: any) => void, at: number } | null} */ (null));
  // Direct ref to the Leaflet map instance. Both desktop + mobile MapComponents
  // set this via the `mapRef` prop, but the VISIBLE map always wins because the
  // hidden container (display:none, 0×0) produces degenerate bounds — we validate
  // below before using them.
  const mapRef = useRef(null);
  // MEH-1010: producer.id → Set of card wrapper DOM nodes. The card list
  // renders twice (desktop sidebar + mobile sheet) — a single-node map let
  // the mobile mount overwrite the desktop node, so desktop marker-click
  // scrollIntoView hit a display:none element and no-oped. Registration in
  // MapCardList.jsx; the visible node is resolved at click time below.
  const cardRefs = useRef(new Map());
  const hoverTimerRef = useRef(null);
  const [mapBounds, setMapBounds] = useState(null);
  // MEH-1412 (MEH-1388 chunk 3): the location row behind the last-clicked
  // marker, so the selected card can show its label (business name + label).
  // Lives here (not useMapFilters) because the click handler owns it; the card
  // only renders while selectedProducer is set, so a stale value is never shown.
  const [selectedLocation, setSelectedLocation] = useState(null);

  const registerMapApi = useCallback((api) => {
    if (!api) return;
    // `mapPane` renders in BOTH the desktop layout (hidden lg:grid) and the
    // mobile layout (lg:hidden). On desktop the mobile container has zero
    // dimensions (display:none); skip it so mapApiRef always points to the
    // map the user can actually see. On mobile the desktop container is
    // hidden and gets skipped instead.
    const container = api.getContainer?.();
    if (container) {
      const { width, height } = container.getBoundingClientRect();
      if (width === 0 && height === 0) return;
    }
    mapApiRef.current = api;
    // Keep mapRef in sync with the same visible map instance.
    mapRef.current = api.getMap?.() ?? null;
    const asked = askedBeforeMap.current;
    askedBeforeMap.current = null;
    // MapComponent registers just before it creates the Leaflet map, in the same
    // pass of effects, so the request runs right after that pass.
    if (asked && Date.now() - asked.at <= ASKED_KEPT_MS) queueMicrotask(() => asked.run(api));
  }, []);

  // MEH-4467: the page's buttons work before Leaflet has loaded. The last thing
  // asked of the map in that gap runs when the map is there, instead of nothing.
  const withMap = useCallback((/** @type {(api: any) => void} */ run) => {
    if (mapApiRef.current) run(mapApiRef.current);
    else askedBeforeMap.current = { run, at: Date.now() };
  }, []);
  // A later tap, anywhere, means the visitor moved on: forget the request.
  // Capture runs before the tapped button's own handler, which may ask again.
  useEffect(() => {
    const forget = () => { askedBeforeMap.current = null; };
    document.addEventListener("click", forget, true);
    return () => document.removeEventListener("click", forget, true);
  }, []);

  const handleBoundsChange = useCallback((bounds) => {
    setMapBounds(bounds);
  }, []);

  // Card click → select + pin-sync + fly map to producer (NO page scroll).
  //
  // MEH-1663: this guard used to be `if (!producer?.lat || !producer?.lng) return;`
  // — a Producer-level coordinate check standing in front of a selection that does
  // not need coordinates at all. Since MEH-1412 chunk 3 a business is pinned from
  // its `locations[]` rows, so a delivery-only business with a pickup point
  // (has_physical_location=False, Producer.lat/lng NULL — MEH-1402's reversal, seeded
  // as `demo-delivery-pickup`) has a visible pin while failing this test. The return
  // fired BEFORE setActiveProducerId, so the card did not merely fail to fly: it never
  // became active, which also disarmed the MEH-1243 Direction-B second-tap navigation.
  // A fully dead card, on every real delivery-only-with-pickup business.
  //
  // DO NOT resolve coordinates here — `focusProducer` (MapComponent.jsx:461-483) is the
  // single resolver: it reads the business's actual rendered markers via usablePoints()
  // (Zod-checked, MEH-1611), which are built from locations[] rows ONLY — MEH-1938
  // chunk 5a deleted the Producer.lat/lng fallback here and the matching COALESCE in
  // the backend's haversine_min_km. It already frames >= 2 points (fitBounds + FIT_MAX_ZOOM),
  // already keeps the single-point flyTo, already no-ops on zero usable points, and
  // already sets programmaticMoveRef first so the "חפשי באזור זה" banner stays down
  // (MEH-78). A second resolver here would be the two-parallel-mechanisms smell
  // (.claude/rules/workflow.md §Smell #1) and would drift the moment either side changed.
  // The only precondition selection genuinely has is an id to select.
  const handleCardClick = useCallback((producer) => {
    if (!producer?.id) return;
    // The pick, its effects included, before the camera: on a phone MapClient
    // starts listening for the flight then, and lifts the pin clear of the
    // sheet when it ends. A flight that began first would go unheard.
    flushSync(() => {
      setActiveProducerId(producer.id);
      setSelectedProducer(producer);
      // MEH-1412: a sidebar-card selection is not location-specific — clear any
      // label left over from a previous marker click so the card never shows the
      // wrong point's label (e.g. tap producer A's pickup pin, then B's card).
      setSelectedLocation(null);
    });
    // MEH-1298: removed the legacy `#map-container` scrollIntoView — a
    // stacked-layout page-scroll that moved the list under the pointer between
    // the two taps of the MEH-1243 Direction-B select→navigate gesture, so the
    // second tap landed on a different card. It is a no-op on today's
    // full-screen /map (no page scroll), but keeping it risks the bug if the
    // layout ever becomes scrollable. Selection + pin-sync + focusProducer stay.
    mapApiRef.current?.focusProducer(producer.id);
    // On a computer the pick opens the actions under the card, which for the
    // last card in view is below the fold. `nearest` moves the list only then,
    // and only after a double click's second tap would have landed (MEH-1298).
    if (window.innerWidth >= SCREEN.lg) {
      setTimeout(() => visibleCard(cardRefs.current, producer.id)?.scrollIntoView({ behavior: scrollBehavior(), block: "nearest" }), 500);
    }
  }, [setActiveProducerId, setSelectedProducer]);

  // MEH-58 Phase 2 → MEH-3119: mobile tap marker → sheet PEEK + floating card.
  // Desktop click marker → mini-popup only (handled by MapComponent).
  const handleMarkerClick = useCallback((producer, location = null) => {
    // Drawn before the scroll below measures: a picked card is taller.
    flushSync(() => {
      setActiveProducerId(producer.id);
      setSelectedProducer(producer);
      // MEH-1412: remember which location's marker was clicked so the card can
      // label the point. It is typed nullable for callers that omit it; there is
      // no longer a lat/lng fallback marker to be null FOR (MEH-1938 chunk 5a).
      setSelectedLocation(location);
    });
    const isDesktop = typeof window !== "undefined" && window.innerWidth >= SCREEN.lg;
    // MEH-4094: a pin opened on the map (consent-gated; the device only).
    trackEvent("map_pin_opened", { device: isDesktop ? "desktop" : "phone" });
    if (!isDesktop) {
      // MEH-3119: a marker tap on a phone drops the sheet to PEEK; the picked
      // business shows as ONE card floating over the map (MapClient renders
      // MobileSheetSelectedCard while the sheet is at PEEK). It used to open the
      // sheet to HALF with a pinned card above the list, where the same
      // business appeared twice. Nothing to scroll: the list is collapsed.
      setSheetSnap(PEEK);
      return;
    }
    visibleCard(cardRefs.current, producer.id)?.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
  }, [setActiveProducerId, setSelectedProducer, setSheetSnap]);
  // setSelectedLocation is a stable setState fn — omitted from deps intentionally.

  // MEH-2049: back from a producer page, reopen the business that was
  // selected — card open, pin active — WITHOUT a flyTo: the camera was
  // already restored as the map's first setView. Same state the marker tap
  // sets (sheet to PEEK on a phone, the picked card floating over the map —
  // MEH-3119), minus the move.
  const restoreSelection = useCallback((producer, location = null) => {
    if (!producer?.id) return;
    setActiveProducerId(producer.id);
    setSelectedProducer(producer);
    setSelectedLocation(location);
    const isDesktop = typeof window !== "undefined" && window.innerWidth >= SCREEN.lg;
    if (!isDesktop) setSheetSnap(PEEK); // MEH-3119: the floating card, as after a marker tap
  }, [setActiveProducerId, setSelectedProducer, setSheetSnap]);

  // docs/archive/MAP_IMPROVEMENTS.md #3 — hover sync: map → card
  const handleMarkerHover = useCallback((producerId) => {
    setHoveredProducerId(producerId);
  }, [setHoveredProducerId]);

  // MEH-58 Phase 4: card → marker hover sync with HOVER_DEBOUNCE_MS debounce so
  // fast scrolling through the list doesn't thrash marker icons.
  const handleCardMouseEnter = useCallback((producerId) => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      setHoveredProducerId(producerId);
      mapApiRef.current?.setHoveredProducer(producerId);
    }, HOVER_DEBOUNCE_MS);
  }, [setHoveredProducerId]);
  const handleCardMouseLeave = useCallback(() => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = null;
    setHoveredProducerId(null);
    mapApiRef.current?.setHoveredProducer(null);
  }, [setHoveredProducerId]);

  // docs/archive/MAP_IMPROVEMENTS.md #1 — map moved → show "search this area" button.
  // MEH-1193: the first-visit onboarding hint (and its dismiss-on-pan +
  // session flag) was removed — the map is self-evident (clickable markers +
  // visible list + drag handle), so handleMapMove now only flips the "search
  // this area" affordance.
  const handleMapMove = useCallback(() => {
    setMapMoved(true);
  }, [setMapMoved]);

  const handleMapCanvasClick = useCallback(() => {
    setSelectedProducer(null);
    setActiveProducerId(null);
    setSelectedLocation(null); // MEH-1412: clear the labelled point with the selection.
  }, [setSelectedProducer, setActiveProducerId]);

  // MEH-14 / old bug #14: commit the current viewport AND refetch
  // producers from the backend with lat/lng/radius_km so the list
  // below reflects the area currently on screen. Previously the click
  // only did a local filter, so stale initial data was never refreshed.
  // Now it's true geo-awareness — powered by the existing Haversine
  // SQL on /producers.
  const handleSearchThisArea = useCallback(() => {
    // `mapPane` renders in two places (desktop + mobile CSS slots). Both mount
    // a MapComponent that calls mapRef.current = leafletInstance. The HIDDEN
    // container (display:none, 0×0 px) produces degenerate bounds where
    // north===south and east===west. Detect this and fall back to `mapBounds`
    // (React state), which is only updated by real user-initiated moveend events
    // on the VISIBLE map — so after any pan it holds the correct viewport.
    // Use NE/SW corner accessors (same data as getNorth/etc, but Leaflet's
    // canonical viewport API). A hidden (display:none, 0×0 px) container makes
    // getBounds() collapse to a single point → ne.lat === sw.lat. Detect and
    // fall back to mapBounds (React state), which is set only by real moveend
    // events from the VISIBLE map.
    const rawBounds = mapRef.current?.getBounds();
    const ne = rawBounds?.getNorthEast();
    const sw = rawBounds?.getSouthWest();
    const boundsAreValid =
      ne && sw &&
      !isNaN(ne.lat) && !isNaN(ne.lng) &&
      !isNaN(sw.lat) && !isNaN(sw.lng) &&
      (ne.lat !== sw.lat || ne.lng !== sw.lng);
    const liveBounds = boundsAreValid
      ? { north: ne.lat, south: sw.lat, east: ne.lng, west: sw.lng }
      : mapBounds;

    const centerRadius = boundsToCenterRadius(liveBounds);

    // Zod validates lat/lng/radius_km before the fetch:
    //   - radius_km < 1  → degenerate viewport (NaN/0 from hidden map)
    //   - radius_km > 200 → backend Haversine full-table scan → 500
    // delivery_city excluded: geo-radius = "producers physically here",
    // delivery_city = "producers who deliver to my city" — different questions.
    // MEH-2602: near_city is a city answer too, so it is dropped the same way.
    const { delivery_city: _excluded, near_city: _excludedNear, ...chipParams } = buildParams();
    const geoValidation = GeoSearchSchema.safeParse({
      lat: centerRadius?.lat,
      lng: centerRadius?.lng,
      radius_km: centerRadius?.radius_km,
    });
    if (!geoValidation.success) {
      // Zod v4: issues (not errors). MEH-2765: the schema's message is a key
      // under map.errors; anything else falls back to invalid_search.
      const key = geoValidation.error.issues?.[0]?.message;
      const msg = GEO_SEARCH_ERROR_KEYS.includes(key) ? t(`map.errors.${key}`) : t("map.errors.invalid_search");
      showToast.info(msg);
      return;
    }
    // MEH-1282: /map is a MAP — pins need a physical location. The geo
    // /producers default flipped to include delivery-only producers (for the
    // home "קרוב אליי" flow), so the map's "חפשי באזור זה" fetch must opt back
    // into MEH-213's has_physical_location filter, or delivery-only businesses
    // with stored coords would appear as pins (reopening MEH-213).
    setCommittedBounds(liveBounds);
    setMapMoved(false);

    const params = { ...chipParams, ...geoValidation.data, require_physical: true };
    if (process.env.NODE_ENV !== "production") {
      console.log("[search-this-area] GET /producers", params);
    }
    // MEH-3198: through the feed — latest-wins ticket, schema check, and a
    // failure shows the error + «נסו שוב» (which repeats this query).
    loadArea(params);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the search runs when the map, chips, categories or city change, not when loadArea is redefined
  }, [mapBounds, chipState, categories, cityFilter]);

  return {
    mapApiRef,
    mapRef,
    cardRefs,
    registerMapApi,
    withMap,
    handleBoundsChange,
    handleCardClick,
    handleMarkerClick,
    handleMarkerHover,
    handleCardMouseEnter,
    handleCardMouseLeave,
    handleMapMove,
    handleMapCanvasClick,
    handleSearchThisArea,
    selectedLocation,
    restoreSelection,
  };
}
