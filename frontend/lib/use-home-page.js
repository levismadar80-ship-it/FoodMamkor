// @ts-check
/* eslint-disable max-lines, max-lines-per-function, max-statements, complexity, no-magic-numbers, react-hooks/set-state-in-effect, react-hooks/immutability, unicorn/consistent-function-scoping, unicorn/prefer-query-selector, unicorn/prefer-global-this, id-length */
"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useTranslations } from "next-intl";
import { forgetRecentlyViewed, getRecentlyViewedIds } from "@/lib/recently-viewed";
// eslint-disable-next-line structural/saved-city-render -- home paints it below the first screen only: the Friday strip keeps the height the server drew, the bags block comes after the businesses; the chip label does not read it
import { useUserCity, useUserCityInRender } from "@/lib/use-user-city";
import { DELIVERY_DAYS } from "@/lib/delivery-days";
import { getUserLocation, roundCoord } from "@/lib/user-location";
import { canLocate, getDeviceFix } from "@/lib/locate-city";
import { showToast } from "@/lib/toast";
import { rememberNearMe, rememberedNearMe } from "@/lib/home-near-me";
import { buildChipParams, CHIPS_CONFIG, CHIPS_DEFAULT } from "@/lib/producer-filters";
// MEH-2130: home's URL param name per axis comes from the taxonomy — the one
// place `has_delivery ⇄ ?delivery=1` is declared.
import { applyAxisToggle, homeParamFor } from "@/lib/filter-taxonomy";
import { chipsFromQuery, discoveryFulfillmentChips, readDiscoveryScope } from "@/lib/filter-url";

// Server render has no layout effects (MEH-3860 Friday mode, below).
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// MEH-2130: the axes home's chip row renders, hydrates and serializes — ONE
// list, derived from the taxonomy via CHIPS_CONFIG (the same array
// HomeProducersGrid renders). Before this, the row read CHIPS_CONFIG while
// hydration and updateURL each carried their own hand-written key list, and
// they had already drifted: `no_added_sugar` (MEH-1934) reached the row but
// neither serializer, so its URL state could not round-trip — the identical
// omission MEH-1083 fixed once for the diet keys. Deriving removes the class.
const HOME_CHIP_KEYS = CHIPS_CONFIG.map((c) => c.key);
// MEH-1774: attribute chips deep-link to /producers instead of filtering here.
// The LOCALE-AWARE router is required, not the next/navigation one imported
// above: under localePrefix "as-needed" a bare push("/producers?…") drops an
// /en session onto the default locale — the class MEH-1157 closed on the
// dashboard login redirect.
import { useRouter as useLocaleRouter } from "@/i18n/navigation";
import { trackEvent } from "@/lib/analytics";
import { isFridayMode } from "@/lib/friday-mode";
import { selectFeaturedProducer } from "@/lib/featured-producer";
import { consumeHistoryReturn, isListDepartureClick, useShownAgain } from "@/lib/route-memory";
import { findRegionForCity } from "@/data/regions";
import { ProducerDetailSchema, ProducersFeedSchema } from "@/lib/schemas";
import { CategoriesResponseSchema, StatsSchema, RandomProducerSchema } from "@/lib/api-responses";
import { producerPath } from "@/lib/producer-path";
import { useHomeFilterGate } from "@/lib/use-home-filter-gate";
import { restoreScrollTo } from "@/lib/restore-scroll";
import { stashHomeReturnPosition } from "@/lib/home-return-position";
// MEH-3080: the grid's sizes live with the server's page budget, in a module a
// Server Component can import (constants of this "use client" file reach the
// server only as client references).
import { HOME_FIRST_PAGE } from "@/lib/home-feed-budget";

// Exported so the hero's photo row (HomeHero.jsx) can skip the grid's first page.
const PAGE_SIZE = HOME_FIRST_PAGE;

// MEH-2714: the last /stats answer, kept for the life of the JS document. On a
// back-navigation the trust band used to start from its skeleton again (90px)
// and grow to 114px when /stats answered — above the reader's position, so the
// cards they returned to jumped. Seeding from this skips the skeleton on a
// return; the request still runs and refreshes it. Null on the server and on
// the first hydration render, so server and client markup agree.
let statsMemo = null;
// MEH-1387: cap the home grid at ONE "עוד בתי עסק" expansion. Once
// visibleCount hits the cap the grid swaps the load-more button for a
// link to /producers (the full listing owns deep browsing, not home).
// Exported so HomeProducersGrid can compare against visibleCount.
// MEH-3080: 24 (12 + one step of 12). The server sends exactly this many rows
// (HOME_SSR_PRODUCER_BUDGET, lib/home-feed-budget.js; HomeFeedBudget.test.jsx).
export const LOAD_MORE_CAP = PAGE_SIZE * 2;
// MEH-2714: how far the native back-restore may sit from the stash before the
// hook corrects it (a sub-card drift is the browser's own scroll anchoring).
const RESTORE_TOLERANCE_PX = 2;
// MEH-521: minimum approved count before showing numeric stats.
const STATS_DISPLAY_THRESHOLD = 5;
// MEH-1269: "קרוב אליי" geo radius (km). First pass at 15; the empty-guard
// widens to 30 once before giving up and showing all (mirrors the MEH-970
// never-blank philosophy on /map).
const GEO_RADIUS_KM = 15;
const GEO_RADIUS_KM_RETRY = 30;

/**
 * MEH-2036 — coerce an untrusted list of day values into the canonical set.
 * Drops anything outside the DELIVERY_DAYS whitelist, de-duplicates, and caps
 * at the vocabulary size, so a hand-edited `?day=a&day=a&day=…` can neither
 * 422 the API nor build an unbounded query string.
 *
 * Deliberately NOT sorted: insertion order is what the URL round-trips, and
 * the one place week-order matters (the chip label) sorts at render time
 * (ActiveFilterChip.jsx). Sorting here would make the URL churn on every
 * toggle for no user-visible gain.
 * # REUSES: backend _normalize_delivery_days (producer_listing.py) — same
 * whitelist, same dedupe, same cap; the two must not drift.
 */
function normalizeDays(values) {
  return (values || [])
    .filter((d, i, a) => DELIVERY_DAYS.includes(d) && a.indexOf(d) === i)
    .slice(0, DELIVERY_DAYS.length);
}

/**
 * The filters and chips a home URL carries, and the feed params they ask for
 * (shared or bookmarked URLs). One reader for the mount effect below and for
 * the catalog seed (MEH-4088), so the two cannot disagree on what counts as a
 * filtered load.
 * @param {string} search window.location.search
 */
/**
 * MEH-3080: the feed params for the selected categories — repeated bare
 * `category` keys (api.js paramsSerializer), the shape /producers sends;
 * nothing at all when none is selected.
 * @param {{ category: string[] }} f
 */
function categoryParams(f) {
  return f.category.length ? { category: f.category } : {};
}

/**
 * MEH-3080: a feed response's X-Total-Count, or null when it has none.
 * @param {{ headers?: Record<string, unknown> }} response
 */
function feedTotal(response) {
  const total = Number(response?.headers?.["x-total-count"]);
  return Number.isFinite(total) && total >= 0 && response?.headers?.["x-total-count"] != null ? total : null;
}

/**
 * MEH-3080: the total the grid can deliver. X-Total-Count counts the rows the
 * API has; ProducersFeedSchema drops a malformed one, so each row it dropped
 * from this page is a business the «show more» button would promise and never
 * bring. null when the header is missing (the rows are then all of it).
 */
function keptTotal(response, rows) {
  const total = feedTotal(response);
  if (total == null) return null;
  const sent = Array.isArray(response?.data) ? response.data.length : rows.length;
  return Math.max(rows.length, total - (sent - rows.length));
}

/** @param {{ delivery_city: string, delivery_days?: string[], cityIntent?: string }} filters */
function homeLocationParams(filters) {
  if (!filters.delivery_city) return {};
  if (filters.cityIntent === "nearby") return { near_city: filters.delivery_city };
  return {
    delivery_city: filters.delivery_city,
    ...(filters.delivery_days?.length ? { delivery_days: filters.delivery_days } : {}),
  };
}

function readHomeUrl(search) {
  const p = new URLSearchParams(search);
  // Map and directory write the canonical key; old home links still use
  // its short alias. Never display or fetch only half of an applied scope.
  /** @type {Record<string, boolean>} */
  const initChips = { ...CHIPS_DEFAULT, ...chipsFromQuery(p, HOME_CHIP_KEYS) };
  const initFilters = {
    // MEH-3080: a LIST of category ids — a chip of the sticky category row
    // is a group of several (lib/use-category-chips.js). An old single
    // ?category=<id> link reads as a list of one.
    category: p.getAll("category").filter(Boolean),
    delivery_city: p.get("city") || "",
    has_delivery: initChips.has_delivery,
    cityIntent: readDiscoveryScope(p).intent || "delivery",
    // Shared reader accepts both canonical delivery_days and home's day.
    delivery_days: readDiscoveryScope(p).days,
  };
  const initParams = {};
  Object.assign(initParams, categoryParams(initFilters));
  Object.assign(initParams, homeLocationParams(initFilters));
  // MEH-2036: repeated bare keys via api.js's paramsSerializer.
  Object.assign(initParams, buildChipParams(initChips));
  return { initFilters, initChips, initParams };
}

/**
 * MEH-4088: whether the server's default feed is this load's feed — a URL
 * with no filter or chip. Only then is the server's catalog handed to the
 * browser's snapshot; a filtered load fetches in the browser anyway.
 */
export function homeUrlIsDefaultFeed() {
  return Object.keys(readHomeUrl(window.location.search).initParams).length === 0;
}

/**
 * Custom hook owning the homepage's state, effects, handlers, and
 * derived values. Extracted from app/page.js (MEH-437) so the page
 * component can stay JSX-only.
 *
 * Behavior is bit-identical to the prior inline implementation:
 *   - 13 useState calls in declaration order
 *   - 7 useEffect blocks in declaration order
 *   - handlers (updateURL, loadProducers,
 *     scrollToProducers, navigateToChip, handleNearMe, handleCitySelected)
 *     close over the same state via the same reference identities they
 *     did before extraction. MEH-1774 renamed toggleChip → navigateToChip:
 *     the attribute chips stopped filtering in place and became deep-links
 *     to /producers. handleCategoryCardClick was removed in
 *     MEH-1080 — category cards are real links to /producers?category=
 *     now; the ?category= deep-link path below stays for old shared URLs.
 *   - 5 derived values (visibleProducers, hasMore,
 *     statsProducersCount, statsCategoriesCount, statsLoaded)
 *     — was 7; MEH-1688 dropped newestProducers with the section it fed.
 *   - 2 thin adapter callbacks (handleClearCategory, handleLoadMore)
 *     wrap inline JSX-side calls so the producers grid component
 *     does not need setFilters / setVisibleCount / loadProducers /
 *     buildChipParams / updateURL injected as separate props.
 */
/**
 * MEH-1832 chunk 1: `initialData` is the server-fetched first paint. When it is
 * present the hook seeds its state from it and SKIPS the first client fetch;
 * when it is null (backend blip, or any caller that does not pass it) every
 * path below behaves exactly as it did before this change.
 *
 * MEH-3080: the server sends at most the page budget of rows
 * (lib/home-feed-budget.js), so `initialProducersTotal` (its X-Total-Count) is
 * how many there are, and `initialFeatured` is the «היכרות» pick it made over
 * the whole list. Without them (a caller that passes only rows) the rows are
 * taken as the whole list, as before.
 *
 * @param {{initialProducers?: object[]|null, initialCategories?: object[]|null, initialStats?: object|null, initialProducersTotal?: number|null, initialFeatured?: object|null}} [initialData]
 */
export function useHomePage({
  initialProducers = null,
  initialCategories = null,
  initialStats = null,
  initialProducersTotal = null,
  initialFeatured = undefined,
} = {}) {
  const { user } = useAuth();
  // MEH-1288: real navigation to a random producer page (a page change, unlike
  // the MEH-1293 same-URL History-API mirroring below — push is correct here).
  const router = useRouter();
  // MEH-1774: locale-preserving push for the chip deep-link (see import note).
  const localeRouter = useLocaleRouter();
  // MEH-3139: the old flat-key remap is gone; callers pass next-intl keys.
  const t = useTranslations();
  // MEH-2714: set once by the mount effect — read by the scroll restore below.
  // MEH-2863: home is kept alive on Back (React Activity), so the mount effect
  // below runs again when it is shown again. Train 11 (v1.5.47) caught one
  // step of it that must not run then: see «recently viewed» in that effect.
  const shownAgain = useShownAgain();
  const [producers, setProducers] = useState(initialProducers ?? []);
  // MEH-3080: how many businesses the current feed has — X-Total-Count, which
  // may be more than the rows held (the server's page budget; the API's
  // 100-row page). Null: the rows are the whole feed. The counter, «show
  // more» and the link at the cap read this, not producers.length.
  // MEH-4239: the params of the list on screen ({} = the whole list, which the
  // server may have rendered), so the filter panel counts over the same list.
  const [listParams, setListParams] = useState({});
  const [producersTotal, setProducersTotal] = useState(
    /** @type {number|null} */ (initialProducers && Number.isFinite(initialProducersTotal) ? initialProducersTotal : null),
  );
  // MEH-3080: the server's «היכרות» pick, made over the whole list, while the
  // grid holds the server's cut rows. A client fetch clears it (undefined), and
  // the pick is made over the rows that fetch brought, as before. Null is a
  // real answer: nothing to feature.
  const [featuredSeed, setFeaturedSeed] = useState(initialProducers ? initialFeatured : undefined);
  // MEH-1487: region fallback — { regionName, producers } when a delivery_city
  // filter returned 0 AND the city belongs to a region in data/regions.js;
  // null otherwise. Drives the "בתי עסק שמגיעים לאזור" section in the empty state.
  const [regionFallback, setRegionFallback] = useState(null);
  const [categories, setCategories] = useState(initialCategories ?? []);
  // MEH-517: static SSR-safe defaults — browser APIs (window.location.search,
  // sessionStorage) are read in the initial useEffect below to avoid React
  // #418 hydration mismatches caused by lazy initializers running on the client
  // but not on the server.
  // MEH-1645: delivery_day — a refinement of the delivery_city filter (one
  // canonical Hebrew day, lib/delivery-days.js). Only meaningful WITH a city:
  // the day row is progressive-disclosure UI, so a day can never be set
  // without a city, and clearing the city clears the day.
  // MEH-2036: now `delivery_days`, an ARRAY (multi-select OR). Every invariant
  // above is unchanged — the set still cannot exist without a city and still
  // falls with it; only its cardinality widened.
  const [filters, setFilters] = useState({ category: [], delivery_city: "", has_delivery: false, delivery_days: [], cityIntent: "delivery" });
  // MEH-23 — persist visibleCount + scrollY across navigations so the
  // "Load more" expansion isn't lost when a user opens a producer and
  // returns via the back button. Read on mount only; subsequent changes
  // flow through the setter below.
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  // MEH-607: `null` initial = "not yet fetched". After /stats resolves, value
  // is the response object (or `{}` on error so derived selectors stay safe).
  // ADR-046 (13/12): the trust band's count line is gone; the stats feed the
  // secondary counters only.
  // MEH-4063: when the server shell read /stats, that answer is the first
  // render on both sides (so the markup agrees) and the skeleton never shows.
  // The request below still runs and replaces it.
  const [stats, setStats] = useState(
    // A later visit in the same tab has a fresher answer than the cached shell.
    () => (typeof window === "undefined" ? null : statsMemo) ?? initialStats,
  );
  // MEH-1832: with a server-supplied feed there is nothing in flight, so the
  // grid must NOT open on the skeleton — otherwise the server HTML contains
  // skeletons where the cards should be and the whole SSR win is invisible.
  // The skeleton still reserves the same space on the no-server-data path.
  const [producersLoading, setProducersLoading] = useState(!initialProducers);
  // MEH-3887: a filtered URL holds a skeleton until its own list lands, so the
  // server's default list is never swapped under the reader.
  useHomeFilterGate(producersLoading);
  // MEH-1269: geoLoading is now real — true while getCurrentPosition + the geo
  // fetch are in flight, so the home location control's home.location.searching ("בחיפוש…")
  // spinner actually shows (previously a dead const with no setter).
  const [geoLoading, setGeoLoading] = useState(false);
  // MEH-1269: {lat, lng} while a geographic "קרוב אליי" filter is active, else
  // null. Drives the dismissible ActiveFilterChip above the grid. Mutually
  // exclusive with filters.delivery_city (the explicit city-choice mode).
  const [geoFilter, setGeoFilter] = useState(null);
  // MEH-1282 (GAP A): persistent flag set when a "קרוב אליי" search finds nothing
  // at either radius and falls back to the full list. The MEH-1269 toast alone
  // was too transient — its final state (chip cleared, full list shown) read as
  // "nothing happened". This drives a persistent inline notice in the grid.
  // Cleared on the next successful geo search, city choice, or any chip/category
  // /location filter action.
  const [geoEmptyNotice, setGeoEmptyNotice] = useState(false);
  // MEH-1259: organic chip removed from the home filter row (self-declared
  // organic is no longer a public filter — חוק תוצרת אורגנית 2005).
  // MEH-2130: the full default rather than a three-key subset. Replaced on
  // mount by the URL hydration below either way, but a partial initial state
  // meant `chips` briefly disagreed with the row being rendered from it.
  const [chips, setChips] = useState(CHIPS_DEFAULT);
  // MEH-2173: the FilterSheet's open state. Per-instance, exactly like /map's
  // (FilterChipsBar.jsx) and /producers' (ProducersClient.jsx:156).
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [recentlyViewed, setRecentlyViewed] = useState([]);
  // MEH-3080: the strip sits near the top now and keeps empty frames until
  // this is true, so the page below does not move when the cards arrive.
  const [recentlyViewedSettled, setRecentlyViewedSettled] = useState(false);
  const [showNewUserHint, setShowNewUserHint] = useState(false);
  const userCity = useUserCityInRender();
  const { setCity: setUserCity } = useUserCity();
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  // MEH-3860: null = not known yet (server HTML and hydration); CSS on
  // data-friday-mode shows the right hero line and strip slot meanwhile. It is
  // decided in a layout effect, so the swap to the real strip lands before the
  // next paint, and the <html> flag follows the clock while the page is open.
  const [fridayMode, setFridayMode] = useState(/** @type {boolean | null} */ (null));

  useIsomorphicLayoutEffect(() => {
    const sync = () => {
      const on = isFridayMode();
      document.documentElement.toggleAttribute("data-friday-mode", on);
      setFridayMode(on);
    };
    sync();
    const tid = setInterval(sync, 60 * 1000);
    return () => clearInterval(tid);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line no-restricted-syntax -- measured with a returning visitor in e2e/flows/50-returning-visitor-no-shift.spec.ts (MEH-3858)
    if (typeof window !== "undefined" && !localStorage.getItem("recently_viewed") && !localStorage.getItem("favorite_hint_shown")) {
      setShowNewUserHint(true);
    }
  }, []);

  useEffect(() => {
    if (!showNewUserHint) return;
    const onStorage = () => {
      // eslint-disable-next-line no-restricted-syntax -- measured with a returning visitor in e2e/flows/50-returning-visitor-no-shift.spec.ts (MEH-3858)
      if (localStorage.getItem("favorite_hint_shown")) setShowNewUserHint(false);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [showNewUserHint]);

  useEffect(() => {
    // MEH-517: read browser APIs on mount (moved from useState lazy initialisers).
    const { initFilters, initChips, initParams } = readHomeUrl(window.location.search);
    // MEH-2714: the expanded grid and the scroll position are restored by the
    // layout effects below (before the first paint, MEH-3983), not here.
    setFilters(initFilters);
    setChips(initChips);

    // Rule-19: validate the shape before trusting it; on parse failure
    // keep categories empty (same as the network-error branch below).
    // MEH-1832: skipped when the server already supplied them.
    if (!initialCategories) {
      api
        .get("/categories")
        .then((r) => {
          const parsed = CategoriesResponseSchema.safeParse(r.data);
          setCategories(parsed.success ? parsed.data : []);
        })
        .catch(() => {});
    }
    // Apply any filters + chips already in the URL on first load (shared/
    // bookmarked URLs): initParams, read above with the filters.
    // MEH-1832: the server fetched the DEFAULT feed only. A bookmarked or
    // shared URL carrying a category / city / day / chip needs a filtered
    // fetch that the server never made, so the skip is conditional on there
    // being no params — not merely on initialProducers being present.
    const serverCoversThisLoad = Boolean(initialProducers) && Object.keys(initParams).length === 0;
    // Sapir 13/12 (#6455, kept on the 6576 design 19/12): a visitor who left
    // the page on «קרוב אליי» comes back to the businesses near her, from the
    // fix she already gave (no prompt), only with no filter in the URL. The
    // near list replaces the default one after load, in the same slot.
    const nearMe = Object.keys(initParams).length === 0 ? rememberedNearMe() : null;
    if (nearMe) {
      setGeoFilter(nearMe);
      loadProducersGeo(nearMe.lat, nearMe.lng, initChips, { allowExpansion: true, filtersState: initFilters, quiet: true });
    } else if (!serverCoversThisLoad) {
      loadProducers(initParams);
    }
    // MEH-607: on error, set `{}` (not leave `null`) so statsLoaded flips
    // true and the skeleton dismisses (CLS-safe — skeleton bridged the gap).
    // MEH-879/881: with stats `{}` the trust band shows the verification
    // LEAD alone (home.trust.lead); the count secondary stays hidden
    // because showStatsCounter is false (< threshold).
    // Rule-19: a malformed /stats payload degrades to {} the same way as the
    // network-error branch — lead-only, never crashes the counter.
    api
      .get("/stats")
      .then((r) => {
        const parsed = StatsSchema.safeParse(r.data);
        statsMemo = parsed.success ? parsed.data : {};
        setStats(statsMemo);
      })
      .catch(() => setStats({}));
    // MEH-2863 · v1.5.47: Back from a business page shows the strip she left.
    // Since MEH-3080 «צפית לאחרונה» sits ABOVE the list, and the business she
    // just opened is now in storage: re-reading it here added the strip (or a
    // card) above the list on Back, and the list under her finger moved down
    // (262px on WebKit 390, which has no scroll anchoring —
    // 58-back-keeps-the-list, train 11 run 12/12). The next visit reads it.
    if (shownAgain("mount")) return;
    // Task 13 + MEH-11: load recently viewed producer IDs from
    // localStorage. The helper applies a 7-day TTL and gracefully
    // ignores legacy storage shapes.
    const ids = getRecentlyViewedIds();
    if (ids.length > 0) {
      // MEH-3080: ids the server answers 404 for are forgotten, so the
      // strip reserves room for them once at most. Use the public UUID
      // view even in an admin/owner session: previews are not discovery.
      const gone = [];
      Promise.all(
        ids.map((id) =>
          api
            .get(`/producers/${id}`, /** @type {any} */ ({ _noAuth: true, skipAuthRefresh: true }))
            // Rule-19: a malformed producer is dropped (null), then
            // filtered out by `.filter(Boolean)` below — never rendered.
            .then((r) => {
              const parsed = ProducerDetailSchema.safeParse(r.data);
              return parsed.success ? parsed.data : null;
            })
            .catch((err) => {
              if (err?.response?.status === 404) gone.push(id);
              return null;
            }),
        ),
      ).then((results) => {
        forgetRecentlyViewed(gone);
        setRecentlyViewed(results.filter(Boolean));
        setRecentlyViewedSettled(true);
      });
    } else {
      setRecentlyViewedSettled(true);
    }
  }, []);

  // MEH-23 — write visibleCount + scrollY to sessionStorage whenever
  // the user expands the list or scrolls. Cheap: debounced via the
  // browser's scroll passive listener; storage writes are string ops.
  useEffect(() => {
    try {
      window.sessionStorage.setItem("home_visible_count", String(visibleCount));
    } catch {
      // private mode — ignore
    }
  }, [visibleCount]);

  // Restore the grid size and the scroll position on a history return (back /
  // forward / reload), BEFORE the first paint.
  //
  // MEH-2714: only on a history return. The stash used to be written on
  // `pagehide` alone, which never fires on a client-side navigation, so a value
  // left by an earlier reload was restored on a plain logo click — the reader
  // landed mid-page (measured: scrollY 1500 instead of 0). A fresh arrival —
  // the logo, the bottom nav — starts at the first page and at the top.
  //
  // MEH-3983: both steps are layout effects. They used to run in the mount
  // useEffect plus two requestAnimationFrames, i.e. AFTER the returning page
  // had painted: whenever the browser's own restore fell short (Safari restores
  // against the page being left, and a business page shorter than the grid
  // clamps it), the reader saw a frame of the wrong place, then a jump — the
  // "flash" on Back. A state update from a layout effect re-renders before the
  // browser paints, so the expanded grid and the corrected position reach the
  // screen in the same frame.
  // DO NOT move these back to useEffect / requestAnimationFrame (MEH-3983).
  const pendingRestoreRef = useRef(/** @type {{ y: number, count: number } | null} */ (null));
  useIsomorphicLayoutEffect(() => {
    // This runs on a kept-alive page being shown again too; consume the new
    // history step each time instead of only on the first mount.
    if (!consumeHistoryReturn()) return;
    // eslint-disable-next-line no-restricted-syntax -- a different URL has a different history offset
    const savedUrl = window.sessionStorage?.getItem("home_return_url");
    if (savedUrl && savedUrl !== window.location.pathname + window.location.search) return;
    // eslint-disable-next-line no-restricted-syntax -- restore the visible cards only on history return
    const savedCount = Number(window.sessionStorage?.getItem("home_visible_count"));
    // eslint-disable-next-line no-restricted-syntax -- restores the grid and scroll on Back only, the state the visitor left (MEH-1387)
    const savedY = Number(window.sessionStorage?.getItem("home_scroll_y"));
    // MEH-1387: clamp a restored count to the cap — sessions saved before the
    // cap existed (or tampered values) must not restore an over-cap grid.
    const count = Number.isFinite(savedCount) && savedCount >= PAGE_SIZE ? Math.min(savedCount, LOAD_MORE_CAP) : PAGE_SIZE;
    if (Number.isFinite(savedY) && savedY > 0) {
      pendingRestoreRef.current = { y: savedY, count };
      // The restore belongs to this mount's commits only (the re-render queued
      // below runs before the next task). If the count never arrives — a
      // filter reset it — drop it rather than fire it on a later «load more».
      setTimeout(() => {
        pendingRestoreRef.current = null;
      }, 0);
    }
    if (count !== PAGE_SIZE) setVisibleCount(count);
  }, []);
  useIsomorphicLayoutEffect(() => {
    const pending = pendingRestoreRef.current;
    // Wait for the commit that renders the restored grid size: scrolling
    // against the first page only would be clamped by its shorter height.
    if (!pending || visibleCount !== pending.count) return;
    pendingRestoreRef.current = null;
    // MEH-2714: the browser restores the position itself on a back step
    // (Lenis, mounted in the root layout, is off on touch screens and only
    // smooths wheel input — it does not take part in that restore); step in
    // only when it fell short. Overriding a correct native restore shifted the
    // reader's card by 24px in the 375 measurement.
    if (Math.abs(window.scrollY - pending.y) > RESTORE_TOLERANCE_PX) restoreScrollTo("home", pending.y);
  }, [visibleCount]);

  // Stash scrollY just before the user navigates away (pagehide fires
  // on both bfcache + hard unload). Read-back happens on next mount.
  useEffect(() => {
    const stash = () => stashHomeReturnPosition();
    window.addEventListener("pagehide", stash);
    // MEH-2714: a client-side navigation (a card or nav link) never fires
    // pagehide, so the stash was stale on every back step. Stash on the click
    // itself, capture phase, before the router moves anything. Not on unmount:
    // by then the router may already have scrolled for the next page (measured
    // 645 written for a reader who left at 1145).
    // Bare business-card taps also navigate; chips, save and load-more do not.
    const stashOnLink = (e) => {
      if (!isListDepartureClick(e)) return;
      const link = e.target instanceof Element ? e.target.closest('[data-testid="home-minimap"] a[href]') : null;
      const opensMap = link instanceof HTMLAnchorElement && /^\/(?:en\/)?map\/?$/.test(link.pathname);
      stashHomeReturnPosition(opensMap ? "map" : null);
    };
    document.addEventListener("click", stashOnLink, true);
    return () => {
      window.removeEventListener("pagehide", stash);
      document.removeEventListener("click", stashOnLink, true);
    };
  }, []);

  // Rebuild the URL from the full filter + chip state. Both args are
  // optional — omit to use current state values.
  const updateURL = (newFilters, nextChips) => {
    if (typeof window === "undefined") return;
    const f = newFilters ?? filters;
    const c = nextChips ?? chips;
    const p = new URLSearchParams();
    f.category.forEach((id) => p.append("category", id)); // MEH-3080: repeated keys
    if (f.delivery_city) p.set("city", f.delivery_city);
    if (f.delivery_city && f.cityIntent === "nearby") p.set("city_intent", "nearby");
    // MEH-1645: day serialized only beside its city (never a day-only URL).
    // MEH-2036: append (not set) so the set round-trips as repeated ?day= keys
    // — the same shape the hydration above reads with getAll.
    if (f.delivery_city) (f.delivery_days || []).forEach((d) => p.append("day", d));
    // MEH-1259: organic param no longer written — chip + filter removed.
    // MEH-1083: diet keys were missing from the serializer — param names
    // match the chip keys (delivery stays the legacy short name, declared once
    // as `homeParam` on the has_delivery axis).
    // MEH-2130: the exact mirror of the hydration loop above, over the same
    // key list — so a URL home writes is a URL home can read back, by
    // construction rather than by two lists happening to agree.
    for (const key of HOME_CHIP_KEYS) {
      if (c[key]) p.set(homeParamFor(key), "1");
    }
    const qs = p.toString();
    // MEH-1293: mirror to the URL via the shallow History API, NOT router.replace.
    // A router.replace — even to the SAME URL (geo lat/lng are intentionally NOT
    // persisted, so a geo apply produces an identical qs) — issues an RSC
    // round-trip that invalidates the router cache and lands mid-scroll, killing
    // the near-me smooth scroll (Phase 0: 1 ?_rsc per click; ×5 mash → scroll
    // interrupted, grid left the viewport). Same-URL guard + window.location
    // (locale-safe on /en, fixes the old hardcoded "/" locale drop).
    // REUSES: frontend/app/[locale]/events/EventsClient.jsx:159-170 (MEH-1085 DISC-08).
    const current = window.location.search.replace(/^\?/, "");
    if (qs === current) return;
    const path = window.location.pathname;
    window.history.replaceState(null, "", qs ? `${path}?${qs}` : path);
  };

  // MEH-1487 region fallback read, shared by loadProducers and the effect
  // below. Resolves { city, regionName, producers } (an empty list when the
  // region has none or the read failed), or null when the city has no region.
  const fetchRegionFallback = (city) => {
    const region = findRegionForCity(city);
    if (!region) return Promise.resolve(null);
    return api
      .get("/producers", { params: { delivery_cities: region.cities } })
      .then((r) => {
        const parsed = ProducersFeedSchema.safeParse(r.data);
        return { city, regionName: region.name, producers: parsed.success ? parsed.data : [] };
      })
      .catch(() => ({ city, regionName: region.name, producers: [] }));
  };

  // MEH-3080: one setter for a feed the browser fetched: the rows, how many the
  // API says there are (its X-Total-Count; missing → the rows are all of it),
  // and the server's featured pick no longer applies.
  const showFeed = (rows, total) => {
    setProducers(rows);
    setProducersTotal(Number.isFinite(total) && total >= rows.length ? total : null);
    setFeaturedSeed(undefined);
  };

  const loadProducers = (params = {}) => {
    setProducersLoading(true);
    setListParams(params);
    api
      .get("/producers", { params })
      .then((r) => {
        // Rule-19: validate the home grid feed (NOT the map feed — that's
        // MEH-779). On parse failure show an empty grid rather than
        // crashing on a malformed row.
        const parsed = ProducersFeedSchema.safeParse(r.data);
        const rows = parsed.success ? parsed.data : [];
        const total = parsed.success ? keptTotal(r, rows) : null;
        // MEH-3821: an empty city result waits for its region fallback and
        // lands with it. Committing the empty grid first showed the one-line
        // "no delivery" note, then the fallback grid a moment later — the
        // section collapsed and grew back and moved the mini-map (≈ 0.4 CLS).
        if (rows.length === 0 && params.delivery_city) {
          return fetchRegionFallback(params.delivery_city).then((fallback) => ({ rows, total, fallback }));
        }
        return { rows, total, fallback: undefined };
      })
      .then(({ rows, total, fallback }) => {
        if (fallback !== undefined) setRegionFallback(fallback);
        showFeed(rows, total);
        // Only reset visibleCount when the user actually changed filters
        // (i.e. was given `params`). The initial load and the back-from-
        // producer load should keep the restored visibleCount.
        if (Object.keys(params).length > 0) {
          setVisibleCount(PAGE_SIZE);
        }
      })
      .catch(() => {})
      .finally(() => setProducersLoading(false));
  };

  // MEH-1487: region fallback. When an explicit delivery_city filter returns
  // zero results AND the city belongs to a region, fetch the businesses that
  // deliver anywhere in that region (delivery_cities=<region cities>) and
  // surface them as an editorial discovery section in the empty state.
  // Editorial framing only — NOT a delivery-eligibility check.
  useEffect(() => {
    const city = filters.delivery_city;
    if (producersLoading) return;
    if (!city || filters.cityIntent === "nearby" || producers.length > 0) {
      setRegionFallback(null);
      return;
    }
    // MEH-3821: loadProducers already brought this city's fallback with the
    // empty result — don't read it again. `regionFallback` is deliberately not
    // a dependency: it is this dedupe guard only, and the effect must run on a
    // new result or city, not on its own write.
    if (regionFallback?.city === city) return;
    let cancelled = false;
    fetchRegionFallback(city).then((fallback) => {
      if (!cancelled) setRegionFallback(fallback);
    });
    return () => {
      cancelled = true;
    };
  }, [producers, producersLoading, filters.delivery_city, filters.cityIntent]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sapir 11/12: the home category tiles filter in place again, through
  // handleCategorySelect (HomeCategoryGrid.jsx, inside HomeProducersGrid). The
  // ?category= deep-link support (initFilters + updateURL + the grid's
  // active pill/clear) is kept for backward compat with old shared URLs.

  // MEH-2411: handleWhatsAppClick removed — it posted to
  // /home-products/{id}/whatsapp-click, a router unmounted since MEH-1406
  // (brand LOCK), and nothing on the page called it.

  const scrollToProducers = () => {
    document.getElementById("producers-grid")?.scrollIntoView({ behavior: "smooth" });
  };

  // MEH-1774: an attribute chip is a DEEP-LINK, not an in-place filter. One
  // canonical filtering surface — /producers owns the attribute axis (Baymard:
  // attribute filtering is a product-list capability; home is the entry layer),
  // so a tap navigates there with the filter already applied instead of
  // filtering the home grid. Same shape MEH-1080 gave the category cards.
  //
  // The param is built HERE and NOT via buildChipParams, deliberately:
  // buildChipParams emits a boolean `true` (producer-filters.js:38) while
  // ProducersClient.initChipsFromParams tests `get(chip.key) === "1"`
  // (ProducersClient.jsx:53). Reusing it would produce `?vegan=true`, and the
  // chip would stay dark on arrival with no error anywhere — a silent failure.
  //
  // No key-mapping table is needed and one would be dead code: initChipsFromParams
  // iterates the SAME CHIPS_CONFIG array this row renders from, so `?<chip.key>=1`
  // round-trips for all 7 keys by construction — `has_delivery` included. The
  // `?delivery=1` short name is home's OWN serializer (updateURL below) and is
  // deliberately untouched here: home's reading of attribute params is out of
  // scope for this ticket (MEH-1083).
  // MEH-1826: the hop also carries the ACTIVE LOCATION CONTEXT. Before this,
  // "עסקים באזור ירושלים · יום שישי" on home became a bare ?has_delivery=1 on
  // arrival — Baymard's scope-jumping anti-pattern, where crossing a surface
  // silently widens the result set and reads as "I left the place I was in".
  //
  // The param NAMES here are /producers' names, not home's, and the two do NOT
  // agree — this is the trap the ticket flagged as "verify, do not assume":
  //   home's own serializer (updateURL below)  writes  ?city= + ?day= (xN)
  //   ProducersClient hydrates (post-MEH-2036)  reads  ?city= + ?delivery_days= (xN)
  //                                             (+ ?delivery_day= for back-compat)
  // Emitting home's `day` here would be silently dropped on arrival: the value
  // is well-formed, no error fires anywhere, and the day filter simply is not
  // applied. Verified against the merged MEH-1825 code, ProducersClient.jsx:89.
  //
  // The day is nested INSIDE the city branch on purpose. It mirrors the
  // precondition /producers enforces on hydration (a day with no city is
  // dropped there), so a day-without-city URL is never even constructed rather
  // than being constructed and then discarded on the far side.
  const navigateToChip = (key) => {
    // MEH-1282: still a filter action — clear the geo-empty notice before leaving,
    // so a back-navigation doesn't land on a stale near-me notice.
    setGeoEmptyNotice(false);
    trackEvent("home_chip_navigate", { chip: key });
    const params = new URLSearchParams();
    params.set(key, "1");
    if (filters.delivery_city) {
      params.set("city", filters.delivery_city);
      // MEH-2036: the plural param name, appended once per day. This is the
      // exact line the MEH-1826 note above is about — /producers reads
      // `delivery_days` (ProducersClient.jsx), NOT home's own `day`, and a
      // wrong name here is dropped in silence with no error anywhere. Verified
      // end-to-end against ProducersClient's hydration, not assumed.
      (filters.delivery_days || []).forEach((d) => params.append("delivery_days", d));
    }
    localeRouter.push(`/producers?${params.toString()}`);
  };

  // MEH-1269: geographic listing fetch with a one-shot empty-guard. Runs the
  // GEO_RADIUS_KM query; on zero rows it widens ONCE to GEO_RADIUS_KM_RETRY; if
  // STILL empty it drops the geo filter and reloads the full (non-geo) listing
  // with a toast — the grid is never left blank without a message (mirrors the
  // MapClient.jsx MEH-970 never-blank philosophy). Owns producersLoading +
  // geoLoading for the whole sequence.
  //
  // MEH-2180 changes two things and nothing else.
  //
  // (1) `chipsState` is a PARAMETER. It used to read the `chips` this function
  //     closes over, which is the state as of the last render — fine for the
  //     near-me paths (nothing sets chips there), and wrong the moment
  //     applyChips calls in, because `setChips(next)` has not landed yet. The
  //     caller passes what it means; the default keeps the near-me call sites
  //     honest rather than silently one render behind.
  //
  // (2) `allowExpansion` gates the radius widening, the drop-to-unfiltered
  //     fallback and the toast — the whole "we found nothing nearby, here is
  //     everything instead" sequence. That belongs to an explicit «קרוב אליי»
  //     press, where the reader asked for proximity and an empty answer is
  //     useless to her. It does NOT belong to an attribute toggle under an
  //     already-active geo filter: there, zero is a real and informative
  //     answer ("no vegan businesses near you"), and silently widening the
  //     radius or dropping the location would answer a question she did not
  //     ask, while the chip still claims she is filtering by location.
  //     Sapir's decision, 26/08.
  // MEH-3080: `filtersState` is an option for the same stale-closure reason as
  // `chipsState`: a category tap calls this before setFilters has landed.
  const loadProducersGeo = (lat, lng, chipsState = chips, { allowExpansion = true, filtersState = filters, quiet = false } = {}) => {
    setGeoLoading(true);
    setProducersLoading(true);
    const chipParams = buildChipParams(chipsState);
    const catParam = categoryParams(filtersState);
    const fetchAtRadius = (radius) =>
{
      const params = { lat, lng, radius_km: radius, ...catParam, ...chipParams };
      setListParams(params);
      return api
        .get("/producers", { params })
        .then((r) => {
          const parsed = ProducersFeedSchema.safeParse(r.data);
          return parsed.success ? { rows: parsed.data, total: keptTotal(r, parsed.data) } : { rows: [], total: null };
        });
    };
    fetchAtRadius(GEO_RADIUS_KM)
      .then((page) =>
        page.rows.length > 0 || !allowExpansion ? page : fetchAtRadius(GEO_RADIUS_KM_RETRY)
      )
      .then(({ rows, total }) => {
        if (rows.length > 0) {
          // MEH-1282: a successful geo search clears any prior empty notice.
          setGeoEmptyNotice(false);
          showFeed(rows, total);
          setVisibleCount(PAGE_SIZE);
          return;
        }
        // MEH-2180: an attribute change under an active geo filter. Zero is the
        // answer, not a failure to find one — render the ordinary empty grid and
        // leave the radius, the geo filter and the toast alone.
        if (!allowExpansion) {
          showFeed([], 0);
          setVisibleCount(PAGE_SIZE);
          return;
        }
        // Empty even at the widened radius → abandon geo, show everything.
        setGeoFilter(null);
        rememberNearMe(false);
        // Sapir 13/12 (Wolt / Airbnb never leave an empty page): «כולם», but
        // the nearest first (sort=distance has no radius, MEH-1829), so the
        // top of the list is still the best answer to «קרוב אליי».
        loadProducers({ ...catParam, ...chipParams, sort: "distance", lat, lng });
        // A remembered «קרוב אליי» (mount, quiet) pops no toast on load.
        if (!quiet) showToast.info(t("home.producers.geo_empty"));
        // MEH-1282 (GAP A): persist the outcome inline — the toast alone left
        // the final state indistinguishable from "nothing happened".
        setGeoEmptyNotice(true);
      })
      .catch(() => {})
      .finally(() => {
        setProducersLoading(false);
        setGeoLoading(false);
      });
  };

  // MEH-1269: apply the geo filter's shared side effects — clear the (mutually
  // exclusive) city filter, stash {lat,lng} for the chip, refresh the URL
  // (lat/lng are intentionally NOT persisted — over-engineering guard), and
  // scroll to the grid.
  const applyGeoFilter = ({ lat, lng }, scroll = true) => {
    // MEH-1645: the day rides the city filter — geo mode clears both.
    const newFilters = { ...filters, delivery_city: "", delivery_days: [] };
    setFilters(newFilters);
    setGeoFilter({ lat, lng });
    rememberNearMe(true);
    updateURL(newFilters);
    if (scroll) document.getElementById("producers-grid")?.scrollIntoView({ behavior: "smooth" });
  };

  // A fresh, explicit near-me choice is not a saved delivery destination.
  // The dialog owns cancellation: late GPS callbacks must not override a city
  // chosen while waiting or change filters after the user dismisses the sheet.
  /** @param {{ signal?: AbortSignal, scroll?: boolean }} [options] */
  const handleNearMe = ({ signal, scroll = true } = {}) => {
    if (signal?.aborted) return Promise.resolve("cancelled");
    // Preserve the legacy behavior for entry points without an inline picker.
    if (!signal && geoFilter) {
      scrollToProducers();
      return Promise.resolve("ok");
    }
    const cached = !signal && getUserLocation();
    if (cached) {
      applyGeoFilter(cached, scroll);
      loadProducersGeo(cached.lat, cached.lng, chips, { allowExpansion: true });
      return Promise.resolve("ok");
    }
    if (!canLocate()) {
      if (!signal) setLocationModalOpen(true);
      return Promise.resolve("failed");
    }
    setGeoLoading(true);
    return new Promise((resolve) => {
      let settled = false;
      const cancel = () => {
        if (settled) return;
        settled = true;
        setGeoLoading(false);
        resolve("cancelled");
      };
      signal?.addEventListener("abort", cancel, { once: true });
      const done = (fix) => {
        signal?.removeEventListener("abort", cancel);
        if (settled || signal?.aborted) return;
        settled = true;
        if (!fix || "error" in fix) {
          setGeoLoading(false);
          const denied = fix?.error === "denied";
          if (!signal) {
            if (denied) setLocationModalOpen(true);
            else showToast.info(t("home.hero.geo_failure"));
          }
          resolve(denied ? "denied" : "failed");
          return;
        }
        // MEH-3219 (B17): round before it is sent to the API. getDeviceFix
        // keeps the (rounded) fix, so card distance labels light up
        // (ProducerCard.jsx reads it via useUserLocation), unless the user
        // dismissed the sheet while waiting (shouldKeep).
        const lat = roundCoord(fix.lat);
        const lng = roundCoord(fix.lng);
        applyGeoFilter({ lat, lng }, scroll);
        loadProducersGeo(lat, lng, chips, { allowExpansion: true });
        resolve("ok");
      };
      getDeviceFix({ maximumAge: 0, timeout: 10000 }, { shouldKeep: () => !signal?.aborted })
        .then(done, () => done(null));
    });
  };

  const handleCitySelected = (city, { scroll = true, intent = "delivery" } = {}) => {
    setUserCity(city);
    // MEH-1269: an explicit city choice exits geo mode (chip swaps geo → city).
    setGeoFilter(null);
    rememberNearMe(false);
    // MEH-1282: a city choice supersedes the empty-near-me notice.
    setGeoEmptyNotice(false);
    const newFilters = { ...filters, delivery_city: city, cityIntent: intent, delivery_days: intent === "nearby" ? [] : filters.delivery_days };
    setFilters(newFilters);
    updateURL(newFilters);
    // MEH-1645: an active day refinement survives a city switch — it is an
    // explicit choice, visible in the chip, and re-applies to the new city.
    loadProducers({
      ...categoryParams(newFilters), // MEH-3080: a city keeps the category
      ...homeLocationParams(newFilters),
      ...buildChipParams(chips),
    });
    if (scroll) document.getElementById("producers-grid")?.scrollIntoView({ behavior: "smooth" });
  };

  // MEH-1645: set / toggle-off the delivery-day refinement. Selecting the
  // active day again clears it.
  //
  // MEH-1771: the day row is now ALWAYS rendered (ghost state without a
  // city), so this is reachable with no city set. A day still requires a
  // city — filtering by day alone returns meaningless results — so instead
  // of the old silent `return`, ask for the missing precondition: open the
  // LocationModal. Same modal handleDeliveryCta opens, and its onSelectCity
  // IS handleCitySelected, so the pick flows through the one existing path;
  // no new city-application path is introduced here.
  const handleDaySelected = (day) => {
    if (!filters.delivery_city) {
      setLocationModalOpen(true);
      return;
    }
    setGeoEmptyNotice(false);
    // MEH-2036: SET-TOGGLE. Tapping an inactive day adds it; tapping an active
    // one removes ONLY that day and leaves the rest of the selection standing.
    // Order is append-on-add, so the URL is stable under re-toggling.
    const current = filters.delivery_days || [];
    const next = current.includes(day)
      ? current.filter((d) => d !== day)
      : normalizeDays([...current, day]);
    const newFilters = { ...filters, delivery_days: next, cityIntent: "delivery" };
    setFilters(newFilters);
    updateURL(newFilters);
    trackEvent("delivery_days_filter", { count: next.length });
    loadProducers({
      ...categoryParams(newFilters), // MEH-3080
      ...homeLocationParams(newFilters),
      ...buildChipParams(chips),
    });
  };

  // MEH-2036: drop the WHOLE day set at once. handleDaySelected toggles a
  // single day, which was enough to mean "clear" when the axis held at most
  // one — with a set it is not, so the empty-state "הסירי את סינון היום" CTA
  // needs its own handler rather than N toggles (which would also fight React
  // state batching). The city is deliberately untouched: the day is the
  // narrowest filter and the point of the CTA is to relax ONLY it.
  const handleClearDays = () => {
    if (!filters.delivery_days.length) return;
    const newFilters = { ...filters, delivery_days: [] };
    setFilters(newFilters);
    updateURL(newFilters);
    trackEvent("delivery_days_filter", { count: 0 });
    // The city is passed unconditionally, matching handleDaySelected above:
    // both are only reachable with a non-empty city (a day cannot be active
    // without one), so the guard the two handlers used to disagree about
    // could never fire differently. One form, so a reader is not left
    // wondering which sibling is right.
    loadProducers({
      ...categoryParams(newFilters), // MEH-3080
      ...homeLocationParams(newFilters),
      ...buildChipParams(chips),
    });
  };

  // MEH-1643: hero "משלוחים אליי" CTA. With a saved user_city, apply the
  // EXISTING delivery_city path — handleCitySelected already owns the MEH-1485
  // write-back (setUserCity), the MEH-1269 geo mutual-exclusion, the
  // ActiveFilterChip state, the MEH-1487 region fallback (driven by
  // filters.delivery_city), and the scroll to the grid. Without a city, open
  // the LocationModal the page mounts; its onSelectCity IS handleCitySelected,
  // so the pick flows through the same single path.
  const handleDeliveryCta = () => {
    if (userCity) {
      handleCitySelected(userCity);
    } else {
      setLocationModalOpen(true);
    }
  };

  // MEH-1269: dismiss the active location filter (geo OR city) from the chip's
  // ✕. Clears both modes (mutually exclusive, so at most one is set) and
  // reloads keeping any category + chip filters intact.
  const handleClearLocation = () => {
    setGeoFilter(null);
    rememberNearMe(false);
    // MEH-1282: clearing the location filter also clears the empty-near-me notice.
    setGeoEmptyNotice(false);
    // MEH-1645: the day refinement falls with its city.
    const newFilters = { ...filters, delivery_city: "", delivery_days: [] };
    setFilters(newFilters);
    updateURL(newFilters);
    const params = buildChipParams(chips);
    Object.assign(params, categoryParams(newFilters));
    loadProducers(params);
  };

  // MEH-2130: remove ONE active attribute filter from the applied-filter strip.
  //
  // The strip on home used to render the active labels as a joined, read-only
  // string ("משלוח · טבעוני") — visible but with no exit. /producers and /map
  // both render each active attribute as a removable × tag, so home was the
  // odd surface out: a filter arriving from a shared link could be seen and not
  // switched off without editing the URL.
  //
  // This is a REFINEMENT of the home grid, not the MEH-1774 navigation path —
  // tapping a CHIP still deep-links to /producers, unchanged. Removing a tag
  // acts on the state home already holds and already fetches with, which is why
  // it belongs here rather than as another navigation hop.
  //   ^ SUPERSEDED by MEH-2173: the middle clause is no longer true. Home's
  //   chips do not deep-link any more — the promoted pair and the FilterSheet
  //   both filter this grid in place through the function below. The rest of
  //   the paragraph still holds and is why that function lives here. Corrected
  //   rather than deleted: the reasoning is what a future reader needs, and a
  //   stale sentence left standing is what would mislead them.
  // MEH-2173: ONE apply path for every attribute-state change on home.
  //
  // Until this ticket, removal was the ONLY in-place attribute mutation home
  // had — the row's chips NAVIGATED to /producers rather than filtering here
  // (MEH-1774), so `handleRemoveChip` owned this body alone. The FilterSheet
  // mounted by this ticket filters home IN PLACE, so the "on" direction now
  // exists too; both directions share this function rather than growing two
  // copies of the param assembly that would drift the first time one axis is
  // added (the Smell #1 shape: two mechanisms owning one job).
  //
  // Every caller below differs ONLY in the chip state it computes. The body is
  // byte-for-byte the MEH-2130 removal path, deliberately unchanged: the
  // geo-empty clear, the URL write, and the category / city / day carry-over
  // are all still exactly what a removal used to do.
  //
  // ✅ THE GEO GAP IS CLOSED (MEH-2180) — see the branch at the end of the body.
  //
  // What it was: this carried the category / city / day context but NOT an
  // active GEO filter. `loadProducers(params)` has no lat/lng, so with
  // "קרוב אליי" on, the grid quietly reloaded UNFILTERED while `geoFilter`
  // stayed set and ActiveFilterChip went on claiming "עסקים ליד המיקום שלך" —
  // a filter that lied about what it was showing. It was not introduced by
  // MEH-2173: `handleRemoveChip` had done exactly this since MEH-2130. What
  // MEH-2173 changed is that the ON direction could reach it too, once
  // switching a filter on stopped navigating away.
  //
  // Why it needed its own ticket rather than a branch here, which is the part
  // still worth knowing: `loadProducersGeo` built its params from the `chips`
  // it closed over — the STALE state, one render behind the `setChips(next)`
  // below — so routing through it required changing that function's signature,
  // and it owns the radius-widening, the drop-to-unfiltered fallback and the
  // toast that the whole near-me flow depends on. MEH-2180 answered the product
  // question that gated it (Sapir, 26/08): that sequence stays EXCLUSIVE to an
  // explicit "קרוב אליי" press, which is what `allowExpansion` now expresses.
  const applyChips = (next, activeFilters = filters) => {
    // MEH-1282: a filter action clears the geo-empty notice, so a later
    // back-navigation doesn't land on a stale near-me message.
    setGeoEmptyNotice(false);
    setChips(next);
    updateURL(activeFilters, next);
    // Same param assembly handleCitySelected uses — the category / city / day
    // context survives changing an attribute (MEH-1470's lesson on /producers:
    // touching one axis must not silently drop the others).
    const params = buildChipParams(next);
    Object.assign(params, categoryParams(activeFilters));
    Object.assign(params, homeLocationParams(activeFilters));
    // MEH-2180: the gap the comment above describes, closed. An active geo
    // filter is carried through the geo fetch instead of being dropped on the
    // floor — `next` goes in as an argument because `setChips(next)` above has
    // not landed in this render yet. allowExpansion:false: this is an attribute
    // change, not a near-me press (see loadProducersGeo).
    if (geoFilter) {
      loadProducersGeo(geoFilter.lat, geoFilter.lng, next, { allowExpansion: false });
      return;
    }
    loadProducers(params);
  };

  /** @param {"all" | "delivery" | "pickup" | "both"} mode */
  const handleFulfillmentChange = (mode) => {
    const fulfillment = discoveryFulfillmentChips(mode);
    const delivery = fulfillment.has_delivery;
    const nextFilters = { ...filters, cityIntent: delivery ? "delivery" : "nearby", delivery_days: delivery ? filters.delivery_days : [] };
    setFilters(nextFilters);
    applyChips({ ...chips, ...fulfillment }, nextFilters);
  };

  // MEH-4379: through applyAxisToggle, so × on «כשרות מאומתת» also clears
  // its refinements (as /producers and /map already do through their toggle).
  const handleRemoveChip = (key) => applyChips(chips[key] ? applyAxisToggle(chips, key) : chips);

  // MEH-2173: the promoted chips on the surface and the switches inside the
  // sheet are the SAME control over the same state — one toggle handler, so
  // there is no way for the two to disagree about what "on" means.
  // MEH-2537: measured, so the promoted pair can be re-picked from use rather
  // than judgement. `home_chip_navigate` stopped firing when MEH-2173 turned
  // the chips into in-place toggles, which left home chip taps uncounted.
  // `source` separates the promoted row from the sheet's switches (which call
  // this with the key alone), so the two are not counted as one surface.
  const handleToggleChip = (key, source = "sheet") => {
    trackEvent("home_chip_toggle", { chip: key, active: !chips[key], source });
    applyChips(applyAxisToggle(chips, key)); // MEH-4379
  };

  // MEH-2173: "ניקוי הכל" inside the sheet clears the ATTRIBUTE axes only —
  // never the category, city or day. Those are picked elsewhere on the page and
  // wiping them from a panel that does not show them would be a destructive
  // surprise. Mirrors ProducersClient.clearAttributeChips (:427) and
  // useMapFilters.js:234, both of which reset their toggles and nothing else.
  /** @param {boolean | "other" | "advanced"} [resetDays] */
  const handleClearChips = (resetDays = false) => {
    const nextFilters = resetDays === true || resetDays === "advanced" ? { ...filters, delivery_days: [] } : filters;
    if (nextFilters !== filters) setFilters(nextFilters);
    const nextChips = resetDays === "advanced"
      ? { ...CHIPS_DEFAULT, has_delivery: chips.has_delivery, pickup_points: chips.pickup_points }
      : resetDays === "other"
      ? { ...CHIPS_DEFAULT, has_delivery: chips.has_delivery }
      : CHIPS_DEFAULT;
    applyChips(nextChips, nextFilters);
  };

  const handleClearDelivery = () => {
    const nextFilters = { ...filters, delivery_days: [] };
    setFilters(nextFilters);
    applyChips({ ...chips, has_delivery: false }, nextFilters);
  };

  // MEH-2173: STABLE identity on purpose, carried over from /map and
  // /producers (ProducersClient.jsx:157-161 records the reasoning): an inline
  // arrow would be a new function every render, and `chips` changes on every
  // toggle — that tears down and re-arms FilterSheet's [open, onClose] keydown
  // effect mid-interaction and yanks focus back to the first row.
  const closeFilterSheet = useCallback(() => setFilterSheetOpen(false), []);
  const toggleFilterSheet = useCallback(() => setFilterSheetOpen((v) => !v), []);

  // Adapters for the producers-grid component (avoids passing the full
  // setFilters/updateURL/loadProducers/buildChipParams quartet).
  // MEH-3080 (Sapir 07/12, «כמו בדף כל בתי העסק»): the sticky category row
  // filters this grid in place, as on /producers. Every other axis (chips,
  // city, day, near-me) is carried, the applyChips discipline. The clear used
  // to reload with the chips alone, dropping an active city or near-me filter
  // while its chip still showed it.
  const applyCategory = (ids) => {
    // MEH-1282: a category change is a filter action — clear the geo-empty notice.
    setGeoEmptyNotice(false);
    const newFilters = { ...filters, category: ids };
    setFilters(newFilters);
    updateURL(newFilters);
    if (geoFilter) {
      loadProducersGeo(geoFilter.lat, geoFilter.lng, chips, { allowExpansion: false, filtersState: newFilters });
      return;
    }
    /** @type {Record<string, any>} */
    const params = { ...buildChipParams(chips), ...categoryParams(newFilters) };
    Object.assign(params, homeLocationParams(newFilters));
    loadProducers(params);
  };
  /** @param {string[]} ids the selection after the tap (lib/use-category-chips.js nextSelection) */
  const handleCategorySelect = (ids) => {
    if (ids.some((id) => !filters.category.includes(id))) {
      trackEvent("home_category_filter", { category: ids });
    }
    applyCategory(ids);
  };
  const handleClearCategory = () => applyCategory([]);

  // MEH-1387: never grow past the cap — one expansion, then the grid shows
  // the /producers link instead of the button.
  const handleLoadMore = () => setVisibleCount((c) => Math.min(c + PAGE_SIZE, LOAD_MORE_CAP));

  // MEH-1288: "הפתיעו אותי" — fetch one random approved producer from the
  // backend (ORDER BY random(), full catalog — not just the loaded page) and
  // navigate to its page. Best-effort: a network error or malformed payload is
  // a silent no-op (the button stays, the user can tap again). Mirrors
  // ProducerCard's href rule (slug preferred, id fallback).
  const handleSurprise = useCallback(async () => {
    try {
      const r = await api.get("/producers/random");
      const parsed = RandomProducerSchema.safeParse(r.data);
      if (!parsed.success) return;
      const { slug, id } = parsed.data;
      router.push(producerPath({ slug, id }));
    } catch {
      // no-op — best-effort surprise
    }
  }, [router]);

  // Derived values
  const visibleProducers = producers.slice(0, visibleCount);
  // MEH-3080: against the feed's TOTAL. With the server's cut rows the list
  // held can be shorter than the feed (34 businesses, 24 rows): «show more»
  // and, at the cap, the link to /producers must still appear. The cap (24)
  // never passes the rows the server sends (lib/home-feed-budget.js).
  const totalCount = producersTotal ?? producers.length;
  const hasMore = visibleCount < totalCount;
  // MEH-607: statsLoaded = /stats has answered. Null-safe
  // accessors handle the `stats === null` initial state without crashing
  // (optional chaining + `|| fallback`).
  const statsLoaded = stats !== null;
  const statsProducersCount = stats?.producers_count || totalCount;
  const count = stats?.producers_count;
  const communityProducersCount = typeof count === "number" && Number.isSafeInteger(count) && count >= STATS_DISPLAY_THRESHOLD ? count : null;
  const statsCategoriesCount = stats?.categories_count || categories.length || 6;
  const showStatsCounter = statsLoaded && statsProducersCount >= STATS_DISPLAY_THRESHOLD;

  // MEH-1688: `newestProducers` (last 4 by created_at) is GONE along with the
  // standalone section it fed. Recency is now a per-card fact, not a separate
  // grid — lib/badges.js lights "חדש" off days_since_created <= 30, which
  // ProducerCard already surfaces through BadgeRow's top-2 cut.

  // MEH-542: light up §10 "Meet a Producer" from a real producer — reuse the
  // existing is_recommended flag (zero schema / zero new endpoint). Pure
  // selection + mapping lives in lib/featured-producer.js (unit-tested);
  // null ⇒ §10 self-hides (HomeStaticBlocks.jsx:199), no fictional content.
  // MEH-3080: the server's pick while the grid holds its cut rows.
  const featuredProducer = featuredSeed === undefined ? selectFeaturedProducer(producers) : featuredSeed;

  // MEH-1269: location-filter chip state — geo and city are mutually exclusive,
  // so at most one is truthy. cityActive carries the city name for the label.
  const geoActive = geoFilter !== null;
  const cityActive = filters.delivery_city || null;
  // MEH-1645: active day refinement — only ever non-empty alongside cityActive
  // (progressive disclosure + the hydration guard). MEH-2036: an ARRAY, empty
  // when unset; ActiveFilterChip sorts it into week order for display.
  const daysActive = filters.delivery_days || [];

  return {
    // i18n + auth
    t,
    user,
    // raw state
    producers,
    regionFallback,
    categories,
    filters,
    chips,
    filterSheetOpen,
    visibleCount,
    producersLoading,
    geoLoading,
    recentlyViewed, recentlyViewedSettled,
    showNewUserHint,
    locationModalOpen,
    setLocationModalOpen,
    fridayMode,
    userCity,
    // derived
    visibleProducers,
    hasMore,
    producersTotal: totalCount, // MEH-3080
    listParams, // MEH-4239
    statsProducersCount,
    communityProducersCount,
    statsCategoriesCount,
    statsLoaded,
    showStatsCounter,
    featuredProducer,
    geoActive,
    cityActive,
    daysActive,
    geoEmptyNotice,
    // handlers
    handleNearMe,
    handleSurprise,
    handleDeliveryCta,
    handleDaySelected,
    handleClearDays,
    handleCitySelected,
    handleClearLocation,
    scrollToProducers,
    // MEH-1774's deep-link hop. MEH-2173 unwired it from the grid: the home
    // attribute row now FILTERS in place (the sheet does, so the promoted chips
    // beside it must, or the same axis would behave two ways on one row).
    // Kept, not deleted — it is a correct, tested builder of a /producers URL
    // carrying home's location context (MEH-1826), and deciding whether home
    // ever deep-links again is a product call, not a side effect of this
    // ticket. Its only consumer today is HomeDeliveryDayFilter.test.jsx.
    navigateToChip,
    handleRemoveChip,
    handleToggleChip,
    handleFulfillmentChange,
    handleClearChips,
    handleClearDelivery,
    closeFilterSheet,
    toggleFilterSheet,
    handleClearCategory,
    handleCategorySelect, // MEH-3080
    handleLoadMore,
  };
}
