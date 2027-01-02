// @ts-check
/**
 * The home + /producers filter config, DERIVED from lib/filter-taxonomy.js.
 *
 * MEH-2130: this module used to hand-declare three things that the taxonomy now
 * owns — which axes each surface offers (CHIPS_CONFIG / PRODUCERS_CHIPS_CONFIG),
 * which FilterSheet group each belongs to (PRODUCERS_CHIP_GROUPS), and which
 * query param each emits (buildChipParams). All three are computed here from
 * ONE declaration, so /map and the listing surfaces cannot drift apart again.
 * The exported names and shapes are unchanged — every consumer and test reads
 * exactly what it read before.
 *
 * What is NOT derived, on purpose: the runtime DATA GATES below
 * (OPEN_NOW_CHIP_MIN / DIET_CHIP_MIN / GATED_DIET_KEYS). A gate is about how
 * much data the catalog carries today, not about what the axis IS — it turns
 * itself off when the data arrives — so it is listing-surface policy, not
 * taxonomy.
 *
 * MEH-1418: attribute chips carry Phosphor LEADING ICONS (lib/chip-icons.js,
 * threaded at the render call site via withChipIcons). Labels stay text-only —
 * Emoji LOCK v2 forbids emoji literals; aria-hidden Phosphor glyphs are the
 * approved substitute (MEH-990 precedent).
 * MEH-1507: each chip carries {label, scope, evidence, subtext}; `chip.label`
 * stays a string (chip row unchanged) while the scope×evidence metadata the
 * contract guard (LabelScopeContract.test.js) requires rides along.
 */
import {
  LISTING_CHIP_ORDER,
  axisKeysFor,
  chipsForKeys,
  defaultsForKeys,
  gatedAxisKeys,
  FILTER_AXES,
  addAxisApiParam,
  CUISINE_STYLE_CODES,
  cuisineAxisKey,
  SUPERVISOR_CODES,
  supervisorAxisKey,
} from "@/lib/filter-taxonomy";
// MEH-2131: the SHIPPED Asia/Jerusalem order-window evaluator (MEH-1546), not
// a second one written for this ticket. See openNowChipVisible below for why
// the client is allowed to read a clock here at all.
import { isOpeningSoon } from "@/lib/availability";
import { israelToday } from "@/lib/israel-date";
import { getOrderWindowStatus } from "@/lib/order-window-status";
import { hasCardRating } from "@/lib/rating-gate";
import { CATALOG_PAGE_MAX, catalogLengthComplete } from "@/lib/catalog-complete";

// The HOME row. MEH-2130: `pickup_points` joins it here — the pair
// משלוח + איסוף עצמי now reads the same on home, /producers and /map.
// Shared with /producers, which renders a superset (see PRODUCERS_* below).
const HOME_KEYS = axisKeysFor("home", LISTING_CHIP_ORDER);
const PRODUCERS_KEYS = axisKeysFor("producers", LISTING_CHIP_ORDER);

export const CHIPS_CONFIG = chipsForKeys(HOME_KEYS);

// MEH-1881: /producers renders one axis home does not (open_for_orders_now).
// Pre-MEH-2130 that superset was built by spreading CHIPS_CONFIG and appending
// a locally-declared chip — the arrangement that made it easy to append to the
// SHARED array by mistake and leak a chip onto home (which is exactly what
// happened while writing MEH-1934, caught only by a toHaveLength pin). Both
// arrays are now projections of the same declaration filtered by `surfaces`,
// so an axis lands on a surface only by being declared for it.
export const PRODUCERS_CHIPS_CONFIG = chipsForKeys(PRODUCERS_KEYS);

export const CHIPS_DEFAULT = defaultsForKeys(HOME_KEYS);
export const PRODUCERS_CHIPS_DEFAULT = defaultsForKeys(PRODUCERS_KEYS);

// MEH-1881: the chip stays out of the DOM until at least this many loaded
// producers have declared a window. A filter that returns an empty list
// looks broken AND punishes the businesses that joined first — before the
// catalog has the data, the honest thing is not to offer the filter.
// Deliberately a runtime data gate, not a flag: the feature turns itself on
// when the data arrives, with nobody remembering to flip anything.
export const OPEN_NOW_CHIP_MIN = 5;

// MEH-1934: same runtime-data-gate reasoning as OPEN_NOW_CHIP_MIN, applied to
// the NEW diet axis only (MEH-2047 withdrew the second, low_carb). Until the
// catalog carries the markings, a chip that returns an empty list looks broken
// and punishes the businesses that joined first — so it stays OUT of the DOM
// rather than rendering disabled.
//
// (MEH-1934 originally exempted the four older axes as "never retro-gated";
// MEH-2767 below reverses that by Sapir's decision — see there.)
//
// MEH-2130 deliberately does NOT gate `pickup_points`: its data comes from the
// location rows owners already create in LocationsEditor (the same rows the
// /map layer has been drawing since MEH-2046), so it is an existing axis being
// exposed on more surfaces — not a new axis awaiting data. Retro-gating it here
// would hide a filter that already works on /map.
export const DIET_CHIP_MIN = 5;
// MEH-2598: `on_site` is a NEW axis (not a diet one — the list keeps its name
// because three call sites import it), so it starts gated like any new axis:
// few businesses state opening hours yet, and a «קנייה במקום» chip that
// returns nothing looks broken. Counted on the server's `sells_on_site`.
//
// MEH-2677 (Sapir 05/11): the two whole-business axes left the filter (one
// chip per diet); they live on as a card badge only, so they are not gated here.
//
// MEH-2767 (Sapir 06/11, «כלל אחד, הסתרה מתחת ל-5»): the list is now DERIVED
// from the `gate: "count"` field in lib/filter-taxonomy.js, and it grew to the
// four older diet axes and grass_fed. That reverses the "never retro-gated"
// note above on purpose: /map had gated the four since MEH-2170 (25/08), so
// the same axis was hidden on one surface and offered on the other. One rule
// was the choice; this is the rule /map already applied.
export const GATED_DIET_KEYS = gatedAxisKeys("count");

// MEH-4074: «משלוח חינם» on a list row, the terms ?free_delivery=true reads with
// no city asked (backend listing_extra_filters.free_delivery_condition): a fee
// of 0, or free from a stated order total, on a city's row or, for a business
// that delivers nationwide, on the business.
const deliversFree = ({ offers_delivery, delivery_nationwide, delivery_fee, free_delivery_above, delivery_areas }) => {
  const fromTotal = free_delivery_above != null;
  const nationwide = delivery_nationwide && (fromTotal || delivery_fee === 0);
  const toACity = (delivery_areas ?? []).some(
    (area) => fromTotal || area.free_delivery_above != null || (area.delivery_fee ?? delivery_fee) === 0,
  );
  return !!offers_delivery && (!!nationwide || toACity);
};

/** 3.95 is written 4.0 on the card (RATING_MIN_AVERAGE on the server). */
const WELL_RATED_MIN = 3.95;

// Per gated axis: does this loaded producer count toward the gate? Read off
// the same fields the badge layer reads, so chip visibility and badge display
// cannot disagree. Exported because /map (lib/map-chips.js) gates the same two
// 100% axes from its own snapshot and must not re-derive the predicate.
export const GATED_AXIS_PREDICATES = {
  // MEH-2767: the four older diet axes + grass_fed join — the same fields
  // /map's DIET_FIELD read before this ticket folded it into here.
  // MEH-4237: the server's ?vegan / ?vegetarian also match a «הכל טבעוני /
  // צמחוני» declaration (producer_listing.py _SCOPE_COLUMN_FOR_AXIS and the
  // vegetarian branch), so the count must too, or the switch hides while the
  // filter would return businesses (prod 03/12: 5 matched, the gate saw 1).
  vegan: (p) => !!p.has_vegan_products || p.vegan_scope === "all",
  // MEH-4459 (Sapir 08/12): a «הכל טבעוני» declaration is vegetarian too.
  vegetarian: (p) =>
    !!p.has_vegetarian_products ||
    p.vegetarian_scope === "all" ||
    p.vegan_scope === "all",
  // MEH-4237: a trust switch shows once one business carries it (gateMin 1 in
  // filter-taxonomy.js). MEH-2572: the server's own answers, so a licence or
  // certificate past its date does not keep a switch that matches nobody.
  // DO NOT check a date here: this runs while /map prerenders, where a clock
  // read fails the build.
  verified: (p) => p.verification_tier === "verified",
  // The site can go out minutes before the server: until the server sends the
  // answer, the older field stands in, so the switch does not vanish.
  kosher: (p) => p.has_current_kashrut ?? !!p.kashrut_verified_at,
  no_kashrut_certificate: (p) => !!p.no_kashrut_certificate, // MEH-4476
  gluten_free: (p) => !!p.has_gluten_free_products,
  lactose_free: (p) => !!p.has_lactose_free_products,
  grass_fed: (p) => !!p.grass_fed,
  no_added_sugar: (p) => !!p.has_no_added_sugar_products,
  site_orders: (p) => !!p.takes_site_orders, // MEH-4000
  open_saturday: (p) => !!p.open_saturday, // MEH-4475
  // MEH-4467: the server's own rules (backend services/listing_extra_filters.py).
  delivery_nationwide: (p) => !!p.delivery_nationwide,
  accessible_entrance: (p) => {
    /** @type {{ place_features?: string[] | null, precision?: string, is_primary?: boolean }[]} */
    const places = (p.locations ?? []).filter((/** @type {any} */ place) => (place.precision ?? "exact") === "exact" && place.place_features?.length);
    const main = places.filter((place) => place.is_primary);
    return (main.length ? main : places).some((place) => place.place_features?.includes("accessible_entrance"));
  },
  well_rated: (p) => hasCardRating(p) && Number(p.avg_rating) >= WELL_RATED_MIN,
  free_delivery: deliversFree, // MEH-4074
  // MEH-3824: the map's offer switches — the same fields the server sets
  // from each kind's public list (services/offer_supply.py).
  rescue_today: (p) => !!p.rescue_today,
  group_buy: (p) => !!p.has_open_group_buy,
  event: (p) => !!p.has_upcoming_event,
  experience: (p) => !!p.has_listed_experience,
  // MEH-4368: a style shows once one business declared it (gateMin 1).
  ...Object.fromEntries(
    CUISINE_STYLE_CODES.map((code) => [
      cuisineAxisKey(code),
      (p) => Array.isArray(p.cuisine_styles) && p.cuisine_styles.includes(code),
    ]),
  ),
  // MEH-4467: a body shows once one business has its live, checked document.
  ...Object.fromEntries(
    SUPERVISOR_CODES.map((code) => [
      supervisorAxisKey(code),
      (p) => !!p.kashrut_supervision?.bodies?.some((/** @type {{ code: string }} */ b) => b.code === code),
    ]),
  ),
};

/**
 * MEH-2131 — should the "פתוחים להזמנות עכשיו" chip render at all?
 *
 * TWO conditions, both required, and they are different questions:
 *
 *   1. COVERAGE (MEH-1881, `OPEN_NOW_CHIP_MIN`) — have enough businesses
 *      declared a window for the axis to be worth offering? Unchanged, and
 *      deliberately NOT replaced: it is a shipped guard, and removing one to
 *      install another is the move workflow rule 32 forbids.
 *   2. ZERO-RESULT (this ticket) — would applying it *right now* return an
 *      empty list? A filter that lands the visitor on "no results" is a dead
 *      end (Baymard), and this axis is the one that can go empty at 3am
 *      through nobody's fault.
 *
 * ── Why the client may look at a clock here, when the filter must not ──
 *
 * The FILTER stays server-side and unconditionally so: the frontend sends
 * `?open_for_orders_now=true` and the backend evaluates `order_window` against
 * `israel_now()`. Nothing here changes that, and no time is ever sent.
 *
 * This is a VISIBILITY decision — "is this chip worth rendering" — and it is
 * answered from data the listing already holds (`order_window` rides on
 * ProducerListOut since MEH-1880) using `getOrderWindowStatus`, the evaluator
 * ProducerCard and the producer page have used since MEH-1546. Reusing it is
 * the point: writing a second Asia/Jerusalem evaluator for this would be the
 * two-parallel-mechanisms smell the workflow rules name.
 *
 * **It is an ESTIMATE, and treating it as anything more would be wrong.** It
 * sees only the loaded page, and it is a second implementation of a predicate
 * the server owns, so the two can in principle disagree at a boundary minute.
 * That is tolerable *only* because of the direction of the error: the worst
 * case is a chip that renders and returns few results, or one that hides while
 * a match exists — never a wrong result set, because the server still decides
 * what the filter returns.
 *
 * @param producers  the loaded, UNFILTERED catalog (counting the filtered list
 *                   would be circular — switch the chip on and the count is
 *                   whatever the filter returned).
 * @param active     is the filter currently on? An active filter ALWAYS keeps
 *                   its chip, or a deep-linked `?open_for_orders_now=1` strands
 *                   the visitor with a filter she can see the effect of and
 *                   cannot switch off. Same carve-out MEH-1088 makes.
 * @param catalogFullyLoaded  `!hasMore`. While pages are unfetched, a match may
 *                   sit on a later page, so the zero-result half does not run.
 * @param now        `Date`, or `null` when the clock is not yet readable — the
 *                   SSR pass and the FIRST client render must agree, and
 *                   `getOrderWindowStatus` is time-dependent (order-window-status.js
 *                   says so at the top). `null` ⇒ coverage gate only, which is
 *                   exactly the pre-MEH-2131 answer, so hydration cannot
 *                   mismatch; the caller supplies a real Date after mount.
 */
export function openNowChipVisible({
  producers = [],
  active = false,
  catalogFullyLoaded = false,
  now = null,
} = {}) {
  if (active) return true;

  // MEH-2264: an override-only producer has declared something too — but only
  // a NON-EMPTY map counts. The validator stores `{}` as-is, and `{}` yields no
  // status (order-window-status.js hasAnyOverride), so it must not inflate coverage.
  const declared = producers.filter(
    (p) => p?.order_window || Object.keys(p?.special_hours || {}).length > 0,
  ).length;
  if (declared < OPEN_NOW_CHIP_MIN) return false;

  // Coverage passed. Zero-result only applies once the catalog is fully loaded
  // AND the clock is readable — otherwise fall through to "visible", which is
  // the MEH-1881 behaviour this ticket tightens rather than replaces.
  if (!catalogFullyLoaded || now === null) return true;

  return producers.some((p) => {
    // As the filter on the server: no orders before the opening day.
    if (isOpeningSoon(p, israelToday(now))) return false;
    const status = getOrderWindowStatus(p?.order_window, now, p?.special_hours);
    // "closing_soon" is still OPEN — it is a warning band, not a state change
    // (order-window-status.js CLOSING_SOON_MINUTES). Excluding it would hide the chip
    // in the last hour of every window, which is the hour it matters most.
    return status?.state === "open" || status?.state === "closing_soon";
  });
}

/**
 * Which gated diet chips have earned their place, given the loaded producers.
 *
 * Counts businesses whose aggregate flag is true — the same has_X_products
 * field the badge layer reads, so chip visibility and badge display cannot
 * disagree. An ACTIVE filter always keeps its chip (`active`), or a
 * deep-linked ?no_added_sugar=1 would strand the visitor with a filter she can
 * see the effect of and cannot switch off — the identical carve-out
 * ProducersClient makes for open_for_orders_now.
 */
export function visibleGatedDietKeys(producers = [], chips = {}) {
  return GATED_DIET_KEYS.filter((key) => {
    if (chips[key]) return true;
    const counts = GATED_AXIS_PREDICATES[key];
    const n = producers.filter((p) => p && counts(p)).length;
    return n >= (FILTER_AXES[key]?.gateMin ?? DIET_CHIP_MIN);
  });
}

/**
 * The largest page GET /producers returns (lib/catalog-complete.js, MEH-4400).
 * Only a FALLBACK for completeness: a caller that has the response's
 * X-Total-Count passes `complete` explicitly (use-catalog-snapshot does).
 */
const CATALOG_SNAPSHOT_MAX = CATALOG_PAGE_MAX;

/**
 * One count gate, one rule, for a snapshot and for the server's counts alike.
 * A partial catalog cannot prove "fewer than the minimum", so it shows.
 * @param {string} key
 * @param {number} n
 * @param {boolean} complete
 */
function countGatePasses(key, n, complete) {
  const min = FILTER_AXES[key]?.gateMin ?? DIET_CHIP_MIN;
  if (n < min && !complete) return true;
  return n >= min;
}

/**
 * MEH-4063 — the count gates' input, small enough to pass from a server
 * component to the page: how many businesses of the UNFILTERED catalog count
 * toward each gated axis, and whether that catalog is the whole one. The
 * server computes it from the same GET /producers the browser's snapshot
 * reads (lib/use-catalog-snapshot.js), so both give the same chips.
 *
 * @param {unknown} catalog  the response of GET /producers with no params
 * @param {number} [total]   its X-Total-Count, when the caller has it
 * @returns {{ counts: Record<string, number>, complete: boolean } | null}
 *          null when there is no catalog to count: the chips then wait for
 *          the browser's snapshot, as before.
 */
export function gatedAxisCounts(catalog, total) {
  if (!Array.isArray(catalog)) return null;
  /** @type {Record<string, number>} */
  const counts = {};
  for (const key of GATED_DIET_KEYS) {
    const counts_toward = GATED_AXIS_PREDICATES[key];
    if (typeof counts_toward !== "function") continue;
    counts[key] = catalog.filter((p) => p && counts_toward(p)).length;
  }
  return { counts, complete: catalogLengthComplete(catalog.length, total) };
}

/**
 * MEH-2767 — THE gate. Which of `chips` a surface offers, given the unfiltered
 * catalog. Home, /producers and /map all call this, with the same kind of
 * input, so the same catalog yields the same set of chips everywhere
 * (surfaceParity.test.js). Before this there were three gate implementations
 * reading three different lists — home's counted its first screenful of the
 * FILTERED results — and they disagreed in Sapir's two screenshots (06/11).
 *
 * @param chips      chip defs ({ key, … }) in the surface's own order.
 * @param catalog    the UNFILTERED catalog snapshot (never the filtered
 *                   result: counting that is circular — see openNowChipVisible).
 * @param status     "ready" | "pending" | "failed". Pending ⇒ gated chips wait
 *                   (a chip should arrive once, not arrive and vanish).
 *                   Failed ⇒ gate on `fallbackCatalog` when the surface has
 *                   one (home / /producers: what the page itself loaded — the
 *                   source their gates read before MEH-2767, so a failed
 *                   snapshot never drops the MEH-1881 open-now guard), else
 *                   nothing is hidden (/map: hiding on an unknown would be the
 *                   "probe never ran" green in the other direction).
 * @param complete   is `catalog` the whole catalog? Default: shorter than
 *                   CATALOG_SNAPSHOT_MAX. When false, neither gate may hide a
 *                   chip on a count the missing rows could change.
 * @param fallbackCatalog  see `status`.
 * @param fallbackComplete is `fallbackCatalog` the whole catalog? (/producers:
 *                   `!hasMore`; home: true — it holds everything it fetched.)
 * @param chipState  an ACTIVE axis always keeps its chip, or a deep link
 *                   strands the visitor with a filter she cannot switch off.
 * @param now        Date | null — see openNowChipVisible (null through SSR
 *                   and the first client render).
 * @param pendingCounts  MEH-4063: `gatedAxisCounts` of the same catalog, read
 *                   by the server. While `status` is "pending" the count gates
 *                   are decided from it, so the chips are in the server HTML
 *                   and do not arrive after the paint. The browser's snapshot
 *                   still has the last word once it is "ready". The open-now
 *                   gate needs the clock and keeps waiting.
 */
export function visibleAxisChips({
  chips,
  catalog = null,
  status = "pending",
  chipState = {},
  now = null,
  complete: completeArg = null,
  fallbackCatalog = null,
  fallbackComplete = false,
  pendingCounts = null,
}) {
  if (status === "failed") {
    if (!Array.isArray(fallbackCatalog)) return chips;
    return visibleAxisChips({
      chips,
      catalog: fallbackCatalog,
      status: "ready",
      chipState,
      now,
      complete: fallbackComplete,
    });
  }
  const list = Array.isArray(catalog) ? catalog : [];
  const complete =
    status === "ready" && (completeArg ?? list.length < CATALOG_SNAPSHOT_MAX);
  return chips.filter((chip) => {
    const gate = FILTER_AXES[chip.key]?.gate;
    // "facet": FilterSheet decides, by the server's counts.
    if (!gate || gate === "facet") return true;
    if (chipState[chip.key]) return true;
    if (status !== "ready") {
      if (gate !== "count" || !pendingCounts?.counts) return false;
      // No predicate, so no count: fail open like the ready path below.
      if (!(chip.key in pendingCounts.counts)) return true;
      return countGatePasses(chip.key, pendingCounts.counts[chip.key] ?? 0, pendingCounts.complete === true);
    }
    if (gate === "open_now") {
      return openNowChipVisible({
        producers: list,
        active: false,
        catalogFullyLoaded: complete,
        now,
      });
    }
    const counts = GATED_AXIS_PREDICATES[chip.key];
    // A `gate: "count"` axis with no predicate is a declaration bug
    // (surfaceParity.test.js asserts there is none). Fail open — show the
    // chip — rather than throw inside render on all three surfaces.
    if (typeof counts !== "function") return true;
    const n = list.filter((p) => p && counts(p)).length;
    // A partial snapshot (catalog past one page) cannot prove "fewer than 5":
    // the matches may sit past the page. Undecided ⇒ show, never hide a
    // filter that may work. Pre-launch the catalog is one page, so this only
    // starts to matter at 100+ businesses (a count over the WHOLE catalog would
    // need a backend endpoint; MEH-4063 only moved this same count to the server).
    // MEH-3824: an axis may set its own minimum (the offer switches use 1).
    return countGatePasses(chip.key, n, complete);
  });
}

/**
 * Attach FilterSheet group metadata to a /producers chip list (MEH-1862).
 *
 * MEH-2130: the group now RIDES ON the chip (it comes from the axis
 * declaration), so this is a passthrough with a fallback rather than a lookup
 * into a second hand-written key→group map. That map was the drift risk
 * MEH-1862 covered with a test — /producers and /map filing a shared key under
 * different groups. It cannot happen now: both surfaces read the same field.
 *
 * The function is kept (rather than inlined at the call site) because it is the
 * documented seam where sheet metadata is attached, and ProducersFilterSheet's
 * suite exercises it directly.
 *
 * Takes the ALREADY-GATED list, so the MEH-1881 open-now and MEH-1934 diet
 * gates keep deciding what exists — moving the chips into a sheet changes where
 * they render, never whether they are offered. A chip with no group falls back
 * to "service" so it stays reachable rather than vanishing; the test above is
 * what stops that fallback from ever being the answer in practice.
 */
export function withChipGroups(chips = []) {
  return chips.map((chip) => ({
    ...chip,
    group: chip.group ?? "service",
  }));
}

/**
 * The GET /producers query params for an active chip state.
 *
 * MEH-2130: derived from the /producers axis list instead of nine hand-written
 * `if` lines. Every axis param name IS its key on this surface, which is what
 * lets ProducersClient hydrate `?<key>=1` back out of the URL by iterating the
 * same array — the round-trip holds by construction rather than by two lists
 * agreeing. `pickup_points` is emitted for the first time here; the backend has
 * accepted it globally since MEH-2046 (producers.py:136).
 *
 * A state object missing a key (home passes its own, smaller chip state) yields
 * `undefined` → falsy → no param, exactly as the hand-written version did.
 */
export function buildChipParams(chips, overrides = {}) {
  const c = { ...chips, ...overrides };
  const p = {};
  for (const key of PRODUCERS_KEYS) {
    if (!c[key]) continue;
    // MEH-4379: a refinement sends its own param (?kosher_level=mehadrin);
    // MEH-4368: styles share one repeatable ?cuisine=.
    addAxisApiParam(p, key);
  }
  return p;
}
