// @ts-check
/**
 * Module:   chip-icons
 * Purpose:  MEH-1418 — leading Phosphor icons for the toggle/attribute filter
 *           chips (verified · delivery · kosher · diet · quality) across the
 *           three discovery surfaces (home · /producers · /map) + FilterSheet.
 * Touches:  none — pure presentation, returns React elements only.
 * Does NOT: own chip labels (lib/attribute-labels.js) or chip config
 *           (lib/producer-filters.js CHIPS_CONFIG · lib/map-chips.js
 *           TOGGLE_CHIPS); render FilterSheet subtext (FilterSheet.jsx owns
 *           that, sourced from lib/badges.js BADGE_CONFIG tooltips). CATEGORY
 *           chips are text-only (MEH-683 D4) — their keys are absent from the
 *           map below, so their chips render byte-identical.
 * Related:  frontend/components/ChipScrollRow.jsx:236 (renders chip.icon inside
 *           an aria-hidden span, gap-1.5 before the label).
 * History:  MEH-1418 (creation). Emoji-LOCK v2 forbids emoji literals; Phosphor
 *           aria-hidden glyphs are the approved substitute (MEH-990 precedent).
 *
 * Kept separate from attribute-labels.js / map-chips.js on purpose: those are
 * React-free data modules imported by pure-logic tests (attributeLabels.test.js,
 * mapChips.test.js). Folding Phosphor JSX into them would pull a rendering
 * dependency into modules that are deliberately DOM-free.
 */
import {
  SealCheck,
  Truck,
  Certificate,
  Leaf,
  Carrot,
  GrainsSlash,
  Barn,
  Medal,
  DropSlash,
  Cube,
  Clock,
  HandHeart,
  ShoppingBagOpen,
  UsersThree,
  CalendarBlank,
  CalendarCheck,
} from "@phosphor-icons/react";
import { Apple, Hive, OliveOil } from "@/components/icons/FoodGlyphs";
import { ExperienceIcon, PickupIcon } from "@/lib/fulfillment-icons";
import { BrandSeedGlyph } from "@/components/icons/BrandSeedGlyph";

// key → Phosphor icon component. Keys mirror the attribute chip keys in
// CHIPS_CONFIG / TOGGLE_CHIPS. A key absent here (every category chip) yields
// no icon → the chip renders text-only, unchanged.
const CHIP_ICON_COMPONENTS = {
  verified: SealCheck,
  has_delivery: Truck,
  free_delivery: Truck,  // MEH-4074
  pickup_points: PickupIcon,  // MEH-2046; one glyph site-wide (lib/fulfillment-icons.js)
  // MEH-4000; the logo's seeds since 15/12 (Sapir's pick over ShoppingBag).
  site_orders: BrandSeedGlyph,
  open_saturday: CalendarCheck,  // MEH-4475
  // MEH-3824: the offer switches — the glyphs the site already uses for each
  // kind (ShoppingBagOpen on the bag row, the rest as in the mocks Sapir picked).
  rescue_today: ShoppingBagOpen,
  group_buy: UsersThree,
  event: CalendarBlank,
  // 15/12: a ticket, not the pot: the pot is the «מוכן» (prepared food)
  // category glyph, and one icon carries one meaning.
  experience: ExperienceIcon,
  kosher: Certificate,
  vegan: Leaf,
  // MEH-2169: vegetarian + no_added_sugar had NO entry here, so both rendered
  // text-only while their diet siblings carried a glyph. That was invisible while
  // the diet group was a vertical row list; the 2-col pill grid this ticket
  // restores puts the five pills side by side, where one iconless pill among
  // iconed ones reads as a different KIND of control. Both names were verified
  // present in @phosphor-icons/react 2.1.10 BEFORE being written here
  // (dist/csr/Carrot.es.js, dist/csr/Cube.es.js), with SealCheck/Leaf as positive
  // controls and a nonexistent name as the negative one — the card required a
  // STOP if either were absent, so the probe had to be able to answer "absent".
  vegetarian: Carrot,
  // MEH-1508 chunk 3ב-2: the 100% pair reuses its partial twin's glyph — same
  // diet, different scope, and the scope is carried by the label. Deliberately
  // NOT SealCheck or any tick: a self-declaration must not look certified
  // (card §6.4 — the MEH-1259 pattern). Also lights the badge glyph
  // (badgeIcon reads this map by the same key).
  vegan_all: Leaf,
  vegetarian_all: Carrot,
  gluten_free: GrainsSlash,
  grass_fed: Barn,
  // MEH-2693: a plain medal — not MedalMilitary, not a tick (self-declared).
  reservist_owned: Medal,
  // MEH-2716: food given rather than thrown away — no tick, it is not a check.
  rescue_saving: HandHeart,
  lactose_free: DropSlash,
  no_added_sugar: Cube,
  open_for_orders_now: Clock,  // MEH-2131
  // MEH-4159: a checked document, the same glyph as kosher's certificate.
  cert_organic: Certificate,
  cert_olive_oil_lab: Certificate,
  cert_olive_oil_board: Certificate,
  // MEH-4356: «בעונה» says nothing of WHAT on its own; the glyph says it
  // (Sapir chose glyph over new words, 06/12). The same olive-oil bottle and
  // hive as the «שמנים» / «דבש» categories (Sapir's pick over a plain drop,
  // 06/12) — no tick or seal: the badge comes from the calendar, nobody
  // checked the business's stock.
  in_season_oil: OliveOil,
  in_season_honey: Hive,
  // MEH-4406: a fruit or vegetable in season by the product list.
  // Glyphs already in this module: CategoryIcons would pull every category
  // glyph into pages and tests that load the chip table.
  in_season_fruit: Apple,
  in_season_veg: Carrot,
};

const CHIP_ICON_SIZE = 16;

/**
 * A 16px leading icon element for a chip key, or null when the key has no icon
 * (category chips). currentColor is Phosphor's default, so the glyph inherits
 * the chip's text color (active white / inactive text) — no raw hex. The caller
 * wraps it in an aria-hidden span, so the label stays the accessible name.
 */
/**
 * MEH-3824: the Phosphor component itself, for a surface that renders the glyph
 * to an HTML string (the map pin's offer mark, via lib/marker-glyph). null when
 * the key has no glyph.
 */
export function chipIconComponent(key) {
  return CHIP_ICON_COMPONENTS[key] ?? null;
}

export function chipIcon(key) {
  const Icon = CHIP_ICON_COMPONENTS[key];
  return Icon ? <Icon size={CHIP_ICON_SIZE} /> : null;
}

// MEH-2584: badge keys that name the same claim as a filter chip under a
// different key. Every other badge key is looked up as-is.
const BADGE_TO_CHIP_KEY = { delivery: "has_delivery" };

// MEH-2584: badges that are NOT attributes of the food — they keep the text-only
// pill even if a chip with the same key ever gains a glyph.
const TEXT_ONLY_BADGES = new Set(["new", "recommended", "verified"]);

const BADGE_ICON_SIZE = 14;

/**
 * MEH-2584: the leading glyph for a BadgeRow pill, so the card and the business
 * page show the same icon the reader just filtered by (Sapir picked "icon + word"
 * on 29/10). 14px (12px on the card surface) keeps the pill height of the
 * 12px label. Returns null for
 * the non-attribute badges and for any key with no chip icon.
 */
export function badgeIcon(key, size = BADGE_ICON_SIZE) {
  if (TEXT_ONLY_BADGES.has(key)) return null;
  const Icon = CHIP_ICON_COMPONENTS[BADGE_TO_CHIP_KEY[key] ?? key];
  return Icon ? <Icon size={size} className="shrink-0" /> : null;
}

/**
 * Shallow copy of a chip-config array with a rendered `icon` element attached
 * to each chip that has one (ChipScrollRow reads chip.icon). Chips with no icon
 * pass through by identity — category chips stay byte-identical.
 */
export function withChipIcons(chips) {
  return chips.map((chip) => {
    const icon = chipIcon(chip.key);
    return icon ? { ...chip, icon } : chip;
  });
}
