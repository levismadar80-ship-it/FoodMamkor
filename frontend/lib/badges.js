// @ts-check
/**
 * Badge system (MEH-18). Pure functions — no React, no DOM.
 *
 * Badges (Phase B fold, April 2026):
 *   verified     (manual)  — producer.verification_tier === "verified"   (MEH-762; ADR-022 tier — replaced the legacy admin-verified flag)
 *   recommended  (manual)  — producer.is_recommended
 *   (license REMOVED — MEH-2213: the licence number is typed by the business
 *    and sits beside the ADR-022 verified seal, the admin-checked signal for
 *    the same fact. The field is still served and still drives owner/admin
 *    surfaces; it simply lights no badge.)
 *   new          (auto)    — producer.days_since_created <= 30
 *   grass_fed    (manual)  — producer.grass_fed
 *   vegan_all    (manual)  — producer.vegan_scope === "all"       (owner declaration, MEH-1508 chunk 3ב-2)
 *   vegetarian_all (manual) — producer.vegetarian_scope === "all" (owner declaration, MEH-1508 chunk 3ב-2); a vegan_scope "all" business matches ?vegetarian_all too (MEH-4459) but wears only vegan_all
 *   (organic REMOVED — MEH-1259: self-declared organic_certified presented an
 *    unverified claim as a certificate; hidden until an admin-verified flow.)
 *   gluten_free  (manual)  — has_gluten_free_products  (any product is_gluten_free,  MEH-479)
 *   vegetarian   (manual)  — has_vegetarian_products   (any product is_vegetarian OR is_vegan, MEH-1438)
 *   vegan        (manual)  — has_vegan_products        (any product is_vegan,        MEH-479)
 *   lactose_free (manual)  — has_lactose_free_products (any product is_lactose_free, MEH-479)
 *   no_added_sugar (manual) — has_no_added_sugar_products (any product is_no_added_sugar, MEH-1934)
 *   (low_carb REMOVED — MEH-2047: a nutrition claim no standard defines;
 *    EU/UK 1924/2006 does not permit it and ת"י 1145 does not cover
 *    carbohydrates. has_low_carb_products is still served by the API and is
 *    still declared in lib/schemas.js — it simply lights no badge.)
 *   kosher       (verified) — producer.kashrut_verified_at present (admin-verified cert, MEH-986; free-text producer.kosher drives NO badge)
 *   delivery     (auto)    — producer.has_delivery OR delivery_count > 0, SUPPRESSED for a
 *                            delivery-only business (MEH-1841 — specific supersedes generic)
 *   (products REMOVED — MEH-1846: it lit on products_count >= 3, true for
 *    effectively every approved business, so it differentiated nothing and
 *    diluted the badges that do. products_count itself is unchanged.)
 *
 * Priority (highest first — drives the card's max-2 truncation):
 *   verified > recommended > reservist_owned (MEH-4339) > new > grass_fed > vegan_all > vegetarian_all > gluten_free > vegetarian > vegan > lactose_free > no_added_sugar > kosher > delivery
 *   (MEH-1934: the two new diet badges join the diet run, after lactose_free.
 *    They therefore outrank kosher and delivery, which is how every other diet
 *    badge already sits — consistency with the existing group, not a claim
 *    that a self-declared diet marking matters more than a verified kashrut
 *    certificate. Worth revisiting if the diet run keeps growing, since only
 *    the top 2 reach a card.)
 *
 * ProducerCard renders the top-priority 2 with `topBadges(producer, 2)`.
 * ProducerDetail renders everything with `allBadges(producer)`.
 *
 * MEH-1753 — Label Scope Contract (.claude/rules/labels.md). Every entry
 * declares TWO fields beyond its rendered copy:
 *   - scope    ∈ business | any-product | facility — WHAT the label applies to.
 *   - evidence ∈ self-declared | admin-verified | editorial | system — WHO
 *                established it.
 * A badge is a label in exactly the contract's sense: a term attached to a
 * business as a claim about it. The four precedents the contract encodes
 * (MEH-986 kosher · MEH-1259 organic · MEH-1439 diet tooltips · MEH-1492
 * editor's pick) are ALL badge incidents, so BADGE_CONFIG was the one label
 * surface still outside the rule that its own history wrote.
 *
 * This is METADATA ONLY. No rendered string changes, and none may: the fields
 * are inert at render time and `LabelScopeContract.test.js` asserts the full
 * label set is byte-identical.
 *
 * ELEVEN of these keys also exist as filter axes in lib/filter-taxonomy.js
 * (ten by the same key, plus `delivery` <-> `has_delivery`; MEH-1508 chunk
 * 3ב-2 added `vegan_all` / `vegetarian_all` to the original nine). Their scope and
 * evidence are NOT hand-copied here in the sense that matters: an equality
 * assertion in LabelScopeContract.test.js requires each pair to agree, so a
 * change to one side without the other goes red.
 *
 * MEH-2214 corrects what this paragraph used to say next. It read: "They are
 * declared rather than imported because the LABELS legitimately differ -- the
 * `verified` badge reads "מאומת" while its axis reads "רישוי מאומת"." That was
 * true when written and is now false, and `verified` was the LAST pair it was
 * true of: measured across all nine, the other eight already agreed
 * character-for-character, so today every pair does.
 *
 * The guard still does not compare labels, and that is now a deliberate
 * ALLOWANCE rather than a description of the state. The contract governs what
 * a label CLAIMS (scope) and WHO established it (evidence); copy is a separate
 * decision, and a future axis may legitimately need wording a badge does not.
 * Asserting equality would freeze that door shut, so it stays open on purpose
 * -- not because anything currently differs.
 */

import { parseNaiveUtc } from "./dates";

// Display-only metadata = none. Labels + tooltips resolve via
// t(`kashrut.badges.${key}.label`/`tooltip`). The `code` axis is the
// API contract from the backend. MEH-4352 removed `artisan-dairy` and MEH-4159
// `organic-kosher`; a stored unknown code is skipped wherever this is read,
// never rendered.
// Here and not in KashrutBadgeStrip.jsx: every card reads it, and from there it
// brought the certificate viewer into the first load of every list (30/12/2026).
export const CODE_TO_KEY = {
  rabanut: "rabanut",
  badatz: "badatz",
  chalak: "chalak",
  mehadrin: "mehadrin",
  shmitta: "shmitta",
  kilayim: "kilayim",
};

// MEH-2740: each badge's label and tooltip live in messages/{he,en}.json under
// `badges.<key>.label` / `badges.<key>.tooltip` — read them with useBadgeCopy()
// (lib/use-badge-copy.js). This registry holds only logic and metadata.
export const BADGE_CONFIG = {
  verified: {
    key: "verified",
    // Matches FILTER_AXES.verified. An admin checked a licence or exemption
    // document against the Ministry of Health register (ADR-022).
    scope: "business",
    evidence: "admin-verified",
    // MEH-762: ADR-022 tier-1 copy lock (terms §4.2-aligned). Replaces the
    // pre-ADR-022 over-claim ("עבר אימות זהות ורישוי"). (MEH-2740: the
    // copy now lives in messages, en included.)
    color: "primary",
  },
  recommended: {
    key: "recommended",
    // The 4th evidence value, added by MEH-1753. `recommended` is neither
    // self-declared (the owner cannot set it) nor admin-verified (nothing is
    // checked against an external register) — it is an editor's opinion, and
    // ADR-030 bans buying it. Filing it under either existing value would have
    // been the MEH-1492 over-claim again: "admin-verified" reads as an earned
    // status. scope is `business` — it is the whole business being chosen.
    scope: "business",
    evidence: "editorial",
    // MEH-1492: renamed מומלץ → "בחירת העורכות" (MEH-3397: plural) — the label now names who stands
    // behind the opinion (an editor), and the popover links out to the /about
    // criteria + the ADR-030 "can't be bought" promise (aboutHref below).
    // MEH-1492: the badge popover links here (BadgeRow wraps the tooltip in a
    // LocaleLink when aboutHref is set — mirrors the verified → /about#verification
    // pattern, MEH-1336). Editorial opinion → publish the criteria.
    // MEH-3667: the full text moved from /about to /about/badges, same anchor.
    aboutHref: "/about/badges#editors-pick",
    color: "accent",
  },
  // MEH-2213: the "license" badge is REMOVED from every reader surface. It was
  // fed by the licence number the business types at registration (MEH-530) and
  // sat beside the ADR-022 verified seal — the admin-checked signal for the same
  // fact. On a business carrying both, the two claims consumed both visible card
  // slots (v4 LOCK max 2) and pushed kashrut into the "+N". The field is
  // unchanged on the API contract, in lib/schemas.js and on every owner/admin
  // surface; it simply lights no badge, the shape MEH-1259 used to retire
  // "organic" and MEH-1846 used to retire "products".

  new: {
    key: "new",
    // The first live use of `system`, which labels.md reserved and left with
    // no example. Nobody asserts this and nobody verifies it: it is computed
    // from `days_since_created` (:225), which is what `system` was reserved
    // for. scope is `business` — the business joined recently, not a product.
    scope: "business",
    evidence: "system",
    // MEH-792: was "secondary" — an alias of primary ever since MEH-703
    // collapsed brand-secondary into primary.
    // MEH-1168 P1: demoted primary → muted (tonal cream/hairline). Solid green
    // is reserved for the single primary CTA (the WhatsApp action) per
    // DESIGN.md § Action hierarchy — a solid-green "חדש" chip competed with it.
    color: "muted",
  },
  // MEH-1259 (P0 legal — חוק להסדרת תוצרת אורגנית תשס"ה-2005): the public
  // "אורגני" badge is REMOVED. It lit on the self-declared producer.organic_certified
  // boolean while the tooltip claimed "תעודת אורגני בתוקף" — presenting an
  // unverified self-declaration as a certificate (same risk family as MEH-986
  // kosher). Hidden until an admin-verified flow exists (post-launch, Option B —
  // KashrutBadgeRequest pattern). The column + owner toggle + admin checkbox are
  // KEPT (zero data loss); only the public badge/chip/filter surfaces are gone.
  grass_fed: {
    key: "grass_fed",
    // Matches FILTER_AXES.grass_fed. scope is `business`, NOT `any-product`:
    // it reads off `producer.grass_fed` (:234), a whole-business marking, and
    // is the one non-diet member of the self-declared group.
    scope: "business",
    evidence: "self-declared",
    color: "muted",
  },
  // MEH-1439: tooltips state any-product semantics, not an all-products claim.
  // The badge lights on has_X_products (ANY marked product, MEH-479) — the old
  // copy ("כל המוצרים", "המוצרים מתאימים") over-claimed the whole catalog (same
  // over-claim risk family as MEH-1259 organic).
  gluten_free: {
    key: "gluten_free",
    // Matches FILTER_AXES.gluten_free. `any-product`, never `business`: the
    // badge lights on `has_gluten_free_products` — ANY marked product in the
    // catalog (MEH-479). Reading it as a whole-business property is the exact
    // MEH-1439 over-claim, and its tooltip (messages `badges.<key>.tooltip`) is worded to prevent it.
    scope: "any-product",
    evidence: "self-declared",
    color: "muted",
  },
  // MEH-1438: vegetarian badge — lights on has_vegetarian_products (aggregation
  // counts is_vegan too, since a vegan product is vegetarian). Priority sits
  // after gluten_free, before vegan.
  vegetarian: {
    key: "vegetarian",
    // Matches FILTER_AXES.vegetarian. `any-product`, never `business`: the
    // badge lights on `has_vegetarian_products` — ANY marked product in the
    // catalog (MEH-479). Reading it as a whole-business property is the exact
    // MEH-1439 over-claim, and its tooltip (messages `badges.<key>.tooltip`) is worded to prevent it.
    scope: "any-product",
    evidence: "self-declared",
    // MEH-1508 chunk 3ב-2 (§6.6, LOCKED): scope in the term, matching the axis.
    color: "muted",
  },
  vegan: {
    key: "vegan",
    // Matches FILTER_AXES.vegan. `any-product`, never `business`: the
    // badge lights on `has_vegan_products` — ANY marked product in the
    // catalog (MEH-479). Reading it as a whole-business property is the exact
    // MEH-1439 over-claim, and its tooltip (messages `badges.<key>.tooltip`) is worded to prevent it.
    scope: "any-product",
    evidence: "self-declared",
    // MEH-1508 chunk 3ב-2 (§6.6, LOCKED): scope in the term, matching the axis.
    color: "muted",
  },
  // MEH-1508 chunk 3ב-2 — the 100% layer (card §6.4, copy LOCKED). Matches
  // FILTER_AXES.vegan_all / vegetarian_all (SHARED_CLAIMS pairs). `business`,
  // never `any-product`: it reads the owner's declaration about EVERYTHING she
  // sells (`vegan_scope === "all"`), not a product flag. `self-declared`: the
  // admin approval cross-checks it against the catalog, but no external
  // register is consulted — so it wears the muted pill and no tick, the
  // MEH-1259 pattern and never MEH-1087's (verified kashrut). The tooltip says
  // whose word it is, which is the whole of the attribution model (§2).
  vegan_all: {
    key: "vegan_all",
    scope: "business",
    evidence: "self-declared",
    // MEH-2677 (Sapir 05/11): was «100% טבעוני» — readers did not parse the
    // percent. Deliveroo / Uber Eats / Yelp: one word for the whole business,
    // "… friendly" for partial (ours: «מתאים לטבעונים»).
    color: "muted",
  },
  vegetarian_all: {
    key: "vegetarian_all",
    scope: "business",
    evidence: "self-declared",
    // MEH-2677: was «100% צמחוני».
    color: "muted",
  },
  lactose_free: {
    key: "lactose_free",
    // Matches FILTER_AXES.lactose_free. `any-product`, never `business`: the
    // badge lights on `has_lactose_free_products` — ANY marked product in the
    // catalog (MEH-479). Reading it as a whole-business property is the exact
    // MEH-1439 over-claim, and its tooltip (messages `badges.<key>.tooltip`) is worded to prevent it.
    scope: "any-product",
    evidence: "self-declared",
    color: "muted",
  },
  // MEH-1934: tooltip carries any-product semantics (MEH-1439) — "לעסק יש
  // מוצרים … מסומנים בקטלוג", never a whole-business claim. Sapir-LOCKED copy.
  // (Its low_carb sibling was withdrawn in MEH-2047 — see the header note.)
  no_added_sugar: {
    key: "no_added_sugar",
    // Matches FILTER_AXES.no_added_sugar. `any-product`, never `business`: the
    // badge lights on `has_no_added_sugar_products` — ANY marked product in the
    // catalog (MEH-479). Reading it as a whole-business property is the exact
    // MEH-1439 over-claim, and its tooltip (messages `badges.<key>.tooltip`) is worded to prevent it.
    scope: "any-product",
    evidence: "self-declared",
    color: "muted",
  },
  kosher: {
    key: "kosher",
    // Matches FILTER_AXES.kosher. STATIC, and deliberately so: MEH-1711 makes
    // the LABEL dynamic (resolveBadgeLabel names the actual certification when
    // there is exactly one code, else falls back to the string below), but the
    // claim's scope and evidence are invariant across every branch of that
    // resolution — an admin stamped `kashrut_verified_at` either way (MEH-986,
    // expiry-enforced MEH-1260). Metadata that varied with the rendered string
    // would be describing the copy, not the claim.
    scope: "business",
    evidence: "admin-verified",
    // MEH-1711: "כשר" was our own synthesized label — the bare word claims a
    // kashrut standard without naming which one, the over-claim MEH-1418
    // already rejected once for the filter chip (attribute-labels.js:61,
    // Sapir-LOCKED per MEH-1087) without taking the badge in the same round.
    // This is now the FALLBACK only: BadgeRow resolves the actual certification
    // name ("חלק", "בד״ץ", …) from producer.kashrut_badges when there is
    // exactly one code, and falls back to this string on zero or 2+ codes —
    // where naming a single certificate would itself be a misstatement.
    // Industry precedent: ACM/Booking.com 2024 — the objection was to the
    // self-synthesized label, and the remedy was naming the third-party
    // certification instead. (MEH-2740: the words now live in messages
    // `badges.kosher.*`, he + en.)
    color: "muted",
  },
  delivery: {
    key: "delivery",
    // Same CLAIM as FILTER_AXES.has_delivery — same label ("משלוח"), same
    // scope, same evidence — under a different KEY, which is why the equality
    // guard maps the pair explicitly. The PREDICATES differ (the badge also
    // counts `delivery_count > 0` and is suppressed for a delivery-only
    // business, MEH-1841) and that is fine: the contract governs what the
    // label claims and who established it, not how the boolean is computed.
    scope: "business",
    evidence: "self-declared",
    color: "muted",
  },
  // MEH-2693 «עסק של מילואימניקים» — the owner ticks it in the dashboard
  // (ReservistOwnedCard). `business` scope (a claim about the owners), and
  // `self-declared`: no document is asked for or stored, which the tooltip
  // says in so many words (the MEH-1259 pattern — muted pill, no tick).
  // Copy approved word-for-word by Sapir 05/11. No filter axis yet (none
  // until ≥5 businesses carry it), so there is no FILTER_AXES twin to pair.
  reservist_owned: {
    key: "reservist_owned",
    scope: "business",
    evidence: "self-declared",
    color: "muted",
  },
  // MEH-2716 «מצילים מזון» — the second `system` badge, after «חדש». Nobody
  // declares it: the server sets `rescued_recently` when the business saved a
  // surprise bag (handed over, or given away free) in the last 30 days, and
  // never while the rescue pilot is off. Approved by Sapir 06/11 as an
  // automatic badge rather than a self-declaration (research §4).
  // MEH-4159: certificate badges. The admin checked a document and entered
  // the expiry printed on it; the server sends only the live ones
  // (producer.cert_badges, cert_badges.py), so an expired one never arrives.
  cert_organic: {
    key: "cert_organic",
    scope: "business",
    evidence: "admin-verified",
    color: "primary",
  },
  cert_olive_oil_lab: {
    key: "cert_olive_oil_lab",
    scope: "business",
    evidence: "admin-verified",
    color: "primary",
  },
  cert_olive_oil_board: {
    key: "cert_olive_oil_board",
    scope: "business",
    evidence: "admin-verified",
    color: "primary",
  },
  // MEH-4159: «בעונה» — nobody declares it. The server sets producer.in_season
  // to the category slug in season this Israel month (SEASON_MONTHS).
  in_season_oil: {
    key: "in_season_oil",
    scope: "business",
    evidence: "system",
    color: "muted",
  },
  // MEH-4406: a fruit or vegetable business with a product in season, read
  // from its own product names (backend/app/services/produce_season.py).
  in_season_fruit: {
    key: "in_season_fruit",
    scope: "business",
    evidence: "system",
    color: "muted",
  },
  in_season_veg: {
    key: "in_season_veg",
    scope: "business",
    evidence: "system",
    color: "muted",
  },
  in_season_honey: {
    key: "in_season_honey",
    scope: "business",
    evidence: "system",
    color: "muted",
  },
  rescue_saving: {
    key: "rescue_saving",
    scope: "business",
    evidence: "system",
    color: "muted",
  },
  // MEH-1846: the products badge is REMOVED. It lit on products_count >= 3,
  // which is true for effectively every approved business — manual approval
  // means a business with no catalog is not live — so it differentiated
  // nothing and diluted the badges that do (trust inflation: 3 targeted
  // signals beat 7 diffuse ones). MEH-1124 had already hidden it from
  // ProducerHeader as information-class noise; this completes that decision
  // across every surface. Catalog richness is still communicated by the card's
  // price label + description and the detail page's products section, and the
  // nudge to fill a catalog belongs to ProfileCompletenessCard, not to a
  // consumer-facing badge. producer.products_count is UNCHANGED — it is a
  // data field with non-badge consumers (ProfileCompletenessCard.jsx:141).
};

// Priority order — left = highest. Exposed for tests.
// MEH-2213: "license" left this list with its BADGE_CONFIG entry. MEH-1492's
// ordering rule (a regulatory fact outranks an editorial opinion) is what put
// it above "recommended"; with the badge gone the rule has nothing left to
// order here, and "recommended" now follows "verified" directly.
export const BADGE_PRIORITY = [
  "verified",
  "recommended",
  // MEH-4339 (Sapir 06/12): the reservist claim moved up from last. It is the
  // one badge a narrow card is sure to show after the admin/editorial ones —
  // the Airbnb Superhost / Etsy Star Seller pattern (one owner badge on the
  // search card). Still self-declared and muted; the tooltip says so.
  "reservist_owned",
  "new",
  // MEH-1259: "organic" removed — see BADGE_CONFIG note above.
  "grass_fed",
  // MEH-1508 chunk 3ב-2: the whole-business diet declarations lead the diet
  // run, beside grass_fed (the other business-scope self-declaration) and
  // ahead of the any-product badges, which say strictly less.
  "vegan_all",
  "vegetarian_all",
  "gluten_free",
  "vegetarian",
  "vegan",
  "lactose_free",
  // MEH-1934: allBadges() iterates THIS array, not BADGE_CONFIG — a badge
  // defined in the config but missing here is silently never rendered. The
  // `toHaveLength` pin in badges.test.js is what catches that, and it caught
  // exactly this omission during MEH-1934.
  "no_added_sugar",
  "kosher",
  // MEH-4159: document-backed product facts sit with kashrut.
  "cert_organic",
  "cert_olive_oil_lab",
  "cert_olive_oil_board",
  "delivery",
  // MEH-2716: after the product facts, ahead of the identity claim — earned
  // by what the business did this month, never by what it says.
  "rescue_saving",
  // MEH-4159: a calendar fact, after what the business did.
  "in_season_oil",
  "in_season_honey",
  "in_season_fruit",
  "in_season_veg",
  // MEH-1846: products removed — see the BADGE_CONFIG note above.
  // (MEH-2693 had reservist_owned here, last; MEH-4339 moved it up.)
];

const NEW_DAYS = 30;

// MEH-4159: the server sends only live certificate codes.
function hasCert(producer, code) {
  return Array.isArray(producer.cert_badges) && producer.cert_badges.includes(code);
}

function earnsBadge(producer, key, now) {
  if (!producer) return false;
  switch (key) {
    case "verified":
      // MEH-762: drive off the ADR-022 public tier, NOT the legacy admin-
      // verified flag (which over-claimed). verification_tier is computed in
      // ProducerListOut (schemas.py); "verified" === a checked license/exemption
      // document. The legacy field stays (Chunk 4 = badge role only) — its full
      // retirement + the trust_tier coupling are MEH-766.
      return producer.verification_tier === "verified";
    case "recommended":
      return !!producer.is_recommended;
    case "new":
      return (
        typeof producer.days_since_created === "number" &&
        producer.days_since_created >= 0 &&
        producer.days_since_created <= NEW_DAYS
      );
    // MEH-1259: no "organic" case — the badge is removed from public surfaces
    // (see BADGE_CONFIG note). producer.organic_certified stays on the payload
    // (owner/admin managed) but drives NO public badge.
    case "grass_fed":
      return !!producer.grass_fed;
    case "reservist_owned":
      return producer.reservist_owned === true;
    case "rescue_saving":
      return producer.rescued_recently === true;
    case "cert_organic":
      return hasCert(producer, "organic-certified");
    case "cert_olive_oil_lab":
      return hasCert(producer, "olive-oil-lab");
    case "cert_olive_oil_board":
      return hasCert(producer, "olive-oil-board");
    case "in_season_oil":
      return producer.in_season === "oil";
    case "in_season_honey":
      return producer.in_season === "honey";
    case "in_season_fruit":
      return producer.in_season === "fruit";
    case "in_season_veg":
      return producer.in_season === "veg";
    case "gluten_free":
      // MEH-293/MEH-479: aggregated from products.is_gluten_free.
      return !!producer.has_gluten_free_products;
    case "vegan_all":
      return producer.vegan_scope === "all";
    case "vegetarian_all":
      // MEH-1508 chunk 3ב-2 (decision 03/11): vegan ⊆ vegetarian, so a
      // business that declared BOTH wears only «טבעוני» — two whole-business badges
      // would spend both card slots on one fact. Same supersession shape as the
      // partial twins below.
      if (producer.vegan_scope === "all") return false;
      return producer.vegetarian_scope === "all";
    case "vegetarian":
      // MEH-1438: aggregated has_vegetarian_products (is_vegetarian OR is_vegan).
      // MEH-1508 chunk 3ב-2 — specific supersedes generic (the MEH-1841 shape
      // the delivery case below uses): a business that declared «צמחוני»
      // does not also wear «מתאים לצמחונים», which says strictly less about
      // the same fact and would spend the card's second slot on a repeat.
      if (producer.vegetarian_scope === "all") return false;
      return !!producer.has_vegetarian_products;
    case "vegan":
      // MEH-1508 chunk 3ב-2: same supersession as vegetarian above.
      if (producer.vegan_scope === "all") return false;
      return !!producer.has_vegan_products;
    case "lactose_free":
      return !!producer.has_lactose_free_products;
    // MEH-1934: a plain aggregate. Unlike vegetarian (which folds in is_vegan),
    // it is not implied by any other axis.
    case "no_added_sugar":
      return !!producer.has_no_added_sugar_products;
    case "kosher":
      // MEH-986 ch2 (P0 legal — חוק איסור הונאה בכשרות): the public kosher badge
      // must render ONLY for admin-verified kashrut, never from the free-text
      // producer.kosher field. kashrut_verified_at is stamped by the admin
      // approve flow (admin_kashrut.py:75, alongside kashrut_badges) — the same
      // "verified signal" shape the verified badge uses at :136. Free-text
      // producer.kosher now drives NO public badge.
      // MEH-1260: expiry enforcement — an expired certificate earns no badge.
      // Legacy rows verified before the expiry era carry NULL expires_at and
      // stay valid (do NOT break them). Mirrors producer_listing.py ?kosher.
      return isKashrutCurrent(producer, now);
    case "delivery":
      // MEH-1841 — specific supersedes generic. A delivery-only business
      // already carries the "משלוחים בלבד" pill on ProducerCard
      // (ProducerCard.jsx:382), so the generic "משלוח" badge sat next to it
      // saying strictly less about the same fact — two delivery chips on one
      // card. Suppressed here, at the derivation layer, so EVERY consumer
      // stays consistent: the card's top-2 row, the `+N` overflow popover
      // (which reads allBadges().slice(2)), and badgeCount which drives that
      // `+N`. Display-only — the ?delivery=true listing filter is a backend
      // query and is untouched.
      //
      // Gated on BOTH fields, mirroring the pill's condition verbatim, so the
      // generic badge yields only where the specific one actually renders.
      // (has_physical_location=false, offers_delivery=false) is rejected by the
      // owner form (ProducerForm.jsx:1047) and by the backend model
      // (schemas/schemas.py:1262) — but should a legacy row reach a card in
      // that state, the pill does not render, and suppressing here too would
      // leave it with no delivery indication at all.
      if (producer.has_physical_location === false && producer.offers_delivery) {
        return false;
      }
      // MEH-2046: reads the server-computed `delivers`, which IS the result of
      // producer_listing._has_delivery_condition(). It replaces
      // `has_delivery || delivery_count > 0` — a heuristic that had drifted
      // from the filter it was meant to reflect. `has_delivery` is a legacy
      // column no delivery predicate consults (producer_import.py:311-312), and
      // `delivery_count` counts delivery_areas rows, of which a NATIONWIDE
      // business has none. So a business that delivers everywhere passed the
      // delivery filter and rendered no delivery badge — MEH-1836's divergence,
      // reaching the user as a card that says nothing about the very axis they
      // filtered on. Do not reintroduce either operand as a fallback: a
      // fallback would restore the drift for exactly the rows that need it
      // least, and `delivers` is false only when the business genuinely does
      // not deliver.
      return !!producer.delivers;
    // MEH-1846: no products case — the badge is removed. producer.products_count
    // stays on the payload and keeps its non-badge consumers; it simply drives
    // no badge, the same shape MEH-1259 used to retire "organic".
    default:
      return false;
  }
}

/**
 * Ordered array of badge configs the producer has earned, highest
 * priority first.
 *
 * `now` (optional, here and in topBadges / badgeCount): the moment to judge a
 * dated badge by. A component passes `useNow()` so nothing reads the clock
 * while a page is prerendered (MEH-3987, lib/use-israel-today.js); without it
 * the clock is read, which is right for a script, a test or a server route.
 */
export function allBadges(producer, now) {
  return BADGE_PRIORITY.filter((k) => earnsBadge(producer, k, now)).map(
    (k) => BADGE_CONFIG[k],
  );
}

/**
 * MEH-4222 (Sapir 03/12, «הכל צריך להיות סיבה»): badges the CARD leaves out.
 * «חדש» sat on 26 of 26 cards at launch, so it told nothing apart (the
 * «הצטרפו לאחרונה» sort says it); «משלוח» is said by the card's «איך מקבלים»
 * line (components/CardFulfillmentLine.jsx). The business page keeps both.
 */
export const CARD_HIDDEN_BADGES = ["new", "delivery"];

/**
 * The «בעונה» badges, for a list that is itself «in season»
 * (home/HomeSeasonalNow.jsx, /producers/season): there every card holds one,
 * so it tells nothing apart (docs/DESIGN.md «Status pills»).
 */
export const SEASON_BADGES = ["in_season_oil", "in_season_fruit", "in_season_veg", "in_season_honey"];

/**
 * allBadges minus CARD_HIDDEN_BADGES — the card's whole set, for its +N.
 * `stated`: the badges the list's own title already says (SEASON_BADGES, or
 * the diet of a diet page); a badge every card in the list holds is left out.
 */
export function cardBadges(producer, now, stated = []) {
  return allBadges(producer, now).filter((b) => !CARD_HIDDEN_BADGES.includes(b.key) && !stated.includes(b.key));
}

/**
 * First `limit` card badges by priority. Used by ProducerCard (limit=2).
 */
export function topBadges(producer, limit = 2, now = undefined, stated = []) {
  return cardBadges(producer, now, stated).slice(0, Math.max(0, limit));
}

/**
 * MEH-2701: the /about/badges explainer groups every badge by WHO established
 * it (the `evidence` field of the Label Scope Contract). The page is generated
 * from BADGE_CONFIG through this function, so a new badge lands on the page
 * with no second edit. Order = strongest evidence first.
 */
export const BADGE_EVIDENCE_ORDER = [
  "admin-verified",
  "editorial",
  "self-declared",
  "system",
];

/** Path of the explainer section for one badge (its evidence group). */
export function badgeExplainerHref(badge) {
  return `/about/badges#${badge.evidence}`;
}

/**
 * [{ evidence, badges: [config, …] }, …] in BADGE_EVIDENCE_ORDER, each group
 * in BADGE_PRIORITY order. Empty groups are dropped.
 */
export function badgesByEvidence() {
  return BADGE_EVIDENCE_ORDER.map((evidence) => ({
    evidence,
    badges: Object.values(BADGE_CONFIG)
      .filter((badge) => badge.evidence === evidence)
      .sort(
        (left, right) =>
          BADGE_PRIORITY.indexOf(left.key) - BADGE_PRIORITY.indexOf(right.key),
      ),
  })).filter((group) => group.badges.length > 0);
}

/** Total count — handy for "..." overflow indicators. */
export function badgeCount(producer, now, stated = []) {
  return cardBadges(producer, now, stated).length;
}

// MEH-1260 / MEH-2518: admin-verified kashrut whose certificate has not
// expired. The ONE predicate for a public «כשר» claim — the kosher badge above
// and the producer-header fallback line both read it, so neither can show
// «כשר» for a lapsed certificate. Legacy NULL expiry stays valid (MEH-1260).
export function isKashrutCurrent(producer, now = new Date()) {
  return (
    !!producer?.kashrut_verified_at &&
    (!producer.kashrut_expires_at || parseNaiveUtc(producer.kashrut_expires_at) > now)
  );
}
