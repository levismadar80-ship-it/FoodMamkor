// @ts-check
/**
 * Module:   fulfillment-icons
 * Purpose:  The one glyph for each way a customer gets the food, used by every
 *           surface that shows it (filter chips, the city/fulfilment control,
 *           the home choice, the order handover chooser, the business page).
 * Why one module (review 15/12): «איסוף עצמי» was a box (Package) in six
 *           files. A box reads as a parcel being shipped, the opposite of
 *           coming to collect. Delivery apps show pickup as the customer going
 *           there (a walking person), next to the word; a change now happens
 *           here once instead of in six places.
 * Does NOT: decide which ways a business offers (lib/fulfillment*.js).
 */
import { createElement } from "react";
import { ChefHat, PersonSimpleWalk, Ticket, Truck } from "@phosphor-icons/react";

/** @param {Record<string, unknown>} props */
export function DeliveryIcon(props) {
  return createElement(Truck, props);
}
/** @param {Record<string, unknown>} props */
export function PickupIcon(props) {
  return createElement(PersonSimpleWalk, props);
}

const WAYS = { delivery: [DeliveryIcon], pickup: [PickupIcon], both: [DeliveryIcon, PickupIcon] };
/**
 * The picture of «איך מקבלים?» on its tile, the same wherever it is asked:
 * the home page, the order window and the personal match.
 * @param {string} way delivery, pickup or both
 */
export const wayIcon = (way) =>
  WAYS[/** @type {keyof typeof WAYS} */ (way)]?.map((Icon, i) => createElement(Icon, { key: i, size: 20 }));

/** Experiences (a ticketed outing), not cooking: CookingPot stays «בישול». */
/** @param {Record<string, unknown>} props */
export function ExperienceIcon(props) {
  return createElement(Ticket, props);
}
/** A chef hat: the person who teaches. The teacher at a board could not be read at 20px (Sapir, 28/12). CookingPot stays «בישול». */
/** @param {Record<string, unknown>} props */
export function WorkshopIcon(props) {
  return createElement(ChefHat, props);
}

// Components, not aliases: the glyph is read at render, so a test that mocks
// @phosphor-icons/react without this glyph still imports every module that
// uses it (vitest throws on a missing mock export only when it is read).
