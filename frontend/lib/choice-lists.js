// @ts-check
/**
 * Module:   choice-lists
 * Purpose:  The closed lists a person picks from with icon tiles, each written
 *           once: its values, and the icon and the name of every value. A
 *           screen calls useChoices(LIST) and never joins the three itself, so
 *           an answer looks and reads the same wherever it is asked.
 * Does NOT: own a list the server owns (the values are imported), hold the
 *           words (messages; `name` says which key), or draw the tiles
 *           (ui/PillChoice.jsx for one answer, ui/ToggleChips.jsx for several).
 * Related:  lib/allergen-icons.jsx (the allergens' drawings) ·
 *           lib/channel-icons.js · lib/fulfillment-icons.js · lib/chip-icons.js
 *           (diet) · __tests__/ChoiceLists.test.js (every value has an icon and
 *           a name in both languages) · docs/DESIGN.md «Which control»
 * History:  MEH-4821 (creation, as choice-icons.js; the payment icons came from
 *           PaymentInfoEditor). Sapir 1/1/2027: one home for a list's values,
 *           names and icons.
 */
import { createElement } from "react";
import { useTranslations } from "next-intl";
import {
  Baby,
  BagSimple,
  Bank,
  Bread,
  Buildings,
  Car,
  Carrot,
  Cheese,
  Cookie,
  CookingPot,
  CreditCard,
  DeviceMobile,
  Dog,
  DotsThree,
  ForkKnife,
  House,
  Money,
  ShoppingBagOpen,
  Storefront,
  Sun,
  Tag,
  Toilet,
  Umbrella,
  Wheelchair,
} from "@phosphor-icons/react";
import SHARED from "@/lib/server-constants.json";
import { ALLERGEN_CODES } from "@/lib/allergens";
import { ALLERGEN_ICONS } from "@/lib/allergen-icons";
import { CHANNEL_ICONS } from "@/lib/channel-icons";
import { chipIcon } from "@/lib/chip-icons";
import { PickupIcon, wayIcon } from "@/lib/fulfillment-icons";
import { LOCATION_KINDS } from "@/lib/server-lists";

/** @typedef {import("react").ReactNode} Node */
/** @typedef {{ values: readonly string[], icon: (value: string) => Node, name: (value: string) => string }} ChoiceList
 *   name: the message key, from the root. */

/** @param {Record<string, import("react").ElementType>} icons */
function glyphs(icons) {
  /** @param {string} value */
  return function glyph(value) {
    return icons[value] && createElement(icons[value], { size: 20, "aria-hidden": true });
  };
}

// Each list is its own export, so a page ships only the icons it shows.

/** How customers pay. Bit and PayBox share the phone glyph: no third party's
 * logo in the site's own screens. @type {ChoiceList} */
export const PAYMENT = {
  values: SHARED.payment_methods,
  icon: glyphs({ bit: DeviceMobile, paybox: DeviceMobile, bank_transfer: Bank, cash: Money, credit_card: CreditCard }),
  name: (v) => `dashboard.producer.payment_info.methods.${v}`,
};

/** What there is at the place. @type {ChoiceList} */
export const PLACE = {
  values: SHARED.place_features,
  icon: glyphs({
    dine_in: ForkKnife,
    takeaway: BagSimple,
    outdoor_seating: Sun,
    kid_friendly: Baby,
    dogs_allowed: Dog,
    accessible_entrance: Wheelchair,
    accessible_parking: Car,
    accessible_restroom: Toilet,
  }),
  name: (v) => `place_features.items.${v}`,
};

/** What was in a surprise bag. @type {ChoiceList} */
export const BAG_CONTENTS = {
  values: SHARED.rescue_content_tags,
  icon: glyphs({ bread: Bread, pastry: Cookie, vegetables: Carrot, dairy: Cheese, cooked: CookingPot, other: DotsThree }),
  name: (v) => `rescue.review.tag.${v}`,
};

/** What kind of place a business adds. @type {ChoiceList} */
export const LOCATION_KIND = {
  values: LOCATION_KINDS,
  icon: glyphs({ branch: Storefront, pickup: PickupIcon, market_stand: Umbrella }),
  name: (v) => `settings.locations.kind.${v}`,
};

/** Where a workshop is held. @type {ChoiceList} */
export const WORKSHOP_PLACE = {
  values: ["home", "public"],
  icon: glyphs({ home: House, public: Buildings }),
  name: (v) => `experiences.new.location_${v}`,
};

/** What is published on the surprise-bags page. @type {ChoiceList} */
export const RESCUE_KIND = {
  values: ["bag", "item"],
  icon: glyphs({ bag: ShoppingBagOpen, item: Tag }),
  name: (v) => (v === "bag" ? "rescue.section.title" : "rescue.dashboard.item.kind_item"),
};

/** Where a message about an order goes. @type {ChoiceList} */
export const MESSAGE_CHANNEL = {
  values: ["whatsapp", "email"],
  icon: glyphs(CHANNEL_ICONS),
  name: (v) => `dashboard.producer.orders.customer_messages.channels.${v}`,
};

/** How a customer gets the order. @type {ChoiceList} */
export const RECEIVE = {
  values: ["pickup", "delivery"],
  icon: wayIcon,
  name: (v) => `producer.detail.order_sheet.${v}`,
};

/** What is marked on a product for a diet. @type {ChoiceList} */
export const DIET = {
  values: ["gluten_free", "vegan", "vegetarian", "lactose_free", "no_added_sugar"],
  icon: chipIcon,
  name: (v) => `settings.products.form.diet_${v}`,
};

/** The allergens, as a business marks them. @type {ChoiceList} */
export const ALLERGENS = {
  values: ALLERGEN_CODES,
  icon: (v) => ALLERGEN_ICONS[v],
  name: (v) => `settings.products.form.allergen_${v}`,
};

/**
 * The options of a list, ready for ui/PillChoice and ui/ToggleChips.
 * @param {ChoiceList} list
 * @param {readonly string[]} [values] some of them, or another order
 */
export function useChoices(list, values = list.values) {
  const t = useTranslations();
  return values.map((value) => ({ value, label: t(list.name(value)), icon: list.icon(value) }));
}
