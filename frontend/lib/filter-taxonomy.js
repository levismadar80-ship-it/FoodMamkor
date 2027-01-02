// @ts-check
/**
 * Module:   filter-taxonomy
 * Purpose:  MEH-2130 — THE single definition of every consumer filter axis.
 *           One object per axis carrying its key, consumer label, Label Scope
 *           Contract metadata (scope × evidence × subtext), FilterSheet group,
 *           the surfaces that offer it, and the URL-param name each surface
 *           uses. Every other module derives; none re-declares.
 * Touches:  nothing — a React-free, DOM-free data module (same discipline as
 *           attribute-labels.js / map-chips.js, so pure-logic tests can import
 *           it without a renderer).
 * Does NOT: render anything, own chip ICONS (lib/chip-icons.js), own
 *           presentation ORDER inside a FilterSheet group (FilterSheet.jsx
 *           GROUP_CHIP_ORDER), or own category chips (lib/map-chips.js
 *           CATEGORY_CHIPS — a different axis type entirely, MEH-1181 LOCK).
 * Related:  lib/attribute-labels.js · lib/producer-filters.js ·
 *           lib/map-chips.js · lib/use-home-page.js ·
 *           components/ProducersClient.jsx ·
 *           app/[locale]/map/components/ServiceChipRow.jsx
 * History:  MEH-2130 (creation).
 *
 * WHY THIS MODULE EXISTS
 * ----------------------
 * Before this, one axis was declared in up to six places: its label in
 * ATTRIBUTE_LABELS, its surface membership in CHIPS_CONFIG *and* TOGGLE_CHIPS,
 * its group in PRODUCERS_CHIP_GROUPS *and* TOGGLE_CHIPS, and its URL param in
 * three hand-written serializers (buildChipParams, chipStateToParams,
 * use-home-page's initChips/updateURL pair). Nothing cross-checked them, so
 * they drifted — twice, measurably, and in the same direction each time:
 *
 *   - `pickup_points` (MEH-2046) reached /map only, though the backend filter
 *     `?pickup_points=true` is public and global (producers.py:136). A consumer
 *     saw "איסוף עצמי" on the map and nowhere else.
 *   - `no_added_sugar` (MEH-1934) reached CHIPS_CONFIG and TOGGLE_CHIPS but was
 *     never added to home's hydration/serialization pair, so the home chip's
 *     URL state could not round-trip. The identical omission MEH-1083 had
 *     already fixed once for the diet keys.
 *
 * Both are the shape MEH-1825 named for `?day=` vs `?delivery_day=`: two names
 * (or two membership lists) for one axis, caught by no gate. Deriving removes
 * the drift by construction — there is no second list left to disagree.
 *
 * ORDER IS DELIBERATELY NOT MEMBERSHIP.
 * `surfaces` decides WHETHER an axis appears; the *_CHIP_ORDER arrays below
 * decide WHERE in the row. They are separate because the two surfaces
 * genuinely order the same set differently (/map leads with the service pair,
 * the listing leads with quality+diet), and folding order into the axis would
 * force one surface to lie. `filterTaxonomy.test.js` asserts each order array
 * is an exact permutation of the membership it sorts, so an axis added here
 * without an order entry fails a test instead of silently sorting last.
 */

import SHARED from "@/lib/server-constants.json";

/**
 * Every axis, keyed by its canonical key.
 *
 * Field contract:
 *   key        — implicit (the object key). ALSO the /producers URL param name
 *                and the deep-link param home emits in navigateToChip.
 *   label      — NOT stored here (MEH-2748). The rendered consumer string lives
 *                in messages/{he,en}.json `filter_axes.<key>.label` and is
 *                attached at render time by lib/use-chip-copy.js. Text-only
 *                (Emoji-LOCK v2; the Phosphor leading glyph comes from
 *                lib/chip-icons.js).
 *   labelKey   — optional message key used INSTEAD of `filter_axes.<key>.label`,
 *                for an axis whose name is already a section of the site
 *                (MEH-3824: «סלי הפתעה» is the nav's own key, so a rename of
 *                the section renames the switch). No `filter_axes` entry then.
 *   scope      — business | any-product | facility (.claude/rules/labels.md).
 *   evidence   — self-declared | admin-verified | system.
 *   subtextKey — MEH-4467. The full key of a line this axis shares with another.
 *   hasSubtext — whether `filter_axes.<key>.subtext` exists in messages. When
 *                false the FilterSheet falls back to a BADGE_CONFIG tooltip
 *                (kosher · verified). All Hebrew copy is Sapir-LOCKED by its
 *                originating ticket — moved VERBATIM to he.json by MEH-2748.
 *   group      — FilterSheet section: offers | happenings | when | service | ordering | kashrut | supervisor |
 *                diet | allergens | cuisine | quality (price too).
 *   surfaces   — subset of ["home", "producers", "map"]. This is the ONLY
 *                membership declaration in the repo.
 *   homeParam  — home's own URL param name when it differs from `key`. Present
 *                on exactly one axis (see has_delivery). Absent ⇒ `key`.
 *   gate       — MEH-2767. Absent ⇒ the chip always renders. "count" ⇒ it
 *                renders only once DIET_CHIP_MIN (5) businesses in the
 *                unfiltered catalog carry it. "open_now" ⇒ the order-window
 *                gate (producer-filters.js openNowChipVisible). "facet" (MEH-4467) ⇒
 *                the list rows do not carry the answer, so FilterSheet offers
 *                the choice only when the server counted a business for it
 *                (lib/use-facet-counts.js); no count, no choice. The SAME gate
 *                applies on every surface — lib/producer-filters.js
 *                visibleAxisChips is the one function that reads it. Before
 *                MEH-2767 each surface kept its own gate list and they drifted
 *                (Sapir's two screenshots, 06/11).
 *   gateMin    — MEH-3824. How many businesses a "count" axis needs before its
 *                chip renders. Absent ⇒ DIET_CHIP_MIN (5). The offer axes
 *                use 1: one business with a bag is a working filter.
 *   mapParam   — false when /map deliberately emits NO param for this axis.
 *                Present on exactly one axis, and it marks a DEFECT, not a
 *                design choice (see no_added_sugar).
 *   parent     — MEH-4379. A refinement of another axis: FilterSheet draws it
 *                under its parent's row only while the parent is on, and
 *                turning the parent off turns it off (applyAxisToggle). It is
 *                never a row or a promoted chip of its own.
 *   exclusive  — MEH-4379. A set name: at most one axis of the set is on at a
 *                time (applyAxisToggle), because the API takes one value.
 *   apiParam   — MEH-4379. `[name, value]` the axis sends to GET /producers
 *                when it is not `<key>=true` (axisApiParam). The URL keeps
 *                `?<key>=1` like every other axis, so the round-trip is unchanged.
 *                Several axes may share a name (MEH-4368 `cuisine`): the
 *                serializers send each value (addAxisApiParam), OR on the server.
 */
/**
 * MEH-4368 — «סגנון מטבח», the closed list of backend/app/cuisine_styles.py,
 * read from server-constants.json in the same order (the dashboard picker and the sheet both read it). Labels:
 * messages `cuisine.styles.<code>` (Sapir 06/12). A style axis is
 * `cuisine_<code>`, sends `?cuisine=<code>` (OR between styles on the server)
 * and shows once one business in the catalog declared it.
 */
export const CUISINE_STYLE_CODES = /** @type {string[]} */ (SHARED.cuisine_styles);

/** At most this many styles per business (app/cuisine_styles.py MAX_CUISINE_STYLES). */
export const MAX_CUISINE_STYLES = SHARED.max_cuisine_styles;
/** The filter axis key of one cuisine style. */
export const cuisineAxisKey = (/** @type {string} */ code) => `cuisine_${code}`;

const CUISINE_AXES = Object.fromEntries(
  CUISINE_STYLE_CODES.map((code) => [
    cuisineAxisKey(code),
    {
      scope: "business",
      evidence: "self-declared",
      hasSubtext: false,
      group: "cuisine",
      surfaces: ["home", "producers", "map"],
      gate: "count",
      gateMin: 1,
      apiParam: ["cuisine", code],
      labelKey: `cuisine.styles.${code}`,
    },
  ]),
);

/**
 * MEH-4467 — «השגחה של בד״ץ או רב»: the bodies of backend/app/kashrut_supervisors.py, in
 * its order. Labels: messages `kashrut.supervisors.<code>`. A business is in
 * the answer with or without a rabbinate certificate, so this group never
 * stands under a kosher heading, and FilterSheet and DiscoveryAppliedFilters
 * say so with it (Kashrut (Prohibition of Deceit) Law 1983, section 3).
 */
export const SUPERVISOR_CODES = /** @type {string[]} */ (SHARED.kashrut_supervisors);
/** The filter axis key of one supervising body. */
export const supervisorAxisKey = (/** @type {string} */ code) =>
  `supervisor_${code.replace(/^sup-/, "").replaceAll("-", "_")}`;

const SUPERVISOR_AXES = Object.fromEntries(
  SUPERVISOR_CODES.map((code) => [
    supervisorAxisKey(code),
    {
      scope: "business",
      evidence: "admin-verified",
      hasSubtext: false,
      group: "supervisor",
      surfaces: ["home", "producers", "map"],
      gate: "count",
      gateMin: 1,
      apiParam: ["supervisor", code],
      labelKey: `kashrut.supervisors.${code}`,
    },
  ]),
);

/**
 * MEH-4467 — «אלרגנים»: a business with one product its owner declared free of
 * every allergen picked (natural_search.allergen_free_product: an owner who
 * filled nothing is not in the answer). The business's own list without gluten
 * (backend app/allergens.py FILTER_ALLERGENS), as in «התאמה אישית».
 */
const allergenAxisKey = (/** @type {string} */ code) => `no_${code}`;
const ALLERGEN_AXIS_KEYS = /** @type {string[]} */ (SHARED.filter_allergens).map(allergenAxisKey);
/** The ones the panel shows at once; the rest open with «עוד אלרגיות». */
export const COMMON_ALLERGEN_KEYS = /** @type {string[]} */ (SHARED.common_allergens).map(allergenAxisKey);
const ALLERGEN_AXES = Object.fromEntries(
  SHARED.filter_allergens.map((/** @type {string} */ code) => [
    allergenAxisKey(code),
    {
      scope: "any-product",
      evidence: "self-declared",
      hasSubtext: false, // the topic says it once (producers.personal_match.allergen_note)
      group: "allergens",
      surfaces: ["home", "producers", "map"],
      gate: "facet",
      apiParam: ["allergen_free", code],
    },
  ]),
);

/** MEH-4467 — «מחיר»: one product at up to this price, one choice at a time. */
const PRICE_AXIS_KEYS = /** @type {number[]} */ (SHARED.price_limits).map((n) => `price_${n}`);
const PRICE_AXES = Object.fromEntries(
  SHARED.price_limits.map((/** @type {number} */ limit) => [
    `price_${limit}`,
    {
      scope: "any-product",
      evidence: "self-declared",
      hasSubtext: true,
      // One line for every limit, kept with the first.
      ...(limit !== SHARED.price_limits[0] && { subtextKey: `filter_axes.price_${SHARED.price_limits[0]}.subtext` }),
      group: "quality",
      surfaces: ["home", "producers", "map"],
      gate: "facet",
      exclusive: "price",
      apiParam: ["price_up_to", limit],
    },
  ]),
);

export const FILTER_AXES = {
  // MEH-3824 (Sapir 25/11, option ב): what a business has on besides its
  // products — the map's four offer switches. /map only: the backend filters
  // (`?rescue_today` · `?group_buy` · `?event` · `?experience`) are OR-ed with
  // each other (services/offer_supply.py), and each reads the public list it
  // mirrors. `gateMin: 1` — one business with a bag today is worth a switch;
  // none means the switch is not drawn (Sapir: «אם לא קיימים סלים שלא יוצגו
  // המתגים»). Labels are the site's own section names (`labelKey`, Sapir approved 25/11).
  rescue_today: {
    scope: "business",
    evidence: "system",
    hasSubtext: false,
    labelKey: "nav.footer.rescue",
    group: "offers",
    surfaces: ["map"],
    gate: "count",
    gateMin: 1,
  },
  group_buy: {
    scope: "business",
    evidence: "system",
    hasSubtext: false,
    labelKey: "nav.footer.group_buys",
    group: "offers",
    surfaces: ["map"],
    gate: "count",
    gateMin: 1,
  },
  event: {
    scope: "business",
    evidence: "system",
    hasSubtext: false,
    labelKey: "nav.events",
    group: "happenings",
    surfaces: ["map"],
    gate: "count",
    gateMin: 1,
  },
  experience: {
    scope: "business",
    evidence: "system",
    hasSubtext: false,
    labelKey: "nav.experiences",
    group: "happenings",
    surfaces: ["map"],
    gate: "count",
    gateMin: 1,
  },
  // ── service ────────────────────────────────────────────────────────────
  // MEH-1082. Owner-toggled business property; no external check.
  has_delivery: {
    scope: "business",
    evidence: "self-declared",
    hasSubtext: false,
    group: "service",
    surfaces: ["home", "producers", "map"],
    // home writes and reads the legacy short name `?delivery=1`
    // (use-home-page updateURL / mount hydration). It predates the chip key
    // and is NOT renamed here: URL-param renames are explicitly out of
    // MEH-2130's scope, and a rename would break every bookmarked home URL.
    // The /producers deep-link still emits `?has_delivery=1` — navigateToChip
    // uses /producers' names on purpose (MEH-1826), and the
    // useHomePageDietChipsUrl suite pins exactly that asymmetry.
    homeParam: "delivery",
  },
  // MEH-2046 label + scope reasoning, MEH-1461 locked consumer string.
  // MEH-2130 promotes it from /map-local to all three surfaces: the backend
  // filter is public and global (`?pickup_points=true`, producers.py:136 →
  // producer_listing._pickup_condition), so the axis was never map-shaped —
  // only its config placement was.
  //
  // The subtext is load-bearing, not decoration: the predicate is an EXISTS
  // over the business's pickup AND market_stand location rows, which "איסוף
  // עצמי" alone does not tell a reader. Stopping that quiet over-claim is what
  // the Label Scope Contract is for.
  pickup_points: {
    scope: "business",
    evidence: "self-declared",
    hasSubtext: true,
    group: "service",
    surfaces: ["home", "producers", "map"],
  },
  // MEH-4222 (Sapir 03/12): the MEH-2598 `on_site` axis («חנות עם שעות
  // פתיחה») is gone from every surface. «איסוף עצמי» above now matches a
  // walk-in store too (producer_listing pickup arm), as Wolt / Yelp offer only
  // delivery vs pickup. The card's «חנות» tag stays. Backend `?on_site=` still
  // answers for old shared links.
  // MEH-4000: «הזמנה במהמקור» — the business takes orders on the site, the
  // same answer as the business page's «הוספה» (backend `?site_orders=true` →
  // producer_listing.site_orders_condition). AND-ed, not a service-group peer.
  // Not open_for_orders_now below: that one is the WhatsApp order window.
  // gateMin 1 (Sapir 29/11, mock approved: the chip shows once one business
  // takes orders), like the offer switches.
  site_orders: {
    scope: "business",
    evidence: "system",
    hasSubtext: true,
    group: "ordering", // MEH-4222: «איך מזמינים», its own heading (Sapir 3/12)
    surfaces: ["home", "producers", "map"],
    gate: "count",
    gateMin: 1,
  },
  // MEH-4074 (Sapir 22/12): «משלוח חינם», a delivery that can cost nothing:
  // a fee of 0, or free from an order total the business states (backend
  // `?free_delivery=true` → listing_extra_filters.free_delivery_condition).
  // One choice, not two: the page states the total. gateMin 1: hidden until one
  // business has it. The panel's own count (FilterSheet optionCounts, MEH-4239)
  // arrives after it opens, so without a gate the choice showed and vanished.
  free_delivery: {
    scope: "business",
    evidence: "self-declared",
    hasSubtext: true,
    group: "service",
    surfaces: ["home", "producers", "map"],
    gate: "count",
    gateMin: 1,
  },
  // MEH-4467 (Sapir 28/12, the four below and the allergens): «משלוח לכל הארץ»,
  // the owner's own switch. Not a refinement of has_delivery: on a phone that
  // row is on the page, not in the sheet.
  delivery_nationwide: {
    scope: "business",
    evidence: "self-declared",
    hasSubtext: false,
    labelKey: "map.producer_card.fulfillment.delivery_nationwide",
    group: "service",
    surfaces: ["home", "producers", "map"],
    gate: "count",
    gateMin: 1,
  },
  // MEH-4478's mark on one of its places. No mark = not known, so it is left out.
  accessible_entrance: {
    scope: "facility",
    evidence: "self-declared",
    hasSubtext: false,
    labelKey: "place_features.items.accessible_entrance",
    group: "service",
    surfaces: ["home", "producers", "map"],
    gate: "count",
    gateMin: 1,
  },
  // An average of 4.0 or more from 3 reviews up (rating-gate.js
  // CARD_RATING_MIN_REVIEWS: the same businesses whose card shows stars).
  // Default gateMin: under 5 such businesses it says who has reviews, not who is good.
  well_rated: {
    scope: "business",
    evidence: "system",
    hasSubtext: true,
    group: "quality",
    surfaces: ["home", "producers", "map"],
    gate: "count",
  },
  // MEH-4475 (Sapir 08/12, Easy has it): «פתוח בשבת», derived from what the
  // owner already filled: opening hours (business or a location) naming
  // Saturday with a time, or an order window with Saturday slots
  // (backend services/open_saturday.py). No hours = not listed, never «closed».
  // gateMin 1: hidden until one business is open on Saturday (prod 08/12: 0).
  open_saturday: {
    scope: "business",
    evidence: "self-declared",
    hasSubtext: false,
    group: "when",
    surfaces: ["home", "producers", "map"],
    gate: "count",
    gateMin: 1,
  },
  // MEH-1418 named WHAT was verified — a license or exemption document checked
  // by an admin against the Ministry of Health registry (ADR-022) — and the
  // longer phrasing carried that.
  //
  // MEH-2214 shortens it to match the badge and the seal. The axis is the same
  // claim on all three, so three names for it made the filter read as a fourth
  // thing a business could be. What MEH-1418 was protecting is unchanged: the
  // FilterSheet row still explains WHAT was checked, via BADGE_CONFIG.verified
  // .tooltip (see subtext below), which is where that sentence belongs.
  verified: {
    scope: "business",
    evidence: "admin-verified",
    hasSubtext: false, // FilterSheet uses BADGE_CONFIG.verified.tooltip
    group: "quality", // MEH-4222: trust sits with kashrut, not beside delivery
    surfaces: ["home", "producers", "map"],
    // MEH-4237: hidden while no business is verified (prod 03/12: 0 of 26),
    // so the switch never leads to an empty list.
    gate: "count",
    gateMin: 1,
  },
  // MEH-1881 wired the backend filter and put the chip on /producers only,
  // because that ticket scoped the other two surfaces out. MEH-2131 widens it:
  // "open now" is the highest-intent filter a directory has (HappyCow, Google
  // Maps), the predicate has been public and correct since MEH-1881, and after
  // MEH-2130 exposing it everywhere is one field rather than three edits.
  //
  // Copy is Sapir-LOCKED 19/08 (MEH-2131) and is the PLURAL form — it changed
  // from MEH-1881's singular "פתוח להזמנות עכשיו", matching how every other
  // chip in the row reads as a property of the businesses being listed rather
  // than of one business. Do not revert it to the singular.
  //
  // The subtext says "שהגדירו" and not "זמינים עכשיו" because nobody checks
  // that she actually answers (MEH-1652 copy-honesty: describe the declared
  // mechanic, never promise on the business's behalf). That distinction is the
  // whole axis: `order_window` is when the owner said she takes WhatsApp
  // orders, NOT when a shop is staffed — `opening_hours` is the other fact and
  // this filter deliberately ignores it (producer_listing.py
  // _open_for_orders_now_condition).
  //
  // The window is evaluated SERVER-side in Asia/Jerusalem (`israel_now()`), so
  // a visitor abroad gets the same answer a local does and the frontend never
  // sends a time — only the boolean. See lib/producer-filters.js
  // `openNowChipVisible` for the one place the client looks at a clock, and
  // why that is a visibility decision rather than a second filter.
  open_for_orders_now: {
    scope: "business",
    evidence: "self-declared",
    hasSubtext: true,
    group: "when", // MEH-3080 (22/12): «now» answers «מתי?»
    surfaces: ["home", "producers", "map"],
    gate: "open_now", // MEH-2767
  },

  // ── quality ────────────────────────────────────────────────────────────
  // MEH-1087 / MEH-1418. Sapir-LOCKED wording. Backend maps ?kosher=true to
  // kashrut_verified_at ONLY (producer_listing.py _kosher_condition), never the
  // free-text Producer.kosher — so this is admin-verified at business scope. A
  // FREE-TEXT kosher chip stays forbidden (חוק איסור הונאה בכשרות, MEH-986).
  kosher: {
    scope: "business",
    evidence: "admin-verified",
    hasSubtext: false, // FilterSheet uses BADGE_CONFIG.kosher.tooltip
    group: "kashrut",
    surfaces: ["home", "producers", "map"],
    gate: "count", // MEH-4237: shown once one business has verified kashrut
    gateMin: 1,
  },
  // MEH-4379 (MEH-4367, copy approved by Sapir 06/12): refinements of
  // «כשרות מאומתת», drawn under it only while it is on. The backend narrows
  // both to verified, unexpired kashrut (services/kashrut_filters.py), so a
  // business's own dairy declaration never makes an unverified one match.
  // No gate: they are offered exactly when their parent is.
  // MEH-4476 (Sapir 08/12): «בלי תעודת כשרות» — the OWNER said she has no
  // certificate (backend services/kashrut_status.py); a current certificate
  // always wins. Never a tag on the page. Not a refinement of «כשרות מאומתת»
  // (it is its opposite), so no `parent`; gated at one business.
  no_kashrut_certificate: {
    scope: "business",
    evidence: "self-declared",
    hasSubtext: false,
    group: "kashrut",
    surfaces: ["home", "producers", "map"],
    gate: "count",
    gateMin: 1,
  },
  kosher_mehadrin: {
    scope: "business",
    evidence: "admin-verified",
    hasSubtext: false,
    group: "kashrut",
    surfaces: ["home", "producers", "map"],
    parent: "kosher",
    apiParam: ["kosher_level", "mehadrin"],
  },
  kashrut_dairy: {
    scope: "business",
    evidence: "self-declared",
    hasSubtext: false,
    group: "kashrut",
    surfaces: ["home", "producers", "map"],
    parent: "kosher",
    exclusive: "kashrut_dairy",
    apiParam: ["kashrut_dairy", "dairy"],
    labelKey: "kashrut.kitchen.dairy", // one string for the badge line and the filter
  },
  kashrut_meat: {
    scope: "business",
    evidence: "self-declared",
    hasSubtext: false,
    group: "kashrut",
    surfaces: ["home", "producers", "map"],
    parent: "kosher",
    exclusive: "kashrut_dairy",
    apiParam: ["kashrut_dairy", "meat"],
    labelKey: "kashrut.kitchen.meat", // one string for the badge line and the filter
  },
  kashrut_parve: {
    scope: "business",
    evidence: "self-declared",
    hasSubtext: false,
    group: "kashrut",
    surfaces: ["home", "producers", "map"],
    parent: "kosher",
    exclusive: "kashrut_dairy",
    apiParam: ["kashrut_dairy", "parve"],
    labelKey: "kashrut.kitchen.parve", // one string for the badge line and the filter
  },
  // MEH-1507: a producer-level boolean column (models.py grass_fed),
  // owner-declared. It was /map-only from MEH-1082 until MEH-2767 — a leftover
  // of the pre-taxonomy surface-local lists, never a product decision (Sapir
  // 06/11 chose one rule for the list and the map). The backend filter
  // `?grass_fed=true` has always been public and global (producers.py:182).
  grass_fed: {
    scope: "business",
    evidence: "self-declared",
    hasSubtext: true,
    group: "quality",
    surfaces: ["home", "producers", "map"],
    gate: "count", // MEH-2767
  },

  // ── diet ───────────────────────────────────────────────────────────────
  // MEH-293: every diet filter is an EXISTS subquery over PRODUCTS (at least
  // one matching product in the catalog), so its scope is any-product and NOT
  // the whole business — the exact over-claim MEH-1507 makes explicit, and the
  // MEH-1439 tooltip incident. Subtext copy LOCKED (MEH-1507 §hebrew_copy).
  //
  // MEH-1508 chunk 3ב-2 (card §6.6, LOCKED 23/07): the two partial axes carry
  // their scope IN THE TERM — «מתאים לטבעונים» / «מתאים לצמחונים» — because
  // the 100% pair below now sits beside them, and a bare «טבעוני» next to
  // «100% טבעוני» would leave the reader to infer that the unqualified word
  // means "partial". MEH-2677 then gave the bare word to the whole-business
  // axis («טבעוני» / «צמחוני»), the Deliveroo / Uber Eats pattern — which
  // only works because the partial axes keep «מתאים ל…». The card's research
  // (HappyCow / easy / NN/g / Baymard) rejected a tooltip or a second subtext for this: scope lives in the label.
  // Subtexts are unchanged (MEH-1507 lock).
  vegan: {
    scope: "any-product",
    evidence: "self-declared",
    hasSubtext: true,
    group: "diet",
    surfaces: ["home", "producers", "map"],
    gate: "count", // MEH-2767
  },
  // MEH-1438: a vegan product counts as vegetarian (?vegetarian matches
  // is_vegetarian OR is_vegan) — see badges.js.
  vegetarian: {
    scope: "any-product",
    evidence: "self-declared",
    hasSubtext: true,
    group: "diet",
    surfaces: ["home", "producers", "map"],
    gate: "count", // MEH-2767
  },
  // MEH-1508 chunk 3ב-2 — the 100% layer. A DIFFERENT CLAIM from the partial
  // axes above, not a stricter version of the same one: the backend answers
  // `?vegan_all=true` from `Producer.vegan_scope == 'all'` ALONE
  // (producer_listing._SCOPE_ALL_FILTERS, PR #3448), so a bakery with one vegan
  // cookie satisfies `vegan` and must NOT satisfy `vegan_all`. Hence scope
  // `business` (the owner declared it about everything she sells) and evidence
  // `self-declared` (admin approval cross-checks the catalog, but nothing is
  // verified against an external register — the MEH-1259 pattern, which is why
  // no checkmark glyph either, card §6.4). Label and subtext LOCKED (§6.4/§6.6).
  //
  // The key IS the backend param name, which is what makes every surface's
  // URL/param plumbing (buildChipParams · chipStateToParams · use-home-page ·
  // filter-url) carry it with no per-surface wiring.
  //
  // MEH-2677 (Sapir 05/11): no longer a filter chip on any surface
  // (`surfaces: []`) — one chip per diet; the declaration shows as the card
  // badge only. The backend param still exists. Gluten / lactose have NO 100% axis: their business
  // layer is a facility question (§2, §6.3), not a catalog one.
  vegan_all: {
    // MEH-2677 (Sapir 05/11): was «100% טבעוני» — readers did not parse the
    // percent. Deliveroo / Uber Eats / Yelp: one word for the whole business,
    // "… friendly" for partial (ours: «מתאים לטבעונים»).
    scope: "business",
    evidence: "self-declared",
    hasSubtext: true,
    group: "diet",
    surfaces: [], // MEH-2677 (Sapir 05/11): one filter chip per diet — card badge only
  },
  vegetarian_all: {
    // MEH-2677: was «100% צמחוני».
    scope: "business",
    evidence: "self-declared",
    hasSubtext: true,
    group: "diet",
    surfaces: [], // MEH-2677 (Sapir 05/11): one filter chip per diet — card badge only
  },
  gluten_free: {
    scope: "any-product",
    evidence: "self-declared",
    hasSubtext: true,
    group: "diet",
    surfaces: ["home", "producers", "map"],
    gate: "count", // MEH-2767
  },
  lactose_free: {
    scope: "any-product",
    evidence: "self-declared",
    hasSubtext: true,
    group: "diet",
    surfaces: ["home", "producers", "map"],
    gate: "count", // MEH-2767
  },
  // MEH-1934: the fifth diet axis. Copy Sapir-LOCKED (MEH-1934 §hebrew_copy).
  // "מתאים לסוכרתיים" stays banned everywhere — a medical claim on top of a
  // self-declaration about a product.
  //
  // This axis carried `mapParam: false` from MEH-2130 until its own follow-up
  // ticket removed it. That flag was a PIN over a measured defect, never a
  // design choice:
  // before MEH-2130, chipStateToParams held nine hand-written
  // `if (state.<key>)` lines and `no_added_sugar` was not among them, while
  // TOGGLE_CHIPS listed the chip and FilterSheet rendered it — so toggling it
  // on /map returned the UNFILTERED set with no error anywhere. MEH-2130 was a
  // taxonomy refactor required to leave /map result sets identical, so it
  // declared the gap instead of quietly closing it inside a refactor, and said
  // a separate ticket would close it. That ticket is what removed the flag. The
  // axis now emits on all three surfaces, which is what the `surfaces` list
  // below has always promised.
  //
  // The pin was greppable by its own ticket identifier, and that identifier is
  // deliberately absent from this file now: a grep that still returns hits
  // cannot tell "the pin is live" from "someone wrote about the pin", which is
  // exactly the signal the pin existed to give.
  no_added_sugar: {
    scope: "any-product",
    evidence: "self-declared",
    hasSubtext: true,
    group: "diet",
    surfaces: ["home", "producers", "map"],
    gate: "count", // MEH-2767
  },
  // MEH-4368: «סגנון מטבח», one axis per style (CUISINE_AXES above).
  ...CUISINE_AXES,
  ...SUPERVISOR_AXES, // MEH-4467
  ...ALLERGEN_AXES,
  ...PRICE_AXES,
  // MEH-1259 (organic) and MEH-2047 (דל פחמימות) were REMOVED from the public
  // taxonomy — a self-declared certificate claim and an undefined term
  // respectively. Their columns and stored values are kept; they are absent
  // here on purpose so neither can be re-surfaced by accident.
};

/**
 * Render order for the /map FilterSheet source array (TOGGLE_CHIPS).
 * Byte-identical to the pre-MEH-2130 hand-written array order — /map's rendered
 * output must not move. FilterSheet applies its own within-group presentation
 * order (GROUP_CHIP_ORDER) on top of this; that split predates MEH-2130.
 */
/**
 * MEH-3824: the FilterSheet groups that live on /map ONLY (Sapir 25/11 chose
 * the map's «סינון» for them). The one exception to MEH-2767's "every surface
 * offers the same axes": surfaceParity.test.js holds every OTHER axis to that
 * rule, and holds these to exactly ["map"].
 */
export const MAP_ONLY_GROUPS = ["offers", "happenings"];

export const MAP_CHIP_ORDER = [
  // MEH-3824: the offer switches lead the sheet (FilterSheet GROUP_ORDER).
  "rescue_today",
  "group_buy",
  "event",
  "experience",
  "has_delivery",
  "pickup_points",
  "delivery_nationwide", // MEH-4467
  "free_delivery", // MEH-4074
  "site_orders", // MEH-4000
  "accessible_entrance", // MEH-4467
  "open_saturday", // MEH-4475
  "verified",
  "well_rated", // MEH-4467
  "kosher",
  "kosher_mehadrin", // MEH-4379: the kosher refinements follow their parent
  "kashrut_dairy",
  "kashrut_meat",
  "kashrut_parve",
  "no_kashrut_certificate", // MEH-4476
  "grass_fed",
  "vegan",
  "vegetarian",
  "gluten_free",
  "lactose_free",
  "no_added_sugar",
  ...ALLERGEN_AXIS_KEYS, // MEH-4467
  ...PRICE_AXIS_KEYS,
  ...CUISINE_STYLE_CODES.map(cuisineAxisKey), // MEH-4368
  ...SUPERVISOR_CODES.map(supervisorAxisKey), // MEH-4467
  // MEH-2131: last in the /map array. FilterSheet's own GROUP_CHIP_ORDER
  // decides where it sits inside the service section (it is unenumerated
  // there, so it sorts after verified/has_delivery/pickup_points) — this
  // position only has to exist and be stable.
  "open_for_orders_now",
];

/**
 * Render order for the shared listing config (home row + /producers sheet).
 *
 * Pre-MEH-2130 order is preserved exactly, with `pickup_points` inserted
 * IMMEDIATELY AFTER `has_delivery` — the pair is the point of this ticket, and
 * a fulfillment axis separated from its twin by `verified` would read as two
 * unrelated filters. Same pairing /map's ServiceChipRow already shows.
 */
export const LISTING_CHIP_ORDER = [
  "kosher",
  "kosher_mehadrin", // MEH-4379: the kosher refinements follow their parent
  "kashrut_dairy",
  "kashrut_meat",
  "kashrut_parve",
  "no_kashrut_certificate", // MEH-4476
  "grass_fed", // MEH-2767: beside kosher, its quality-group twin (same as /map)
  "vegan",
  "vegetarian",
  "gluten_free",
  "lactose_free",
  "no_added_sugar",
  ...ALLERGEN_AXIS_KEYS, // MEH-4467
  ...PRICE_AXIS_KEYS,
  ...CUISINE_STYLE_CODES.map(cuisineAxisKey), // MEH-4368: after diet, like the sheet
  ...SUPERVISOR_CODES.map(supervisorAxisKey), // MEH-4467
  "has_delivery",
  "pickup_points",
  "delivery_nationwide", // MEH-4467
  "free_delivery", // MEH-4074
  "site_orders", // MEH-4000
  "accessible_entrance", // MEH-4467
  "open_saturday", // MEH-4475
  "verified",
  "well_rated", // MEH-4467
  // MEH-1881: last in the row on purpose — the only axis whose answer changes
  // by the hour, so it reads as a refinement of the durable attributes above
  // rather than as a peer of them. MEH-2131 widened its `surfaces` to all
  // three; this position is unchanged, and `surfaces` remains the only thing
  // that decides which surfaces render it.
  "open_for_orders_now",
];

/** Every axis key offered on `surface`, in `order`. */
export function axisKeysFor(surface, order) {
  const members = Object.keys(FILTER_AXES).filter((key) =>
    FILTER_AXES[key].surfaces.includes(surface),
  );
  const rank = (key) => {
    const i = order.indexOf(key);
    // An unranked key sorts last rather than to index -1 (which would jump it
    // to the FRONT). filterTaxonomy.test.js asserts this branch is unreachable
    // in production, so the fallback is a safety net and never the answer.
    return i === -1 ? order.length : i;
  };
  return members.sort((a, b) => rank(a) - rank(b));
}

/**
 * Chip objects for a key list: `{ key, scope, evidence, hasSubtext, group }`.
 * MEH-2748: no words here. A renderer passes the chip through `useChipCopy()`
 * (lib/use-chip-copy.js), which adds `label` and `subtext` from messages, so
 * `chip.label` is still a plain string at the render site and chip rows render
 * byte-identical in Hebrew (MEH-1507's constraint).
 *
 * `surfaces` / `homeParam` / `mapParam` are deliberately NOT copied onto the
 * chip: they are wiring, and a chip object is what a renderer receives.
 */
export function chipsForKeys(keys) {
  return keys.map((key) => {
    const { scope, evidence, hasSubtext, group } = FILTER_AXES[key];
    return { key, scope, evidence, hasSubtext, group };
  });
}

/**
 * `{ key: false, … }` for a key list — the untouched-filters state.
 * @param {string[]} keys
 * @returns {Record<string, boolean>}
 */
export function defaultsForKeys(keys) {
  return Object.fromEntries(keys.map((key) => [key, false]));
}

/** The URL param name home uses for an axis (`?delivery=1` for has_delivery). */
export function homeParamFor(key) {
  return FILTER_AXES[key].homeParam ?? key;
}

/**
 * Whether /map emits a query param for an axis.
 *
 * No axis sets `mapParam: false` today — the only one that did was a pinned
 * defect rather than an intention, and it is fixed. The hook is kept because a
 * FUTURE axis may legitimately be display-only on /map; it is not kept as a
 * place to park a bug. Anything that lands here again needs the reason on the
 * axis and a test asserting the suppression is wanted.
 */
export function mapEmitsParam(key) {
  return FILTER_AXES[key].mapParam !== false;
}

/**
 * The CROSS-SURFACE axes — offered on all three discovery surfaces.
 *
 * This is what ATTRIBUTE_LABELS derives from, and membership in it is a PROMISE
 * that home, /producers and /map all render the axis with the same label
 * (attributeLabels.test.js turns that promise into a gate). Since MEH-2767
 * every offered axis is on all three surfaces; an axis that ever leaves one
 * drops out of this set by its own `surfaces`, with no second list to keep in
 * step — and surfaceParity.test.js goes red until that is a stated decision.
 */
export const SHARED_AXIS_KEYS = Object.keys(FILTER_AXES).filter((key) => {
  const s = FILTER_AXES[key].surfaces;
  return s.includes("home") && s.includes("producers") && s.includes("map");
});

/**
 * MEH-2767 — the axis keys carrying a given `gate` kind ("count" | "open_now"),
 * in declaration order. Derived, so a new gated axis needs no per-surface
 * list — only this field plus its count predicate in producer-filters.js
 * GATED_AXIS_PREDICATES (surfaceParity.test.js fails if the predicate is
 * missing).
 */
export function gatedAxisKeys(kind) {
  return Object.keys(FILTER_AXES).filter((key) => FILTER_AXES[key].gate === kind);
}

/**
 * MEH-4379 — the `[name, value]` an active axis sends to GET /producers.
 * `<key>=true` unless the axis declares `apiParam`. Every serializer that
 * builds API params from a chip state goes through this (buildChipParams,
 * map-chips chipStateToParams), so a refinement cannot be sent as `?kosher_mehadrin=true`.
 * @param {string} key
 * @returns {[string, string | boolean]}
 */
export function axisApiParam(key) {
  return FILTER_AXES[key]?.apiParam ?? [key, true];
}

/**
 * MEH-4368 — put `key`'s API param on `params`. A name already there becomes
 * a list (`?cuisine=mizrahi&cuisine=asian`, the api paramsSerializer repeats
 * the key), so several axes can share one repeatable param.
 * @param {object} params  the request params, written in place.
 * @param {string} key
 */
export function addAxisApiParam(params, key) {
  const out = /** @type {Record<string, unknown>} */ (params);
  const [name, value] = axisApiParam(key);
  if (!(name in out)) out[name] = value;
  else out[name] = [...[out[name]].flat(), value];
}

/** MEH-4379 — the axes drawn under `key`'s row in FilterSheet, in declaration order. */
function childAxisKeys(key) {
  return Object.keys(FILTER_AXES).filter((k) => FILTER_AXES[k].parent === key);
}

/**
 * MEH-4379 — a chip state read from a URL, made consistent: a refinement that
 * is on turns its parent on (a shared `?kashrut_meat=1` means kosher meat, and
 * the sheet can only show it under a lit parent), and an `exclusive` set keeps
 * only its first axis in declaration order (the API takes one value). Every
 * hydration site calls this, so a hand-edited link cannot leave a filter on
 * that no control shows.
 * @template {Record<string, any>} S
 * @param {S} state
 * @returns {S}
 */
export function normalizeAxisState(state) {
  /** @type {Record<string, any>} */
  const next = { ...state };
  const taken = new Set();
  for (const [k, axis] of Object.entries(FILTER_AXES)) {
    if (!next[k]) continue;
    if (axis.exclusive) {
      if (taken.has(axis.exclusive)) {
        next[k] = false;
        continue;
      }
      taken.add(axis.exclusive);
    }
    if (axis.parent) next[axis.parent] = true;
  }
  return /** @type {S} */ (next);
}

/**
 * MEH-4379 — the chip state after a tap on `key`. Toggles it; turning on an
 * axis of an `exclusive` set turns its siblings off; turning a `parent` off
 * turns its children off, so no hidden refinement keeps narrowing the list.
 * One pure function, called by every surface's toggle handler (/producers,
 * home, /map), so the three cannot disagree.
 * @template {Record<string, any>} S
 * @param {S} state
 * @param {string} key
 * @returns {S}
 */
export function applyAxisToggle(state, key) {
  const on = !state[key];
  /** @type {Record<string, any>} */
  const next = { ...state, [key]: on };
  const set = FILTER_AXES[key]?.exclusive;
  if (on && set) {
    for (const k of Object.keys(FILTER_AXES)) {
      if (k !== key && FILTER_AXES[k].exclusive === set && k in next) next[k] = false;
    }
  }
  if (!on) {
    for (const k of childAxisKeys(key)) if (k in next) next[k] = false;
  }
  return /** @type {S} */ (next);
}
