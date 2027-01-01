// @ts-check
/**
 * Module:   choice-icons
 * Purpose:  The icon of each answer in the tile questions (ui/ToggleChips.jsx
 *           and ui/PillChoice.jsx, `tiles`): how customers pay, what a place
 *           has, what was in a surprise bag. One map per closed list, so an
 *           answer looks the same wherever it is asked.
 * Does NOT: name the answers (messages) or hold the lists (server constants).
 *           Contact channels are lib/channel-icons.js.
 * Related:  app/[locale]/producer/dashboard/edit/PaymentInfoEditor.jsx ·
 *           components/dashboard/orders/OrderPaymentForm.jsx ·
 *           app/[locale]/producer/dashboard/edit/PlaceFeaturesField.jsx ·
 *           components/rescue/RescueReview.jsx
 * History:  MEH-4821 (creation; the payment icons came from PaymentInfoEditor).
 */
import { createElement } from "react";
import {
  Baby,
  BagSimple,
  Bank,
  Bread,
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
  Money,
  Sun,
  Toilet,
  Wheelchair,
} from "@phosphor-icons/react";

/** @typedef {Record<string, import("@phosphor-icons/react").Icon>} IconMap */

// Bit and PayBox share the phone glyph: no brand marks (no logos of third
// parties in product UI).
/** @type {IconMap} */
export const PAYMENT_ICONS = {
  bit: DeviceMobile,
  paybox: DeviceMobile,
  bank_transfer: Bank,
  cash: Money,
  credit_card: CreditCard,
};

/** @type {IconMap} */
export const PLACE_ICONS = {
  dine_in: ForkKnife,
  takeaway: BagSimple,
  outdoor_seating: Sun,
  kid_friendly: Baby,
  dogs_allowed: Dog,
  accessible_entrance: Wheelchair,
  accessible_parking: Car,
  accessible_restroom: Toilet,
};

/** @type {IconMap} */
export const BAG_ICONS = {
  bread: Bread,
  pastry: Cookie,
  vegetables: Carrot,
  dairy: Cheese,
  cooked: CookingPot,
  other: DotsThree,
};

/**
 * The options of a tile question, each with its icon.
 * @param {string[]} values @param {IconMap} icons @param {(value: string) => string} labelOf
 */
export const iconOptions = (values, icons, labelOf) =>
  values.map((value) => ({ value, label: labelOf(value), icon: icons[value] && createElement(icons[value], { size: 20, "aria-hidden": true }) }));
