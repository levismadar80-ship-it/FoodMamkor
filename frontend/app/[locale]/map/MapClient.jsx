// @ts-check
"use client";

import { acquireScrollLock } from "@/lib/scroll-lock";
import { cloneElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { MapPin, MapPinLine, Rows } from "@phosphor-icons/react";

import DiscoveryEntryRow from "@/components/DiscoveryEntryRow";
import DiscoveryMapLink from "@/components/DiscoveryMapLink";
import DiscoveryLocationFilters from "@/components/DiscoveryLocationFilters";
import { DeliveryDayRow } from "@/components/DeliveryDayRow";
import LocationModal from "@/components/LocationModal";
import HomeFulfillmentChoice from "@/app/[locale]/home/HomeFulfillmentChoice";
import MapBottomSheet, { HALF, PEEK } from "@/components/MapBottomSheet";
import { haversineKm } from "@/lib/distance";
import { defaultsForKeys } from "@/lib/filter-taxonomy";
import { TOGGLE_CHIPS, chipStateToParams } from "@/lib/map-chips";
import { chipsFromQuery, discoveryFulfillmentMode, discoveryListHref, readDiscoveryScope } from "@/lib/filter-url";
import { FILTER_AXES } from "@/lib/filter-taxonomy";
import { readMapSelection, writeMapSelection } from "@/lib/map-view-state";
import { geocodeCity } from "@/lib/places";
import { mapPinPoints, producerPoints } from "@/lib/producer-points";
import { isRatingSortEnabled, mapRatingGateSource } from "@/lib/rating-gate";
import { showToast } from "@/lib/toast";
import { useUserCity } from "@/lib/use-user-city";
import {
  useUserLocationOrigin,
  setUserLocation,
  clearUserLocation,
  SOURCE_CITY,
} from "@/lib/user-location";

import CityPickerModal from "./components/CityPickerModal";
import FilterChipsBar from "./components/FilterChipsBar";
import MapCardList from "./components/MapCardList";
import MapPane from "./components/MapPane";
import MobileSheetSelectedCard from "./components/MobileSheetSelectedCard";
import NearMePill from "./components/NearMePill";
import { useFirstVisitHints } from "./state/useFirstVisitHints";
import { sortProducers, useMapFilters } from "./state/useMapFilters";
import { useMapSync } from "./state/useMapSync";
import { useProducersFeed } from "./state/useProducersFeed";
import { MARKET } from "@/lib/site-region";
import SortSelect from "@/components/ui/SortSelect";
import IconButton from "@/components/ui/IconButton";
import AppliedFilterPill from "@/components/AppliedFilterPill";

const EMPTY_DISCOVERY_SCOPE = readDiscoveryScope(null);

// MEH-970 chunk 2-lite — "קרוב אליי" near-me pill tuning.
// Distance filter runs CLIENT-SIDE over the already-loaded producer set:
// no backend radius param, no extra fetch (staging is sparse — a handful of
// producers, trivial to scan). Empty-near-me fallback view = the MEH-932
// producer-band default ([32.4, 34.95] zoom 8, MapComponent.jsx:297-306) so
// a "no businesses near you" result still shows ALL producers, never a blank.
const NEAR_ME_RADIUS_KM = 25;
// MEH-4443: the market table's /map default (Israel: [32.4, 34.95], zoom 8).
const NEAR_ME_DEFAULT_CENTER = MARKET.map.center;
const NEAR_ME_DEFAULT_ZOOM = MARKET.map.zoom;
// MEH-2843: wait for the bottom sheet (and, since MEH-3119, the picked card
// riding its edge) to settle (--map-sheet-anim is 300ms) before measuring
// whether the tapped marker sits under it.
const MOBILE_PICK_PAN_DELAY_MS = 350;
// MEH-2639: the zoom a city flyTo lands on. Same value handleGpsClick already
// uses for a GPS fix (:~470), so "the map moved to where I said I am" looks
// the same whether the visitor typed a town or allowed location.
const CITY_FLY_ZOOM = 13;

// MEH-1009: SSR/first-paint fallback for the desktop shell's top offset —
// matches the 64px the height calc always hardcoded; corrected by a live
// measurement on mount (see the measurement effect in MapPage).
// MEH-3820: 82, not 64. The floating header ends at 82px (measured 24/11 at
// 320, 360, 375, 390, 430, 1024, 1280 and 1440 wide; 130 at 768, where the
// mobile shell's own measurement corrects it). A 64 guess made the shell 18px
// too tall until the measurement ran after hydration, so the map shrank on a
// slow phone. A real top banner (VerifyBanner) is still caught by the
// measurement below.
const DESKTOP_HEADER_OFFSET_PX = 82;

// MEH-1019: same SSR/first-paint fallback for the MOBILE shell. Corrected by a
// live measurement on mount (mobile mirror of the desktop reservation).
// MEH-3200: 61, not 82. Below md the floating pill and its shell (pt-4 + pb-2)
// are gone: the flat bar is py-2 around the 44px row plus its 1px hairline.
// The 82 guess made the map 21px shorter in the server HTML than after the
// measurement ran (map-banner-controls.spec.ts, MEH-3820).
const MOBILE_HEADER_OFFSET_PX = 61;

// MEH-3820: the mobile filter bar is in flow (a flex column), so the map
// starts under it with no measured padding. The old 174px first-paint guess
// (MEH-933 R2), corrected on mount, moved the map up by ~55px after hydration.

// MEH-945 / MEH-2148: the strip the mobile map wrapper reserves at its bottom
// while the cookie banner shows: the nav clearance, CookieBanner's 8px gap,
// 16px of air, and the banner's live height. Named because two properties
// carry it (paddingBottom and --map-pane-reserve, MEH-2517). MEH-3820: the
// length itself is defined once, as --map-banner-reserve in app/globals.css,
// which also applies it before hydration; this inline copy covers a banner
// re-opened from the footer, and is the same value by construction.
const MOBILE_BANNER_RESERVE = "var(--map-banner-reserve)";

/**
 * /map page shell. Compose-only after MEH-407 PR3 — composes 4 hooks
 * + 6 components + a small set of cross-hook handlers/effects that
 * have to live in the shell to keep the hook composition acyclic.
 *
 * Composition order: hooks → cross-hook handlers/effects → JSX shells.
 * Full split rationale + cycle-break notes in
 * docs/REFACTOR_PLAN.md §File 1 ("Implementation note").
 */
/**
 * @param {{ initialChipGate?: {counts: Record<string, number>, complete: boolean} | null }} props
 *   MEH-4109: the server's counts for the count-gated chips (lib/chip-gate-ssr.js).
 */
export default function MapPage({ initialChipGate = null }) {
  // MEH-473: i18n Wave 3.
  const t = useTranslations();
  // Self-contained hook (zero cross-hook inputs after 11a).
  const hints = useFirstVisitHints();

  // Shell-level state lifted out of useFirstVisitHints to break
  // the cycle described in commit 11a:
  const userCityCtx = useUserCity();
  const [showCityPicker, setShowCityPicker] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  // Sort state for the desktop dropdown — consumed by sortedProducers below
  // (until this batch the select wrote state nothing read). `null` = "auto":
  // nearest when the visitor has a GPS fix, newest otherwise. GPS comes from
  // useUserLocation (localStorage since MEH-2014) — the same source the cards
  // use for their distance labels, so "מרחק" orders by exactly what the user
  // sees.
  const [sortBy, setSortBy] = useState(null);
  // MEH-2014: "מרחק" is a trigger now, so there is a window between picking it
  // and having a fix. The select stays on its previous value throughout — the
  // pending flag exists to disable it and to force the re-render that snaps the
  // native <select> back after a failed attempt.
  const [geoSortPending, setGeoSortPending] = useState(false);
  // MEH-2014 PR 2: the origin carries WHERE it came from, because the UI has to
  // say which of the two is active. sortProducers and every distance label read
  // only .lat/.lng, so the extra fields are inert everywhere except the label.
  const userLoc = useUserLocationOrigin();
  // Separate from geoSortPending: a city lookup is a network round-trip on a
  // path where the previous origin must keep working until the new one lands.
  const [cityOriginPending, setCityOriginPending] = useState(false);
  // Monotonic id of the newest city lookup — see applyCityOrigin.
  const cityOriginRequestRef = useRef(0);
  // MEH-2639: "near me found nothing within 25km" is a STATE, not an event —
  // it stays true until the visitor does something that could change it, so
  // the sheet can keep explaining the zoomed-out map it produced.
  const [nearMeEmpty, setNearMeEmpty] = useState(false);
  // MEH-4540: a near-me fix whose "anyone near you?" check has not run yet.
  // The check waits for the list of businesses (the check after
  // handleGoToMyLocation): run over a list that has not arrived, it told a
  // visitor standing next to businesses that there are none and flew the map
  // away from her.
  const [pendingNearMe, setPendingNearMe] = useState(null);
  const [nearMeFlyHome, setNearMeFlyHome] = useState(0);
  // MEH-1864: the auto default is now read from two places (here and the
  // rating-data fallback below), so it is named once instead of spelled twice.
  const autoSort = userLoc ? "nearest" : "newest";
  // The requested axis, before the rating-data gate below (the gate needs
  // `feed`, which is established further down).
  const requestedSort = sortBy ?? autoSort;

  // MEH-945: on mobile the cookie banner is a fixed overlay that covers the
  // bottom strip of the full-bleed map and clips a marker there. Reserve that
  // strip on the map container only while the banner is showing, so the map
  // shrinks above it (Leaflet's ResizeObserver → invalidateSize recenters and
  // lifts the clipped marker into view). Presence is read off the
  // `--cookie-banner-h` CSS var that CookieBanner publishes on <html> (MEH-850);
  // gating on presence keeps the map full-height once consent is given.
  const [cookieBannerVisible, setCookieBannerVisible] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const read = () =>
      setCookieBannerVisible(
        parseFloat(getComputedStyle(root).getPropertyValue("--cookie-banner-h")) > 0
      );
    read();
    const mo = new MutationObserver(read);
    mo.observe(root, { attributes: true, attributeFilter: ["style"] });
    return () => mo.disconnect();
  }, []);

  // MEH-1009: TOP-edge twin of the MEH-945 reservation above. In-flow banners
  // above {children} (VerifyBanner is the first block of <main>,
  // layout.js:221) push the map shell down, but the desktop shell height was
  // a hardcoded calc(100vh - 64px) — so the shell overflowed the fold by
  // exactly the banner height and clipped bottom-anchored map controls
  // (legend toggle bottom-4; the ex-DesktopMiniPopup CTA in Sapir's 03/07
  // screenshot). Measure the shell's real document-top offset (header + any
  // in-flow banner, scroll-independent) and subtract THAT. Re-measured on
  // (a) window resize (banner text wraps) and (b) <main> childList mutations
  // — VerifyBanner mounts only after auth resolves, which can be AFTER this
  // effect's first measure, and mounting an in-flow block fires no resize
  // event (PR #1460 review catch); the MutationObserver (same pattern as the
  // MEH-945 cookie effect above) covers late mount AND unmount. Without a
  // banner the measured offset is just the header band, so the no-banner
  // layout is unchanged — this also absorbs the pre-existing ~10px drift
  // between the real header (~74px) and the hardcoded 64 (the MEH-933 note).
  // MEH-2148: lock the document while /map is mounted. The sheet's own
  // `overscroll-y-contain` stops a scroll that STARTS in the list from chaining
  // out, but it says nothing about the rest of the page: the map shell, the chip
  // row and the filter bar are all still scrollable surfaces on a viewport this
  // page sizes to exactly 100dvh, so a stray drag anywhere else still moved the
  // document behind the sheet. That is the left-hand RTL scrollbar and the
  // clipped chip row in the 21/08 captures.
  //
  // Ownership is shared with dialogs: leaving the map releases only its
  // own locks, even when the browser tears down the filter sheet separately.
  useEffect(() => {
    const root = document.documentElement;
    const { body } = document;
    const releaseRoot = acquireScrollLock(root);
    const releaseBody = acquireScrollLock(body);
    return () => {
      releaseBody();
      releaseRoot();
    };
  }, []);

  const desktopShellRef = useRef(null);
  const [desktopTopOffset, setDesktopTopOffset] = useState(DESKTOP_HEADER_OFFSET_PX);
  useEffect(() => {
    const measure = () => {
      const el = desktopShellRef.current;
      if (!el) return;
      // display:none (mobile viewport) → rect is 0×0 at top 0; keep default.
      // ceil, not round: under-subtracting by a fraction would push the shell
      // bottom back past the fold; a fraction of over-subtraction is invisible.
      const top = Math.ceil(el.getBoundingClientRect().top + window.scrollY);
      setDesktopTopOffset(top > 0 ? top : DESKTOP_HEADER_OFFSET_PX);
    };
    measure();
    window.addEventListener("resize", measure);
    // VerifyBanner is a direct child of <main id="main-content"> (layout.js:221)
    // — its mount/unmount is a childList mutation there.
    const main = document.getElementById("main-content");
    const bannerObserver = main ? new MutationObserver(measure) : null;
    bannerObserver?.observe(main, { childList: true });
    return () => {
      window.removeEventListener("resize", measure);
      bannerObserver?.disconnect();
    };
  }, []);

  // MEH-1019: MOBILE mirror of the MEH-1009 desktop reservation above. The
  // mobile shell (lg:hidden) hardcoded height: calc(100dvh - 64px) — the same
  // 64 that overflowed the desktop shell when an in-flow TOP banner
  // (VerifyBanner, layout.js:221) pushes the map down. Reproduced (Playwright
  // 375px, injected 41px banner): the shell bottom spilled from 822/812 (the
  // pre-existing ~10px MEH-933 drift) to 863/812 = 51px below the fold, and the
  // page became scrollable. Measure the mobile shell's real document-top offset
  // and subtract THAT instead of 64. Same trigger set as the desktop effect
  // (window resize + <main> childList mutations — late banner mount fires no
  // resize event). Kept as a SEPARATE effect so the MEH-1009 desktop effect is
  // byte-identical; the two shells never coexist (display flips at lg), so the
  // hidden shell's ref measures 0 and keeps its 64 fallback.
  const mobileShellRef = useRef(null);
  const [mobileTopOffset, setMobileTopOffset] = useState(MOBILE_HEADER_OFFSET_PX);
  useEffect(() => {
    const measure = () => {
      const el = mobileShellRef.current;
      if (!el) return;
      // display:none (desktop viewport, lg:hidden off) → rect 0×0 at top 0;
      // keep the fallback. ceil for the same under-subtraction guard as desktop.
      const top = Math.ceil(el.getBoundingClientRect().top + window.scrollY);
      setMobileTopOffset(top > 0 ? top : MOBILE_HEADER_OFFSET_PX);
    };
    measure();
    window.addEventListener("resize", measure);
    const main = document.getElementById("main-content");
    const bannerObserver = main ? new MutationObserver(measure) : null;
    bannerObserver?.observe(main, { childList: true });
    return () => {
      window.removeEventListener("resize", measure);
      bannerObserver?.disconnect();
    };
  }, []);

  // MEH-1010: Enter-on-marker keyboard activation (MEH-765 AC). Leaflet only
  // maps Enter→action through bindPopup's keypress handler (leaflet-src
  // Popup section, keyCode 13) — and MEH-30 #8 deliberately binds no popups,
  // so `keyboard: true` alone left focused markers inert on Enter despite
  // the MEH-765 comment's assumption. Markers are role="button" divIcons,
  // which get NO native key activation. Delegate at document level (markers
  // re-render on cluster expand, so per-node listeners would churn) and
  // re-dispatch as a bubbling click: Leaflet's container-level
  // _handleDOMEvent routes it to the marker's interactive target — the same
  // path a mouse click takes, single markers and clusters alike.
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== "Enter") return;
      const el = e.target;
      if (el instanceof Element && el.classList.contains("leaflet-marker-icon")) {
        e.preventDefault();
        el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  // MEH-2598: filters carried in from the list (`/map?on_site=1`, lib/filter-url)
  // — the first fetch is already filtered; useMapFilters presses the chips.
  const feed = useProducersFeed({
    readInitialParams: () =>
      chipStateToParams(
        {
          categoryKeys: [],
          ...chipsFromQuery(new URLSearchParams(window.location.search), TOGGLE_CHIPS.map((c) => c.key)),
        },
        [],
      ),
  });
  // MEH-1864: "לפי דירוג" is offered only once RATING_SORT_THRESHOLD businesses
  // carry >= 1 review. /map holds the whole feed client-side, so the count is
  // read straight off it — no extra request. An axis already selected when the
  // feed drops below the threshold falls back to the auto default rather than
  // leaving the <select> on a value it no longer renders.
  // MEH-2778: counted on the UNFILTERED mount snapshot, as /producers counts
  // the whole catalog — not on the filtered/viewport feed (see rating-gate.js).
  const ratingSortEnabled = useMemo(
    () => isRatingSortEnabled(mapRatingGateSource(feed.catalogSnapshot, feed.allProducers)),
    [feed.catalogSnapshot, feed.allProducers],
  );
  const effectiveSort =
    requestedSort === "rating" && !ratingSortEnabled ? autoSort : requestedSort;
  const filters = useMapFilters({
    allProducers: feed.allProducers,
    // MEH-2170: one-time mount catalog for diet-chip gating (see map-chips.js).
    catalogSnapshot: feed.catalogSnapshot,
    snapshotPending: feed.snapshotPending,
    pendingCounts: initialChipGate,
    categories: feed.categories,
    loadProducers: feed.loadProducers,
    userCity: userCityCtx.city,
    setUserCity: userCityCtx.setCity,
    setShowCityPicker,
  });
  const sync = useMapSync({
    chipState: filters.chipState,
    cityFilter: filters.cityFilter,
    buildParams: filters.buildParams,
    setActiveProducerId: filters.setActiveProducerId,
    setSelectedProducer: filters.setSelectedProducer,
    setHoveredProducerId: filters.setHoveredProducerId,
    setMapMoved: filters.setMapMoved,
    setCommittedBounds: filters.setCommittedBounds,
    categories: feed.categories,
    loadArea: feed.loadArea,
    setSheetSnap: hints.setSheetSnap,
  });
  // MEH-4467: the ref object itself, so the React Compiler can keep the
  // callbacks below memoized (a `sync.mapApiRef` dependency is a property
  // read it cannot prove stable). Also read by the sheet-pan effect below.
  const { mapApiRef } = sync;

  // ============================================================
  // Cross-hook handlers / effects (lifted from useFirstVisitHints
  // in commit 11a to break the composition cycle). Each is a
  // verbatim move from MapClient.jsx pre-refactor source — the
  // file:line citation in the comment matches the source body.
  // ============================================================

  // MEH-2639: ONE geocode for every path that establishes a city, extracted
  // from the city selection handler so the search box and the LocationModal share
  // it (the AC's "reuse the geocode") and so the flyTo decision lives in one
  // place rather than two that can drift apart.
  //
  // THIS REVERSES A DOCUMENTED DECISION, deliberately (Sapir, 03/11). The note
  // that stood here said "deliberately no flyTo here — LocationModal only
  // filters the producer list by delivery_city, it doesn't pan the map". The
  // reasoning that replaces it: a visitor who picks a city in the "where are
  // you?" modal is declaring a location, which is the same intent as typing
  // one into the search box — and that is already the stated reason the pick
  // becomes a sort origin (MEH-2014 PR 2, below). Panning is the same answer
  // to the same intent, so the two paths stop disagreeing.
  // The MEH-932 producer-band default ([32.4, 34.95] zoom 8,
  // MapComponent.jsx:297-305) still governs the INITIAL view; it is only
  // displaced once the visitor has said where she is.
  // A GPS origin is NOT touched here: handleGpsClick and goToMyLocation
  // already fly to the fix, and a city flyTo must never override one.
  const applyCityOrigin = useCallback(
    (city) => {
      // MEH-2014 PR 2: the chosen city also becomes the sort origin, which is
      // what makes "מרחק" usable with GPS denied.
      //
      // Stale-resolution guard: a slow first lookup can land AFTER a fast
      // second one. Without the token the stored origin would be the city the
      // user replaced while the filter shows the one she chose, and the label
      // would confidently name the wrong one. Only the newest request may
      // write — and, since MEH-2639, only the newest may pan.
      // Asking about a city answers the near-me question differently; the
      // old notice must not outlive it.
      setNearMeEmpty(false);
      setPendingNearMe(null);
      const token = ++cityOriginRequestRef.current;
      setCityOriginPending(true);
      geocodeCity(city)
        .then((coords) => {
          if (token !== cityOriginRequestRef.current) return;
          if (!coords) {
            showToast.info(t("map.client.sort.city_origin_failed"));
            return;
          }
          // Replaces any GPS fix — one key, so mutual exclusion is structural.
          setUserLocation(coords.lat, coords.lng, { source: SOURCE_CITY, city });
          setSortBy("nearest");
          mapApiRef.current
            ?.getMap()
            ?.flyTo([coords.lat, coords.lng], CITY_FLY_ZOOM, { duration: 1.2 });
        })
        .catch(() => {
          if (token !== cityOriginRequestRef.current) return;
          // ProviderError (MEH-1766) or a network failure. Same user-facing
          // outcome: no origin, no pan, and the copy says a city could not be
          // located rather than blaming the city the user picked.
          showToast.info(t("map.client.sort.city_origin_failed"));
        })
        .finally(() => {
          if (token === cityOriginRequestRef.current) setCityOriginPending(false);
        });
    },
    [mapApiRef, t]
  );

  // MEH-2639: the city SEARCH box. `handleCityFilter` keeps doing exactly what
  // it did (reload the list, drop the stale committed bounds) — list filtering
  // behaviour is unchanged by this ticket — and the geocode/origin/pan rides
  // alongside it, on the same shared helper the modal uses.
  const handleCitySearchSubmit = useCallback((submittedCity = filters.cityFilter) => {
    const city = submittedCity.trim();
    filters.handleCityFilter(city);
    if (city) applyCityOrigin(city);
  }, [filters, applyCityOrigin]);
  const handleGpsClick = useCallback(() => {
    if (gpsLoading) return;
    if (!navigator.geolocation) {
      showToast.error(t("map.client.errors.no_gps"));
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLoading(false);
        const { latitude: lat, longitude: lng } = pos.coords;
        if (!lat || !lng || isNaN(lat) || isNaN(lng)) return;
        // MEH-1230: persist the fix so "מרחק" sort unlocks + card distance labels
        // render live (useUserLocation subscribers re-render on the event).
        setUserLocation(lat, lng);
        mapApiRef.current?.getMap()?.flyTo([lat, lng], 13, { duration: 1.2 });
      },
      (err) => {
        setGpsLoading(false);
        // PERMISSION_DENIED → open the city-search fallback instead of a toast,
        // so a denied user isn't left staring at an empty-looking map. Technical
        // failures (position unavailable / timeout) keep the toast.
        if (err.code === 1) {
          setLocationModalOpen(true);
          return;
        }
        const msgs = {
          2: t("map.client.errors.position_unavailable"),
          3: t("map.client.errors.timeout"),
        };
        showToast.error(msgs[err.code] ?? t("map.client.errors.gps_unknown"));
      },
      { timeout: 8000, enableHighAccuracy: true }
    );
  }, [gpsLoading, mapApiRef, t]);

  // MEH-2014: "מרחק" used to be <option disabled> whenever no fix was cached,
  // and the ONLY writer of a fix was a button on another page — so landing
  // straight on /map (link, search, share) showed a grey option that never
  // said why. NN/g: a disabled control that gives no feedback reads as broken.
  // It is a trigger now. The request is in-context, never on page load
  // (Lighthouse geolocation-on-start), and every failure names the manual way.
  const handleSortChange = useCallback(
    (value) => {
      if (value !== "nearest" || userLoc) {
        setSortBy(value);
        return;
      }
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        showToast.error(t("map.client.errors.no_gps"));
        return;
      }
      setGeoSortPending(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setGeoSortPending(false);
          const { latitude: lat, longitude: lng } = pos.coords || {};
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            showToast.error(t("map.client.sort.geo_unknown"));
            return;
          }
          setUserLocation(lat, lng);
          setSortBy("nearest");
        },
        (err) => {
          setGeoSortPending(false);
          // NEVER surface GeolocationPositionError.message — it is English-only
          // and developer-facing per the W3C Geolocation spec. Map err.code to
          // our own Hebrew strings, each pointing at choosing a city instead.
          const msgs = {
            1: t("map.client.sort.geo_denied"),
            2: t("map.client.sort.geo_unavailable"),
            3: t("map.client.sort.geo_timeout"),
          };
          showToast.info(msgs[err?.code] ?? t("map.client.sort.geo_unknown"));
          // Denial is the one failure with an alternative available right now,
          // so offer it — the same fallback handleGpsClick uses for code 1.
          if (err?.code === 1) setLocationModalOpen(true);
          // sortBy is deliberately NOT set: `value={effectiveSort}` is
          // unchanged, so this re-render snaps the native <select> back to
          // whatever it displayed before the attempt.
        },
        { timeout: 8000, enableHighAccuracy: true }
      );
    },
    [userLoc, t]
  );

  // MEH-4547: one sort control for both shells (frontend.md «One control, one
  // element»): the desktop list header and, since Sapir 10/12, the phone's
  // bottom-sheet count row. The two mounts differ only in their test id.
  // The sheet's peek row is 20px of text: its select takes -my-3 so the 44px
  // tap target adds no height there (a taller row slid the first card under
  // the bottom nav, map-back-restore on #6295).
  const renderSortSelect = (testId, marginClass = "-my-2.5") => (
      <SortSelect
        label={t("map.client.sort.label")} className={marginClass} textClassName="text-sm"
          value={effectiveSort}
          data-testid={testId}
          onChange={(e) => handleSortChange(e.target.value)}
          disabled={geoSortPending}
          aria-label={t("map.client.sort.aria_label")}
          aria-busy={geoSortPending || undefined}
        >
          {/* MEH-2014: never `disabled`. Choosing it without a known
              location ASKS for one (handleSortChange) instead of
              sitting grey with no explanation. */}
          <option value="nearest">{t("map.client.sort.nearest")}</option>
          {/* MEH-1864: rating axis only once enough businesses carry a
              review — otherwise it orders the list on data almost
              nobody has. nearest + newest remain, so the control stays. */}
          {ratingSortEnabled && (
            <option value="rating">{t("map.client.sort.top_rated")}</option>
          )}
          <option value="newest">{t("producers.sort.newest")}</option>
      </SortSelect>
  );

  // MEH-2014: the counterpart to persisting the fix across tab close. Without
  // a way out, a stored location would be permanent — session scope used to
  // be the (invisible) exit, and this is the visible one that replaces it.
  const handleClearLocation = useCallback(() => {
    clearUserLocation();
    // MEH-2639: the notice described a location that no longer exists.
    setNearMeEmpty(false);
    setPendingNearMe(null);
    // Drop an explicit "nearest" too. Leaving it would sort by a location that
    // no longer exists, which sortProducers renders as the unchanged input
    // order — a list that silently stops meaning what its label says. `null`
    // returns the select to auto, which is "newest" once the fix is gone.
    setSortBy((prev) => (prev === "nearest" ? null : prev));
  }, []);

  // MEH-970 chunk 2-lite: single near-me invoker shared by the labeled
  // "קרוב אליי" pill (mobile) and the existing filter-bar crosshair. Reuses
  // the EXISTING goToMyLocation imperative path (MapComponent) — no second
  // geolocation handler. onSuccess runs the empty-near-me guard: if NO
  // producer is within NEAR_ME_RADIUS_KM of the user, fall back to the
  // MEH-932 default view so the map shows ALL producers instead of a blank
  // near-me result. It NEVER clears the producer set (allProducers untouched).
  const handleGoToMyLocation = useCallback(() => {
    mapApiRef.current?.goToMyLocation(
      () => setLocationModalOpen(true),
      // MEH-4540: only record the fix here. This callback holds the list as it
      // was at the tap, which is empty when the tap came before the first load
      // answered; the check below reads the current one, once it is loaded.
      ({ lat, lng }) => setPendingNearMe({ lat, lng })
    );
  }, [mapApiRef]);

  // MEH-4540: the empty-near-me check, run once the list is loaded. While a
  // load is in flight (the first one, or a chip reload) it waits. A failed
  // load drops it: the list shows its own error, and «no businesses near you»
  // would be a claim about a list we do not have. Run during render, React's
  // pattern for state that follows other state (react.dev «You Might Not Need
  // an Effect», adjusting state when a prop changes); only the camera move,
  // which touches Leaflet, is an effect.
  if (pendingNearMe && !feed.loading) {
    setPendingNearMe(null);
    if (!feed.loadError) {
      const { lat, lng } = pendingNearMe;
      // MEH-1938 chunk 3: read through producerPoints() instead of
      // Producer.lat/lng directly — was Producer.lat/lng-only, whose 07/08
      // citation (MapClient.jsx:348-350) had already drifted to this site
      // by the time this chunk landed; re-verified live via grep.
      // MEH-3054: the pins the map DRAWS (one per business unless the
      // «איסוף עצמי» chip is on), so "nothing near you" matches the screen.
      const hasNearby = feed.allProducers.some((p) =>
        mapPinPoints(p, { expanded: filters.showAllPickupPoints }).some(
          (pt) => haversineKm(lat, lng, pt.lat, pt.lng) <= NEAR_ME_RADIUS_KM
        )
      );
      // MEH-2639: was `showToast.info(...)`. A toast is gone in four seconds
      // and the visitor is left looking at a zoomed-out map with no idea why
      // it moved; the explanation has to persist as long as the state does.
      setNearMeEmpty(!hasNearby);
      if (!hasNearby) setNearMeFlyHome((n) => n + 1);
    }
  }

  // MEH-4540: nobody within 25 km — back to the default view, where every
  // business shows. One flight per empty result (the counter above).
  useEffect(() => {
    if (!nearMeFlyHome) return;
    mapApiRef.current
      ?.getMap()
      ?.flyTo(NEAR_ME_DEFAULT_CENTER, NEAR_ME_DEFAULT_ZOOM, { duration: 1.2 });
  }, [nearMeFlyHome, mapApiRef]);

  // MEH-970: the 800ms first-visit auto-open of LocationModal was removed
  // here — /map now renders immediately on the MEH-932 producer-band default
  // with no blocking location gate. LocationModal remains reachable only as
  // the geolocation permission-denied fallback (handleGpsClick, err.code 1).

  // MEH-1576: the sessionStorage deep-link effect that used to live here was
  // removed — it had no writer. Its only one was the producer-page "show on
  // map" button, deleted with ActionRow.jsx in MEH-1146 PR #1670; that ticket
  // replaced the affordance with the inline MiniMap + Waze/Google nav
  // (ProducerSections.jsx:514), so the reader sat orphaned for two weeks.
  // DO NOT reintroduce a sessionStorage hand-off here — if producer → map
  // focus is ever wanted again, it belongs in the URL, not in session state.

  // ============================================================

  // MEH-2014: ONE clear affordance, rendered in both shells. The sort <select>
  // lives in the desktop sidebar only (`hidden lg:grid`), but a mobile visitor
  // CAN set a location — the NearMePill writes one. Shipping the clear button
  // beside the select alone would have left every mobile user with a fix that
  // now outlives the tab and no way to remove it, which is strictly worse than
  // the session-scoped behaviour this ticket replaced. Defined once rather than
  // copied into both shells (workflow.md → Smell #1: two mechanisms, one job).
  //
  // MEH-2014 PR 2 turned this into an ORIGIN control rather than a bare clear
  // button. With two possible origins, "clear" alone left the user unable to
  // tell what the distances were measured from — and after a city pick the
  // card labels change meaning silently (MEH-1307 dropped the "ממך" suffix, so
  // a label is a bare magnitude). Naming the active origin is what keeps the
  // numbers readable; the clear button is unchanged beneath it.
  // MEH-2506: on mobile the origin is a compact tag BELOW the filter chips
  // (Sapir 28/10: the full-height row above them read as one more filter, and
  // a chip grown out of the near-me button looked wrong) — the same green tag
  // language as the active-filter strip, with the ✕ keeping a 44px hit area
  // through negative margin (the MEH-825 tag pattern), so the bar grows by
  // mt-3 + the 20px tag + mb-1 instead of a 44px row (map.spec pins the ✕ box).
  // MEH-2769: the desktop sidebar now gets the same tag in its own filter bar.
  // MEH-2506 had kept a 44px bordered chip above the card list there, and on a
  // computer it still read as the old stray row (Sapir 6/11). One size.
  // One label for the chip and the MEH-2525 live region, so they cannot drift.
  const originLabel = userLoc
    ? userLoc.source === SOURCE_CITY
      ? t("map.client.sort.origin_city", { city: userLoc.city })
      : t("map.client.sort.origin_gps")
    : "";
  const originChip = () =>
    cityOriginPending || (userLoc && !geoSortPending) ? (
      <div
        className="flex flex-wrap items-center gap-x-2 gap-y-1"
        data-testid="sort-origin"
      >
        {cityOriginPending ? (
          <span role="status" className="text-xs text-fg-muted">
            {t("map.client.sort.locating_city")}
          </span>
        ) : (
          // MEH-2415: ONE removable chip (pin · origin · ✕) instead of two loose
          // text runs. On mobile there is no sort select beside it, so the old
          // label + underlined "clear" line read as stray text (Sapir 27/10).
          // The chip is the Google Maps / Airbnb active-location pattern. The
          // ✕'s accessible name is the existing clear_location string — no new
          // copy. MEH-2506: the ✕ alone keeps 44px via -my-3, and
          // FilterChipsBar's origin row (mt-3 mb-1) is what keeps that hit area
          // clear.
          <span data-testid="sort-origin-chip" className="inline-flex max-w-full min-w-0">
            <AppliedFilterPill label={originLabel} onRemove={handleClearLocation}
              testId="clear-user-location" labelTestId="sort-origin-label"
              accessibleLabel={t("map.client.sort.clear_location")}
              leading={<MapPin size={14} weight="bold" aria-hidden="true" className="shrink-0" />} />
          </span>
        )}
      </div>
    ) : null;
  // Called once per shell: both are mounted and CSS hides one.
  const desktopOriginTag = originChip();
  const mobileOriginTag = originChip();

  // The empty state's "נקו את הסינון" — a wider reset than
  // filters.resetAllFilters: it also drops the city refinement and the legend's
  // category names. MEH-2425: shared by the card list AND the mobile sheet's
  // zero row, and its toggle defaults are now DERIVED from TOGGLE_CHIPS. The
  // inline literal it replaces was the fourth hand-written key list MEH-2131
  // warned about: it still named the removed `organic` and never cleared
  // `pickup_points`, `vegetarian`, `no_added_sugar` or `open_for_orders_now`,
  // so the button left those filters on while claiming to reset.
  const resetEverything = () => {
    filters.cancelPendingSheetFetch();
    filters.setChipState({ categoryKeys: [], ...defaultsForKeys(TOGGLE_CHIPS.map((c) => c.key)) });
    filters.setActiveCategoryNames(null);
    filters.setCommittedBounds(null);
    filters.setCityFilter("");
    filters.updateDiscovery({ city: "", intent: "", days: [], text: "", orderDate: "", categoryIds: [] }, true);
  };

  // MEH-2506 / MEH-2769: each shell passes its origin tag in, so it shares one row
  // with the active-filter tags instead of opening a row of its own.
  // MEH-3062: the phone shell passes singleRow — categories join the service rail.
  const discovery = filters.discovery ?? EMPTY_DISCOVERY_SCOPE;
  const scopedDelivery = Boolean(filters.urlCity && (filters.chipState.has_delivery || discovery.intent === "delivery"));
  const canSearchMapArea = !scopedDelivery && discoveryFulfillmentMode(filters.chipState) !== "delivery";
  const categoryIds = discovery.categoryIds.length
    ? discovery.categoryIds
    : chipStateToParams(filters.chipState, feed.categories).category ?? [];
  const matchingCategoryIds = Array.isArray(categoryIds) ? categoryIds : [categoryIds];
  // Don't label a link "matching results" when the list cannot represent
  // a map-only layer, an area search, or a device location.
  const hasMapOnlyAxis = Object.keys(filters.chipState).some((key) =>
    filters.chipState[key] === true && FILTER_AXES[key]?.surfaces?.includes("map")
    && !FILTER_AXES[key]?.surfaces?.includes("producers"));
  const scopedList = !hasMapOnlyAxis && !filters.committedBounds
    && (filters.urlCity || discovery.text || discovery.orderDate || matchingCategoryIds.length > 0 || filters.activeAttributeCount > 0);
  // A hand-drawn map area or map-only layer cannot be copied to the
  // directory. Keep the text anyway and label the link as a plain list.
  const listChips = Object.fromEntries(Object.entries(filters.chipState).filter(
    ([key, active]) => active === true && FILTER_AXES[key]?.surfaces?.includes("producers"),
  ));
  const listHref = scopedList || discovery.text ? discoveryListHref({
    ...discovery,
    city: filters.urlCity,
    intent: scopedDelivery ? "delivery" : filters.urlCity ? "nearby" : "",
    categoryIds: matchingCategoryIds,
  }, listChips) : null;
  const scopeDetails = (singleRow) => (
    <>
      {!singleRow && filters.chipState.has_delivery && !filters.urlCity && (
        <p className="text-sm text-muted" data-testid="map-delivery-day-city-hint">{t("home.producers.day_choose_city")}</p>
      )}
      {!singleRow && scopedDelivery && !discovery.orderDate && <DeliveryDayRow cityActive={filters.urlCity}
        daysActive={discovery.days} onSelectDay={filters.selectDeliveryDay}
        onClearDays={() => filters.updateDiscovery({ days: [] })} inRow sheetRow />}
      {discovery.text && (
        <AppliedFilterPill label={`${t("home.hero.search_area_label")}: ${discovery.text}`}
          onRemove={() => filters.updateDiscovery({ text: "" })} testId="map-clear-search-text" />
      )}
      {discovery.orderDate && (
        <AppliedFilterPill label={discovery.orderDate}
          onRemove={() => filters.updateDiscovery({ orderDate: "" })} testId="map-clear-order-date" />
      )}

    </>
  );
  const matchingListLink = listHref && <DiscoveryMapLink
    href={listHref} view="list" label={t(scopedList ? "map.applied.open_matching_list" : "map.applied.list_view")} testId="map-matching-list" />;
  const visibleScopePills = Boolean(filters.urlCity || discovery.days.length || discovery.text || discovery.orderDate) && <>
    {/* MEH-3080 review 15/12: a plain city is named by the city control (row /
        header), which also clears it; only a delivery scope adds information. */}
    {filters.urlCity && scopedDelivery && <AppliedFilterPill
      label={t("home.search.delivery_scope", { city: filters.urlCity })}
      testId="map-active-city" onRemove={() => filters.handleCityFilter("")} />}
    {discovery.days.length > 0 && <AppliedFilterPill label={discovery.days.join(" · ")}
      testId="map-active-days" onRemove={() => filters.updateDiscovery({ days: [] })} />}
    {discovery.text && <AppliedFilterPill label={discovery.text}
      testId="map-active-text" onRemove={() => filters.updateDiscovery({ text: "" })} />}
    {discovery.orderDate && <AppliedFilterPill label={discovery.orderDate}
      testId="map-active-order-date" onRemove={() => filters.updateDiscovery({ orderDate: "" })} />}
  </>;
  const renderFilterChipsBar = (originTag = null, singleRow = false) => (
    <FilterChipsBar
      visibleCategoryChips={filters.visibleCategoryChips}
      chipState={filters.chipState}
      visibleToggleChips={filters.visibleToggleChips}
      onCategoryChipClick={filters.onCategoryChipClick}
      onToggleChipClick={filters.onToggleChipClick}
      onSheetToggleChip={filters.onSheetToggleChip}
      clearSheetFilters={filters.clearSheetFilters}
      resultCount={filters.visibleProducers.length}
      activeFilterTags={filters.activeFilterTags}
      resetAllFilters={filters.resetAllFilters}
      cityFilter={filters.cityFilter}
      originTag={originTag}
      committedScopePills={visibleScopePills || null}
      singleRow={singleRow}
      locationLabel={singleRow ? filters.urlCity || null : undefined}
      onLocation={singleRow ? () => setLocationModalOpen(true) : undefined}
      searchQuery={singleRow ? discovery.text : undefined}
      onSearch={singleRow ? (text) => filters.updateDiscovery({ text: text.trim().slice(0, 200) }) : undefined}
      scopeLabel={singleRow && discovery.days.length ? discovery.days.join(" · ") : undefined}
      scopeDetails={scopeDetails(singleRow)}
      matchingListLink={matchingListLink}
      // MEH-3080: md..lg keeps the phone layout but not the header's city
      // button, so the city line of the desktop shell sits above the row.
      tabletCity={singleRow ? (
        <DiscoveryEntryRow city={filters.urlCity} fulfillment={discoveryFulfillmentMode(filters.chipState)}
          onPick={() => setLocationModalOpen(true)} testId="map-tablet-bar-location" chip />
      ) : null}
      mobileCitySearch={singleRow ? (closeSheet) => (
        <DiscoveryLocationFilters combined showHeading showDays={!discovery.orderDate}
          city={filters.urlCity} days={discovery.days} savedCity={userCityCtx.city}
          cityInputId="map-city-search-mobile" fieldTestId="map-location-filters"
          onSelectCity={handleCitySearchSubmit}
          onClearCity={filters.urlCity ? () => filters.handleCityFilter("") : undefined}
          onSelectDay={filters.selectDeliveryDay} onClearDays={() => filters.updateDiscovery({ days: [] })}
          onRequestNearMe={() => { closeSheet(); handleGoToMyLocation(); }} />
      ) : null}
    />
  );

  // MEH-1611: focus-on-select. Keyed on selectedProducer, NOT activeProducerId —
  // the selected card's onClose (below) clears only selectedProducer, and
  // "close the card → every pin back to normal" is a hard acceptance criterion.
  // selectedProducer is also the state both selection paths agree on
  // (useMapSync handleCardClick + handleMarkerClick set it together).
  const focusedProducerId = filters.selectedProducer?.id ?? null;

  // MEH-2049: back from a producer page reopens the business that was
  // selected. One attempt, once the first feed has answered, against the
  // list the map actually draws — a business no longer there (closed,
  // filtered out) is dropped silently. Read only inside effects (MEH-517).
  // Until that attempt has run, nothing is persisted, so the empty initial
  // selection cannot erase the stored one before it is read.
  const selectionRestoredRef = useRef(false);
  const { loading: feedLoading } = feed;
  const { filteredByCategory, selectedProducer } = filters;
  const { restoreSelection, selectedLocation } = sync;
  useEffect(() => {
    if (selectionRestoredRef.current || feedLoading) return;
    selectionRestoredRef.current = true;
    const saved = readMapSelection();
    if (!saved) return;
    const producer = filteredByCategory.find((p) => String(p.id) === String(saved.producerId));
    if (!producer) {
      // Not in a list that loaded → gone or filtered out: drop it. An EMPTY
      // list (a failed or malformed first fetch) proves nothing — keep it.
      if (filteredByCategory.length > 0) writeMapSelection(null);
      return;
    }
    const location = saved.locationId == null
      ? null
      : (producer.locations || []).find((l) => String(l.id) === String(saved.locationId)) ?? null;
    restoreSelection(producer, location);
  }, [feedLoading, filteredByCategory, restoreSelection]);

  // Persist every later change; closing the card clears it. A pick that does
  // not move the map (no pin to fly to, or a marker already on screen) saves
  // no camera of its own, so the visible map's current one goes with it.
  const { mapRef } = sync;
  useEffect(() => {
    if (!selectionRestoredRef.current) return;
    const map = mapRef?.current;
    const c = map?.getCenter?.();
    const camera = c ? { lat: c.lat, lng: c.lng, zoom: map.getZoom() } : null;
    writeMapSelection(selectedProducer?.id ?? null, selectedLocation?.id ?? null, { camera });
  }, [selectedProducer, selectedLocation, mapRef]);

  // MEH-2843: after a pick on a phone, the tapped marker must not sit under
  // what covers the bottom of the map: the picked card floating above the
  // collapsed sheet (MEH-3119), or the open sheet when there is no card. Once
  // that has settled (--map-sheet-anim, 300ms), if the marker's BOTTOM edge is
  // below — or within 16px of — the cover's top edge, pan up so that edge sits
  // 24px above it. Re-measured when the sheet changes snap with a business
  // picked, since the cover changes with it. The icons are centre-anchored, so the latlng point is the marker's
  // middle: measured at 390×844, panning the point left the lower half of a
  // 36px marker 6px from the card. The rendered icon nearest the point gives
  // the real bottom; no icon found → the point itself.
  // Already visible → no pan. Reduced motion → the same move, unanimated.
  // The move goes through the map API's panBy, which flags it as ours, so it
  // never raises «חפשו באזור זה» (a raw map.panBy would).
  // A card tap flies the map to the business (focusProducer, 250ms + a 1.2s
  // flyTo / fitBounds). Measured mid-flight the offset is arbitrary, and our
  // pan's moveend would consume the fly's programmatic flag so the fly's own
  // moveend raised the banner. So: if the map is moving when the sheet has
  // settled, measure and pan once that move has ended.
  const { sheetSnap } = hints;
  useEffect(() => {
    if (!selectedProducer || typeof window === "undefined") return undefined;
    if (window.matchMedia?.("(min-width: 1024px)")?.matches) return undefined;
    const target = selectedLocation ?? producerPoints(selectedProducer)[0] ?? null;
    if (!target) return undefined;
    const live = mapRef?.current;
    let moving = false;
    const onMoveStart = () => { moving = true; };
    const onMoveEnd = () => { moving = false; };
    const afterMove = () => { live?.off?.("moveend", afterMove); liftClear(); };
    live?.on?.("movestart", onMoveStart);
    live?.on?.("moveend", onMoveEnd);
    function liftClear() {
      const map = mapRef?.current;
      const api = mapApiRef?.current;
      const sheet = document.querySelector('[data-testid="map-bottom-sheet"]');
      if (!map?.latLngToContainerPoint || !api?.panBy || !sheet) return;
      const mapTop = map.getContainer().getBoundingClientRect().top;
      // MEH-3119: the picked card floats above the sheet, so ITS top is the
      // edge the marker must clear; the sheet's top when no card is up.
      const cover = document.querySelector('[data-testid="map-selected-card"]') ?? sheet;
      const edge = cover.getBoundingClientRect().top - mapTop;
      const { x, y } = map.latLngToContainerPoint([target.lat, target.lng]);
      const box = map.getContainer().getBoundingClientRect();
      let bottom = y;
      let nearest = Infinity;
      for (const icon of map.getContainer().querySelectorAll(".leaflet-marker-icon")) {
        const r = icon.getBoundingClientRect();
        const d = Math.hypot((r.left + r.right) / 2 - box.left - x, (r.top + r.bottom) / 2 - mapTop - y);
        if (r.height && d < nearest && d <= r.height) {
          nearest = d;
          bottom = r.bottom - mapTop;
        }
      }
      if (bottom < edge - 16) return;
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      api.panBy([0, bottom - (edge - 24)], { animate: !reduce });
    }
    const timer = window.setTimeout(() => {
      if (moving && live?.on) live.on("moveend", afterMove);
      else liftClear();
    }, MOBILE_PICK_PAN_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      live?.off?.("movestart", onMoveStart);
      live?.off?.("moveend", onMoveEnd);
      live?.off?.("moveend", afterMove);
    };
  }, [selectedProducer, selectedLocation, mapRef, mapApiRef, sheetSnap]);

  // MEH-3119: one card per picked business on a phone. `showPickCard` is the
  // whole rule; `pickCardHeight` is what the card reports so the sheet-edge
  // controls ride above it.
  const [pickCardHeight, setPickCardHeight] = useState(0);
  const showPickCard = !!selectedProducer && sheetSnap === PEEK;
  // Opening the sheet with a business picked: bring its row into view, since
  // the floating card that showed it has just left.
  const selectedId = selectedProducer?.id ?? null;
  const { cardRefs } = sync;
  useEffect(() => {
    if (sheetSnap !== HALF || selectedId == null) return undefined;
    const timer = window.setTimeout(() => {
      for (const n of cardRefs.current.get(selectedId) ?? []) {
        if (n.isConnected && n.offsetParent !== null) n.scrollIntoView?.({ block: "nearest" });
      }
    }, MOBILE_PICK_PAN_DELAY_MS);
    return () => window.clearTimeout(timer);
    // Only a snap change scrolls: picking a row while the sheet is open must
    // leave the list still (the MEH-1243 tap-again-to-open gesture).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetSnap]);

  const mapPane = (
    <MapPane
      producers={filters.filteredByCategory}
      onProducerClick={sync.handleMarkerClick}
      onProducerHover={sync.handleMarkerHover}
      onBoundsChange={sync.handleBoundsChange}
      onMapMove={sync.handleMapMove}
      onMapCanvasClick={sync.handleMapCanvasClick}
      registerApi={sync.registerMapApi}
      mapRef={sync.mapRef}
      focusedProducerId={focusedProducerId}
      showAllPickupPoints={filters.showAllPickupPoints}
      offerMarks={filters.offerMarks}
      mapMoved={canSearchMapArea && filters.mapMoved}
      onSearchThisArea={canSearchMapArea ? sync.handleSearchThisArea : undefined}
      visibleProducers={filters.visibleProducers}
      allProducers={feed.allProducers}
      filtered={filters.hasActiveFilters}
      onResetFilters={resetEverything}
      gpsLoading={gpsLoading}
      onGpsClick={handleGpsClick}
      legendOpen={hints.legendOpen}
      legendRef={hints.legendRef}
      onLegendToggle={() => hints.setLegendOpen((v) => !v)}
      isCategoryActive={filters.isCategoryActive}
      toggleCategory={filters.toggleCategory}
      activeCategoryNames={filters.activeCategoryNames}
      setActiveCategoryNames={filters.setActiveCategoryNames}
      viewportCategoryCounts={filters.viewportCategoryCounts}
    />
  );

  // Client-side ordering of the visible list (pure helper in useMapFilters —
  // unit-tested there). Applied to the card list ONLY: the count, markers and
  // legend keep reading filters.visibleProducers (order-insensitive consumers).
  // MEH-2639: a city with no businesses is a QUESTION WITH A USEFUL ANSWER,
  // not an empty result. The condition is city-only on purpose — with a chip
  // also on, "the filters did this" is the true story and MEH-2425's
  // filtered-zero row (with its way out) is the right one.
  // MEH-3198: a failed load is not a town with no businesses.
  const cityZero =
    !feed.loading &&
    !feed.loadError &&
    filters.cityFilter.trim() !== "" &&
    !filters.hasNonCityFilters &&
    filters.visibleProducers.length === 0 &&
    (feed.catalogSnapshot?.length ?? 0) > 0;

  // The fallback source is `catalogSnapshot`, NOT `allProducers`.
  // `loadProducers` REPLACES allProducers with each query's response, so by
  // the time a city has answered "nothing here" allProducers is itself empty
  // and there is no list left to fall back to — measured: 0 cards rendered
  // before this was changed. catalogSnapshot is the mount catalog, "the only
  // request that is both unfiltered and not viewport-bounded ... never
  // overwritten" (useProducersFeed.js:33-39), which is exactly the set this
  // state wants.
  // It needs no second sort path: applyCityOrigin has already put the origin
  // on the city centroid and switched the sort to "nearest", so "sorted by
  // distance to the city centroid" is what sortProducers already produces.
  const listSource = cityZero ? feed.catalogSnapshot : filters.visibleProducers;

  const sortedProducers = useMemo(
    () => sortProducers(listSource, effectiveSort, userLoc),
    [listSource, effectiveSort, userLoc],
  );

  const cardList = (
    <MapCardList
      // MEH-1671: closes the desktop-sidebar empty-state flash. The mobile
      // sheet already gates one level up (:801, MEH-1054); passing it here
      // too is a no-op there (the sheet swaps children for its own skeleton
      // while loading) and makes the sidebar mount safe.
      loading={feed.loading}
      // MEH-3198: a failed load shows an error with «נסו שוב», not "none found".
      loadError={feed.loadError}
      onRetry={feed.retry}
      visibleProducers={sortedProducers}
      hoveredProducerId={filters.hoveredProducerId}
      activeProducerId={filters.activeProducerId}
      cardRefs={sync.cardRefs}
      onCardMouseEnter={sync.handleCardMouseEnter}
      onCardMouseLeave={sync.handleCardMouseLeave}
      onCardClick={sync.handleCardClick}
      onResetAll={resetEverything}
      // MEH-2639: in the city-zero state the list is NOT filtered down — it is
      // the full set, deliberately. Telling MapCardList otherwise would arm an
      // empty state for a list that is not empty.
      filtered={cityZero ? false : filters.hasActiveFilters}
    />
  );

  // MEH-826: "near you · {region}" subhead — prefer the user's city, fall back
  // to the active city filter. Empty → subhead hidden (no dangling separator).
  const mapRegion = userCityCtx.city || filters.cityFilter;

  return (
    <>
      {/* =================== DESKTOP (lg+) — split view =================== */}
      {/* MEH-1009: height subtracts the MEASURED top offset (header + in-flow
          top banners), not a hardcoded 64 — see the measurement effect above. */}
      <div ref={desktopShellRef} data-testid="map-desktop-shell" data-map-shell="desktop" className="hidden lg:grid" style={{ height: `calc(100vh - ${desktopTopOffset}px)`, gridTemplateColumns: hints.splitRatio }}>
        {/* List pane (RTL → first child = right) */}
        <div className="overflow-y-auto border-l border-border flex flex-col">
          <div className="p-4 pb-2 flex items-center justify-between shrink-0">
            <h1 className="font-headline-md text-xl font-bold text-text">{t("map.client.title")}</h1>
            <div className="flex gap-1">
              <IconButton type="button" onClick={() => hints.setSplitRatio("50fr 50fr")} label={t("map.client.aria.split_50_50")} className={`p-1.5 rounded-md transition ${hints.splitRatio.startsWith("50") ? "bg-primary text-white" : "text-fg-muted hover:bg-green-50"}`}>
                <Rows size={18} weight="bold" />
              </IconButton>
              <IconButton type="button" onClick={() => hints.setSplitRatio("25fr 75fr")} label={t("map.client.aria.split_25_75")} className={`p-1.5 rounded-md transition ${hints.splitRatio.startsWith("25") ? "bg-primary text-white" : "text-fg-muted hover:bg-green-50"}`}>
                <MapPinLine size={18} weight="bold" />
              </IconButton>
            </div>
          </div>
          <div className="px-4 pb-3 shrink-0">
            <div className="mb-3">
              {/* MEH-3080 (Sapir 15/12): the phone's row and dialog, not a field of its own. */}
              {/* MEH-3080: it names משלוח / איסוף too, as on /producers — they
                  left the desktop row for this dialog. */}
              <DiscoveryEntryRow city={filters.urlCity} fulfillment={discoveryFulfillmentMode(filters.chipState)}
                onPick={() => setLocationModalOpen(true)} testId="map-bar-location" chip />
            </div>
            {renderFilterChipsBar(desktopOriginTag)}
          </div>
          {/* MEH-1230: pt-3.5 gives the sort <select>'s focus ring clearance at the
              scroll container's top edge. The control keeps -my-2.5 (compact count
              row); without top padding overflow-y-auto clipped the ring (the row is
              this container's top-flush child). */}
          <div className="flex-1 overflow-y-auto px-4 pt-3.5 pb-4">
            <div className="flex items-start justify-between mb-3">
              {/* MEH-826: locked count copy + "near you · {region}" subhead under it */}
              <div>
                {/* MEH-2624: while a list load is in flight (the first one, or a
                    chip reload), a pulse bar holds the count's slot — the same
                    guard and the same flag the mobile sheet has used since
                    MEH-1054. Without it the desktop list read
                    «אין בתי עסק מקומיים באזור» over its own skeleton cards. */}
                {feed.loading ? (
                  <span
                    data-testid="map-list-count-skeleton"
                    className="skeleton-box rounded-lg inline-block"
                    style={{ width: "120px", height: "12px" }}
                    aria-hidden="true"
                  />
                ) : feed.loadError && filters.visibleProducers.length === 0 ? null : (
                  // MEH-3198: a failed load is not «אין בתי עסק» — the list below says what happened.
                  <p className="text-xs text-fg-muted" data-testid="map-list-count">
                    {/* MEH-2425: zero under active filters names the filters as
                        the cause, same as the mobile sheet's peek row. */}
                    {filters.visibleProducers.length === 0 && filters.hasActiveFilters
                      ? t("map.bottom_sheet.count_filtered_zero")
                      : t("map.client.business_count", { count: filters.visibleProducers.length })}
                  </p>
                )}
                {mapRegion && (
                  <p className="text-2xs text-fg-muted mt-0.5" data-testid="map-list-subhead">{t("map.client.subhead", { region: mapRegion })}</p>
                )}
              </div>
              {/* MEH-1110: borderless text+chevron sort control — appearance-none
                  hides the native arrow (CaretDown is the affordance); min-h-touch
                  is the AA tap floor and -my-2.5 keeps the count row compact
                  (MEH-825 pattern). Keyboard focus uses a ring (box-shadow),
                  NOT text-decoration — underline is unreliable on native <select>. */}
              {renderSortSelect("map-sort-select")}
            </div>
            {/* MEH-2014: announces the pending state for screen readers, which
                cannot see the greyed <select>. The visible way out (the origin
                tag's ✕) lives in the filter bar above (MEH-2769). */}
            {geoSortPending && (
              <p role="status" className="text-xs text-fg-muted mb-3">
                {t("map.client.sort.locating")}
              </p>
            )}
            {cardList}
          </div>
        </div>

        {/* Map pane — MEH-1010: DesktopMiniPopup retired (Airbnb bottom-popup
            anti-pattern; duplicated the sidebar). Desktop marker click now
            scrolls+highlights the matching sidebar card via
            useMapSync.handleMarkerClick. selectedProducer stays owned by
            useMapFilters — the mobile MobileSheetSelectedCard still consumes it. */}
        <div className="relative">
          {mapPane}
        </div>
      </div>

      {/* =================== MOBILE (below lg) — full map + sheet =================== */}
      <div ref={mobileShellRef} data-testid="map-mobile-shell" data-chat-hide="" data-map-shell="mobile" data-pick={showPickCard ? "on" : undefined} className="group/mapshell lg:hidden flex flex-col" style={{ height: `calc(100dvh - ${mobileTopOffset}px)`, position: "relative" }}>
        {/* In-flow category/service rail and active tags. The shared Header
            owns the phone filter trigger; city search opens within its sheet.
            This cream bar is opaque and adds no extra Header offset. */}
        <div data-testid="map-mobile-bar" className="relative shrink-0 px-3 py-2 bg-background border-b border-border">
          {/* MEH-2014: the mobile half of the clear affordance. The sort
              <select> sits in the sheet's count row (MEH-4547), and the NearMePill writes a location here,
              and a persisted fix with no way out is the failure this ticket's
              "explicit clear" requirement exists to prevent. MEH-2506: a compact
              tag on the active-filter row under the chips (FilterChipsBar),
              not a full row above them. */}
          {renderFilterChipsBar(mobileOriginTag, true)}
        </div>

        {/* Map fills the rest — MEH-3820: flex-1 under the in-flow bar (was
            MEH-933 R2's measured padding-top). No gap and no overlap whatever
            the bar's height, the tags row appearing/disappearing included (which also
            kills the documented ~10px spill the old 174 hack carried).
            MEH-945: while the cookie banner shows, reserve its footprint at the
            bottom — its own offset (MEH-1950: derived nav-clearance + 8px gap,
            ≈ safe-area + 80px at the default pill height — CookieBanner.jsx)
            plus its live --cookie-banner-h, plus a 16px clearance — so the banner
            no longer overlays the canvas. The map's own `min-h-[500px]`
            (MapComponent.jsx) would otherwise spill back under the banner on short
            phones, so it is relaxed to 0 — the shell always has a definite
            height + invalidateSize, so the MEH-30 0px guard isn't needed here.
            MEH-2524: relaxed always, not only while reserving. Restoring
            500px on dismiss spilled the canvas past the viewport on any phone
            shorter than ~750px (82px at 375x667, 22px at 393x727). Everything
            measured from the canvas bottom then sat that far too low: the
            OSM attribution (globals.css, rides the sheet edge) ended under the
            sheet and the nav pill. */}
        <div
          className="w-full flex-1 min-h-0 [&_.leaflet-container]:!min-h-0"
          // MEH-3820: globals.css reserves the banner strip from the first
          // paint while the visitor has not answered; the inline style below
          // covers a banner re-opened from the footer.
          data-map-banner-reserve=""
          style={{
            ...(cookieBannerVisible
              // MEH-2148: the 96px was CookieBanner's own offset (nav clearance
              // + its 8px gap) plus 16px of breathing room, summed by hand. Now
              // derived. The safe-area term moved INSIDE the fallback -- the var
              // already includes the inset, so keeping it outside would
              // double-count it on notched phones. Fallback total is byte-identical
              // to the old value: 72 + 8 + 16 = 96.
              //
              // MEH-2517: the same length is published as --map-pane-reserve.
              // MapPane's sheet-edge controls measure from the pane's bottom,
              // which this padding lifts off the viewport's; they subtract it
              // so the strip is not counted twice (MapPane.jsx sheetRide).
              ? { paddingBottom: MOBILE_BANNER_RESERVE, "--map-pane-reserve": MOBILE_BANNER_RESERVE }
              : {}),
          }}
        >
          {mapPane}
        </div>

        {/* MEH-970 chunk 2-lite: quiet persistent "קרוב אליי" pill — floats
            above the PEEK bottom sheet, routes to the shared handleGoToMyLocation
            (same goToMyLocation path as the filter-bar crosshair). */}
        <NearMePill onClick={handleGoToMyLocation} />

        {/* MEH-3119: the picked business, once. Sheet at PEEK → this card floats
            over the map; sheet open → the list's own active row is the
            selection and this card is not mounted. Mounted BEFORE the
            sheet so keyboard / screen-reader order reaches it before the list
            (it is `fixed`, so the order is not visual). */}
        {showPickCard && (
          <MobileSheetSelectedCard
            selectedProducer={filters.selectedProducer}
            selectedLocation={sync.selectedLocation}
            onClose={() => filters.setSelectedProducer(null)}
            onHeight={setPickCardHeight}
          />
        )}
        {/* Bottom sheet. MEH-1054 (MAP-16): loading rides the feed's initial
            fetch so the sheet shows a list skeleton instead of flashing an
            empty "0" state before the first /producers response lands. */}
        <MapBottomSheet
          snap={hints.sheetSnap}
          onSnapChange={hints.setSheetSnap}
          // MEH-2639: in the city-zero state the row below the count is the
          // FULL list, so the number has to match what is rendered.
          count={cityZero ? sortedProducers.length : filters.visibleProducers.length}
          loading={feed.loading}
          filtered={filters.hasActiveFilters}
          onResetFilters={resetEverything}
          zeroCity={cityZero ? filters.cityFilter.trim() : ""}
          nearMeEmpty={nearMeEmpty}
          hasOrigin={!!userLoc || filters.cityFilter.trim() !== ""}
          rideExtraPx={showPickCard ? pickCardHeight : 0}
          sortControl={renderSortSelect("map-sort-select-sheet", "-my-3")}
          loadError={feed.loadError}
          onRetry={feed.retry}
        >
          {/* MEH-3198: the peek row above already shows the error + «נסו שוב»;
              the list inside the sheet must not repeat them. */}
          {cloneElement(cardList, { loadError: false, onRetry: null })}
        </MapBottomSheet>
      </div>

      {/* MEH-2525: the origin chip mounts only once an origin exists, so a
          live region inside it would not exist when its text changes, and
          setting the origin was silent to screen readers. This region is
          always mounted, once for both shells (one per shell would announce
          twice), and repeats the chip's own label: no new copy. Clearing
          empties it, which assistive tech does not announce. The ✕ keeps its
          own name, so the clear action itself is still labelled. */}
      <p className="sr-only" aria-live="polite" data-testid="sort-origin-live">
        {!geoSortPending && !cityOriginPending ? originLabel : ""}
      </p>

      {/* MEH-58 Phase 3: city picker overlay for "משלוח אליי" chip when no city saved */}
      <CityPickerModal
        open={showCityPicker}
        onClose={() => setShowCityPicker(false)}
        onSelectCity={filters.handleCityPickerSelect}
      />

      {/* MEH-41: location modal — show on first visit when no city saved */}
      <LocationModal
        open={locationModalOpen}
        onClose={() => setLocationModalOpen(false)}
        onSelectCity={city => { userCityCtx.setCity(city); handleCitySearchSubmit(city); }}
        savedCity={userCityCtx.city}
        currentCity={filters.urlCity}
        onClearLocation={filters.urlCity ? () => filters.handleCityFilter("") : undefined}
        fulfillmentControl={<HomeFulfillmentChoice value={discoveryFulfillmentMode(filters.chipState)} onChange={filters.handleFulfillmentChange} />}
        afterCityControls={scopedDelivery && !discovery.orderDate ? (
          <DiscoveryLocationFilters city={filters.urlCity} days={discovery.days} onSelectDay={filters.selectDeliveryDay}
            onClearDays={() => filters.updateDiscovery({ days: [] })} />
        ) : undefined}
      />
    </>
  );
}
