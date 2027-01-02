// @ts-check
/**
 * Module:   owner-choice-lists
 * Purpose:  The icon-tile lists that only a business answers, in its dashboard
 *           and its forms. Same shape and same rules as lib/choice-lists.js,
 *           which holds useChoices.
 * Does NOT: hold a list a customer also answers (lib/choice-lists.js).
 * Related:  lib/choice-lists.js · __tests__/ChoiceLists.test.js (reads both)
 * History:  MEH-4821: split from choice-lists.js, so customer pages do not
 *           carry the dashboard's words.
 */
import {
  Baby,
  BagSimple,
  Bank,
  Buildings,
  Car,
  CreditCard,
  DeviceMobile,
  Dog,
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
import { CHANNEL_ICONS } from "@/lib/channel-icons";
import { chipIcon } from "@/lib/chip-icons";
import { glyphs } from "@/lib/choice-lists";
import { PickupIcon } from "@/lib/fulfillment-icons";
import { LOCATION_KINDS } from "@/lib/server-lists";

/** @typedef {import("@/lib/choice-lists").ChoiceList} ChoiceList */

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

/** What is marked on a product for a diet. @type {ChoiceList} */
export const DIET = {
  values: ["gluten_free", "vegan", "vegetarian", "lactose_free", "no_added_sugar"],
  icon: chipIcon,
  name: (v) => `settings.products.form.diet_${v}`,
};
