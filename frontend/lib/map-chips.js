// @ts-check
/**
 * Map filter chips (MEH-14). Category chips: all · meat · produce · dairy ·
 * bread (keys). MEH-2748: the words a reader sees are `map_category_chips.<key>`
 * (and `filter_axes.<key>` for TOGGLE_CHIPS) in messages/{he,en}.json, attached
 * at render time by lib/use-chip-copy.js. MEH-4467: the chips name their DB
 * categories by slug (`slugs` / `glyphSlug`); no Hebrew category name is left.
 *   (MEH-1259: the "אורגני" quality toggle was removed — see TOGGLE_CHIPS.)
 *
 * Layout:
 *   - MEH-1465: category chips are MULTI-select (OR union) — any subset of
 *     {בשר, ירקות, חלב, לחם} can be active at once. "כל" is the reset sentinel.
 *   - delivery is an independent toggle (on top of the above).
 *
 * Category chips map to real DB category IDs at runtime via the
 * slug lookup below. If a chip has no matching category in the DB,
 * it is hidden — so the chip bar silently adapts to whatever categories
 * exist without throwing.
 */

// MEH-2130: the toggle chips are DERIVED from lib/filter-taxonomy.js — one
// declaration per axis, filtered to the axes whose `surfaces` includes "map".
// This replaces the hand-written TOGGLE_CHIPS array plus the two /map-local
// label objects (PICKUP_POINTS_LABEL, GRASS_FED_LABEL) that used to sit here.
// `grass_fed` stays /map-only because its declaration says so, not because a
// second list keeps it out. The rendered row is byte-identical (same keys, same
// order, same labels, same groups) — asserted by mapChips.test.js.
import {
  MAP_CHIP_ORDER,
  axisKeysFor,
  chipsForKeys,
  mapEmitsParam,
  addAxisApiParam,
} from "@/lib/filter-taxonomy";
import {
  GATED_DIET_KEYS,
  visibleAxisChips,
} from "@/lib/producer-filters";
import { COLOR } from "./color-tokens";
// MEH-3076: group membership comes from the one taxonomy list, by slug.
import { slugsInGroup } from "./category-taxonomy";

// MEH-4467: a category chip is defined by `slugs` — the DB categories it
// covers, by their STABLE slug (backend category_slug.CATEGORY_GROUPS, serialized
// on CategoryOut since MEH-2139; `categories.slug` is NOT NULL). The group
// membership comes from lib/category-taxonomy.js. The legacy Hebrew-name
// `matches` lists are gone: prod GET /categories (21 rows, 09/12) carried none
// of those names, and a Hebrew name is display text that can be renamed.
// MEH-1441: `glyphSlug` is the slug whose glyph (lib/category-registry.js
// CATEGORY_GLYPHS) the chip's 16px leading icon shows. It is a plain STRING so
// this module stays React-free — the JSX element is built by the render site,
// mirroring how MEH-1418 threads toggle-chip icons via withChipIcons. The
// "all" reset chip has no slugs and no glyph → it renders text-only.
// Category-tint: `iconColor` tints the INACTIVE chip's glyph with the group
// colour (ChipScrollRow applies it only when !active; the active chip stays
// white), the WCAG-safe value of lib/category-registry.js CATEGORY_GROUP_STYLES
// (.textColor ?? .color): meat #c04040 · produce the primary green · dairy
// #3b72ad · bread the accent. All ≥3:1 on white (WCAG 1.4.11).
export const CATEGORY_CHIPS = [
  { key: "all", slugs: null },
  // MEH-927: fish folded into the meat chip for launch.
  { key: "meat", slugs: slugsInGroup("meat"), glyphSlug: "meat", iconColor: "#c04040" },
  { key: "produce", slugs: slugsInGroup("produce"), glyphSlug: "veg", iconColor: COLOR.primary },
  // MEH-2783: eggs join dairy («חלב וביצים», the Market Wagon "Dairy & Eggs" department).
  { key: "dairy", slugs: slugsInGroup("dairy"), glyphSlug: "dairy", iconColor: "#3b72ad" },
  { key: "bread", slugs: slugsInGroup("bread"), glyphSlug: "bread", iconColor: COLOR.accent },
  // MEH-2783 (Sapir 06/11, «6 קבוצות שמכסות הכל»): two departments so every DB
  // category has a chip — the farm-marketplace pattern (Market Wagon: Pantry +
  // Non-Food). categoryGroupCoverage.test.js pins that each canonical category
  // lands in exactly one group. Their glyph (`iconSlug`) shows only once the
  // DB has that category (withResolvedIcons); the tint comes from that
  // category's CATEGORY_STYLES row (no new palette colour).
  { key: "pantry", slugs: slugsInGroup("pantry"), iconSlug: "honey" },
  { key: "care", slugs: slugsInGroup("care"), iconSlug: "care" },
];

// MEH-58 Phase 3: RTL order right→left. Boolean toggles are
// independent; category is radio-group. NO "פתוחים השבוע" chip
// (is_available_today field does not exist on producers).
// MEH-1418: toggle chips carry Phosphor LEADING ICONS (lib/chip-icons.js,
// threaded via withChipIcons at the render call site).
// MEH-1075: `group` drives the FilterSheet sections (diet | quality | service).
// Within-group render order = array order (diet order per spec, MEH-1438:
// טבעוני · צמחוני · ללא גלוטן · ללא לקטוז).
// MEH-1507: each entry carries {label, scope, evidence, subtext} so `chip.label`
// stays a plain string (chip row unchanged) while every entry carries the
// scope+evidence the contract guard (LabelScopeContract.test.js) requires.
//
// MEH-2130: the array is now a projection of FILTER_AXES in MAP_CHIP_ORDER.
// Every rationale that used to live inline here moved WITH its axis into
// lib/filter-taxonomy.js and is unchanged there — the MEH-1087 verified-only
// kosher argument (חוק איסור הונאה בכשרות / MEH-986), MEH-1507's grass_fed
// scope×evidence note, MEH-2046's pickup predicate, MEH-1259's removed organic
// and MEH-2047's removed "דל פחמימות". Read the taxonomy for any of them.
export const TOGGLE_CHIPS = chipsForKeys(axisKeysFor("map", MAP_CHIP_ORDER));

// MEH-2046: the two axes /map promotes to always-visible chips (ServiceChipRow),
// in RTL reading order. MEH-2425: shared so the active-filter tag row can skip
// them — a chip that already shows its own on/off state is not repeated as a
// removable tag under it.
// MEH-2598: + on_site, and now shared by all three surfaces through
// components/PromotedServiceChips.jsx (Sapir 29/10: one row everywhere).
// MEH-4000: + site_orders («הזמנה במהמקור», in the row in the mock Sapir
// approved 29/11). Gated like on_site, so it shows once one business takes orders.
// MEH-4222 (Sapir 03/12): on_site left — «איסוף עצמי» covers a walk-in store.
export const SERVICE_CHIP_KEYS = ["has_delivery", "pickup_points", "site_orders"];

// MEH-2170 (option ב׳, Sapir 25/08): the diet axes are gated on /map — a
// toggle that is guaranteed to return "0 businesses" on the current catalog is
// not rendered. MEH-2767 (Sapir 06/11) extended the SAME rule to grass_fed and
// open-now here, and to every surface; verified / kosher / has_delivery /
// pickup_points stay visible whatever they return, on every surface.
//
// The count source is a ONE-TIME snapshot of the mount catalog
// (useProducersFeed.catalogSnapshot: the first, unfiltered, non-viewport
// fetch). NOT feed.allProducers — that is reloaded with the chip params after
// every toggle, so counting it is the circularity producer-filters.js
// `openNowChipVisible` warns about, and it is replaced by «חפשי באזור זה»
// with a viewport-bounded list. Gating from the snapshot is one-directional
// and never updates, which is exactly what makes both assertions in the
// e2e spec hold: the visible set is identical before and after a toggle,
// and before and after a geo-search.
// MEH-2767: no longer a /map-local list. The gated set is declared once, per
// axis, by `gate` in lib/filter-taxonomy.js, and /map gates through the same
// function home and /producers use (producer-filters.js visibleAxisChips).
// Before this, /map gated the four older diet axes and not open-now, while
// /producers gated open-now and not the four — the drift in Sapir's two
// screenshots (06/11). The export name is kept for its existing importers.
export const DIET_GATED_KEYS = GATED_DIET_KEYS;

/**
 * The toggle chips FilterSheet should offer on /map, given the mount snapshot.
 * A thin adapter from /map's snapshot vocabulary to visibleAxisChips:
 *
 * - `snapshotPending` (the mount fetch is still in flight) → "pending": gated
 *   chips are held back until it answers — a chip should arrive once, not
 *   arrive and vanish (the «קנייה במקום» flash, Sapir 30/10). With the
 *   server's `pendingCounts` (MEH-4109) the count-gated ones are decided from
 *   it meanwhile, so they are in the first paint.
 * - `catalogSnapshot` null/undefined once settled (the load failed) →
 *   "failed": NO gating, every chip renders.
 * - otherwise "ready": the shared rule (≥ DIET_CHIP_MIN for "count" axes, the
 *   order-window gate for open-now). An active axis always keeps its chip.
 *
 * Pure: same snapshot + same chipState + same clock => same array, which is
 * what keeps the sheet stable across toggles and area searches.
 */
export function visibleMapToggleChips({
  catalogSnapshot,
  chipState = {},
  chips = TOGGLE_CHIPS,
  snapshotPending = false,
  now = null,
  pendingCounts = null,
}) {
  let status = "ready";
  if (snapshotPending) status = "pending";
  else if (!Array.isArray(catalogSnapshot)) status = "failed";
  return visibleAxisChips({ chips, catalog: catalogSnapshot, status, chipState, now, pendingCounts });
}

// The /map axes that actually emit a query param. See the note in
// chipStateToParams and the `mapParam` field in lib/filter-taxonomy.js.
const MAP_PARAM_KEYS = TOGGLE_CHIPS.map((c) => c.key).filter(mapEmitsParam);

// MEH-1468: QUICK_CHIP_KEYS + countActiveSheetOnlyFilters were removed here.
// The inline quick-chip toggle row was retired in MEH-1368 (every attribute
// filter lives in FilterSheet; the "סינון" button shows an inline "· N" count
// from useMapFilters.activeAttributeCount) — both symbols had zero production
// consumers left. The MEH-1461 "quick row capped at 2" LOCK is retired with them.

/**
 * Resolve a category chip's `slugs` against the loaded DB categories
 * (`[{id, slug, name}, ...]`) to EVERY matching ID.
 *
 * MEH-1465: an aggregate chip (meat) covers several DB category rows (meat ·
 * fish). The public ?category filter is OR over the whole list, so the chip
 * must contribute ALL of them — sending only the first matched id (the
 * pre-1465 behaviour) hid producers filed under the chip's other categories.
 * Returns [] when nothing matches. MEH-4467: by slug only.
 */
export function resolveCategoryIds(chip, dbCategories) {
  if (!chip?.slugs) return [];
  const ids = [];
  for (const slug of chip.slugs) {
    const hit = dbCategories.find((c) => c.slug === slug);
    if (hit && !ids.includes(hit.id)) ids.push(hit.id);
  }
  return ids;
}

/**
 * MEH-2783 — a chip that names its glyph by `iconSlug` gets it as its
 * `glyphSlug` once the loaded DB categories hold that slug. No DB row for the
 * slug → the chip stays text-only.
 */
export function withResolvedIcons(chips, dbCategories = [], styles = {}) {
  return chips.map((chip) => {
    if (!chip.iconSlug || chip.glyphSlug) return chip;
    if (!dbCategories.some((c) => c.slug === chip.iconSlug)) return chip;
    // The tint is the category's own CATEGORY_STYLES colour (WCAG-safe
    // textColor first), passed in by the caller so this module stays
    // React-free; a category with no style row stays untinted (MEH-763 lock).
    const style = Object.hasOwn(styles, chip.iconSlug) ? styles[chip.iconSlug] : undefined;
    const iconColor = style ? (style.textColor ?? style.color) : undefined;
    return { ...chip, glyphSlug: chip.iconSlug, ...(iconColor ? { iconColor } : {}) };
  });
}

/**
 * First matched category ID, or null when none match. Retained for the
 * "does this chip match anything in the DB?" visibility check
 * (useMapFilters.js — a chip with no match is hidden). Filter params go
 * through resolveCategoryIds instead (all ids, MEH-1465).
 */
export function resolveCategoryId(chip, dbCategories) {
  const ids = resolveCategoryIds(chip, dbCategories);
  return ids.length > 0 ? ids[0] : null;
}

/**
 * Build the query params object to send to GET /producers given the
 * active chip state.
 */
export function chipStateToParams(state, dbCategories) {
  const params = {};
  // MEH-1465: multi-select OR — union the resolved ids of EVERY selected chip.
  // Dedup via a Set because aggregate chips can resolve to overlapping DB ids.
  // Always a list so the backend `category: list[int]` contract is uniform; the
  // api-client paramsSerializer (indexes:null) renders it as ?category=1&category=2.
  const keys = state.categoryKeys ?? [];
  if (keys.length > 0) {
    const ids = new Set();
    for (const key of keys) {
      const chip = CATEGORY_CHIPS.find((c) => c.key === key);
      for (const id of resolveCategoryIds(chip, dbCategories)) ids.add(id);
    }
    if (ids.size > 0) params.category = [...ids];
  }
  // MEH-1259: organic param no longer built — chip + backend filter removed.
  //
  // MEH-2130: one loop over the /map axes replaces nine hand-written lines, and
  // the loop now emits for EVERY /map axis. The one that did not was
  // `no_added_sugar` — a chip TOGGLE_CHIPS listed and FilterSheet rendered
  // while chipStateToParams sent nothing, so toggling it returned the
  // unfiltered set. MEH-2130 declared that gap as `mapParam: false` rather than
  // closing it inside a refactor bound to leave /map result sets identical; its
  // follow-up ticket removed the flag, which is the whole of the fix. Full
  // history on the axis in lib/filter-taxonomy.js.
  //
  // Per-axis notes that used to sit on these lines live on the axes now:
  // MEH-1087 (verified-only kosher → kashrut_verified_at), MEH-2046 (pickup is
  // OR-ed with the delivery axes server-side, so both chips on = union), and
  // MEH-1438 (vegetarian).
  for (const key of MAP_PARAM_KEYS) {
    if (!state[key]) continue;
    // MEH-4379: a refinement sends its own param (?kashrut_dairy=meat);
    // MEH-4368: styles share one repeatable ?cuisine=.
    addAxisApiParam(params, key);
  }
  return params;
}

/**
 * Map center + corner → approximate radius in kilometers (haversine
 * to the northwest corner of the viewport). Used by the
 * "חפש באזור זה" button to fetch producers inside the viewport.
 *
 * Duplicated here in a trimmed form rather than importing haversineKm
 * from lib/distance.js to keep this file DOM-free for easy testing.
 */
const EARTH_RADIUS_KM = 6371;
function toRad(deg) {
  return (deg * Math.PI) / 180;
}
export function boundsToCenterRadius(bounds) {
  if (
    !bounds ||
    typeof bounds.north !== "number" ||
    typeof bounds.south !== "number" ||
    typeof bounds.east !== "number" ||
    typeof bounds.west !== "number"
  ) {
    return null;
  }
  const lat = (bounds.north + bounds.south) / 2;
  const lng = (bounds.east + bounds.west) / 2;
  // Haversine from center to NE corner.
  const dLat = toRad(bounds.north - lat);
  const dLng = toRad(bounds.east - lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat)) *
      Math.cos(toRad(bounds.north)) *
      Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  // Round up so the fetched ring just covers the viewport. Clamp at 50 km:
  // the backend Haversine-in-SQL path full-scans the producers table and
  // 500s on very large radii (≥70 km observed). 50 km still covers the
  // largest realistic "zoomed-out Israel" viewport without the timeout.
  const radius_km = Math.min(50, Math.ceil(EARTH_RADIUS_KM * c));
  return { lat, lng, radius_km };
}

/**
 * MEH-2783 — the /producers category row uses the SAME 6 groups as /map.
 *
 * Returns one entry per group that has at least one visible DB category,
 * `{ ...chip, ids: [String id…] }` (ids = every DB category the group
 * resolves to, so a group tap selects the whole department). A visible DB
 * category that no group claims (a new admin category) keeps its own chip,
 * `{ key: String(id), ids: [String(id)], dbCategory }`, so nothing is ever
 * unreachable. The URL stays ?category=<id> — home cards deep-link one id.
 */
export function categoryGroupRow(dbCategories = [], visibleCategories = dbCategories, styles = {}) {
  const visible = new Set(visibleCategories.map((c) => String(c.id)));
  const claimed = new Set();
  const rows = [];
  for (const chip of withResolvedIcons(CATEGORY_CHIPS, dbCategories, styles)) {
    if (!chip.slugs) continue;
    // An id claimed by an earlier group is not re-offered (defensive: the
    // taxonomy puts each slug in one group).
    const ids = resolveCategoryIds(chip, dbCategories).map(String).filter((id) => !claimed.has(id));
    ids.forEach((id) => claimed.add(id));
    if (ids.some((id) => visible.has(id))) rows.push({ ...chip, ids });
  }
  for (const c of visibleCategories) {
    const id = String(c.id);
    if (claimed.has(id)) continue;
    claimed.add(id);
    rows.push({ key: id, ids: [id], dbCategory: c });
  }
  return rows;
}

/** MEH-2783 — tap on a group: active (any id selected) → drop all its ids; else add them. */
export function toggleCategoryGroup(selected = [], ids = []) {
  const on = ids.some((id) => selected.includes(id));
  if (on) return selected.filter((id) => !ids.includes(id));
  return [...selected, ...ids.filter((id) => !selected.includes(id))];
}
