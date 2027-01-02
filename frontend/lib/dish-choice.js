// @ts-check
/**
 * Module:   dish-choice
 * Purpose:  The buyer's side of a dish's add-on groups (MEH-4572): which
 *           options start picked, whether a choice is complete, what one unit
 *           costs with its add-ons, and the add-ons of a cart line as people
 *           read them.
 * Touches:  Nothing — pure functions.
 * Does NOT: price an order. The server prices every line from the business's
 *           own stored options (backend/app/services/product_options.py::
 *           choose_options); this mirrors it so the sheet and the bar show
 *           the same sum. Does NOT edit groups — lib/option-groups.js is the
 *           owner's side.
 * Related:  lib/product-variants.js (lineKey carries the option ids),
 *           lib/order-cart.js::pickedLine, components/public/DishChoiceBlock.jsx
 * History:  MEH-4572 (creation)
 */

import { needsChoice } from "@/lib/product-variants";

/**
 * @typedef {{ id: string, name: string, price_agorot: number, in_stock: boolean, is_default?: boolean, size_prices?: Record<string, number> }} MenuOption
 * @typedef {{ id: string, name: string, min_select: number, max_select: number, max_per_option?: number, options: MenuOption[] }} MenuGroup
 * @typedef {Record<string, number>} Counts option id → units picked
 */

/**
 * The dish's groups as the menu sends them, or an empty list.
 * @param {any} orderable
 * @returns {MenuGroup[]}
 */
export function groupsOf(orderable) {
  return Array.isArray(orderable?.option_groups) ? orderable.option_groups : [];
}

/** @param {any} orderable */
export function hasOptions(orderable) {
  return groupsOf(orderable).length > 0;
}

/**
 * MEH-4692: where a product is added to the order — the one rule the product
 * row and the product sheet both read, so they cannot disagree again (the
 * sheet once ended on «שאלו בוואטסאפ» while the row had «הוספה»).
 * true  → in the sheet: a size, a flavour or an add-on has to be chosen
 *         (ProductOrderBlock, one «הוספה» per choice); the row says «בחירה».
 * false → the product itself, with the stepper below, in the row and at the
 *         foot of the sheet alike.
 * @param {any} orderable the product as the order menu has it
 */
export function addedInSheet(orderable) {
  return needsChoice(orderable) || hasOptions(orderable);
}

/**
 * One option's price on this size: the size's own price when the owner set
 * one for it, else the option's (the same rule as the server).
 * @param {MenuOption} option
 * @param {string | null} variantName
 */
export function optionPrice(option, variantName) {
  const wanted = sizeKey(variantName);
  if (wanted) {
    for (const [size, price] of Object.entries(option.size_prices ?? {})) {
      if (sizeKey(size) === wanted) return price;
    }
  }
  return option.price_agorot;
}

/**
 * A size name as the server matches it: spaces folded, case ignored
 * (product_options._size_key).
 * @param {string | null | undefined} name
 */
function sizeKey(name) {
  return (name ?? "").split(/\s+/).filter(Boolean).join(" ").toLowerCase();
}

/** An option that adds to the price, at any size. @param {{ price_agorot: number, size_prices?: Record<string, number> }} option */
const costsMore = (option) => option.price_agorot > 0 || Object.values(option.size_prices ?? {}).some((price) => price > 0);

/**
 * The options the owner marked «מסומנת מראש», when in stock and free. A paid
 * one is never picked for the customer, in a required group too (MEH-4467): a
 * choice she owes is not a price she agreed to. The server refuses it on a
 * save; this covers groups saved before that.
 * @param {MenuGroup[]} groups
 * @returns {Counts}
 */
export function defaultCounts(groups) {
  const free = groups.flatMap((group) => group.options).filter((option) => option.is_default && option.in_stock && !costsMore(option));
  return Object.fromEntries(free.map((option) => [option.id, 1]));
}

/**
 * How many units of the group are picked.
 * @param {MenuGroup} group
 * @param {Counts} counts
 */
export function pickedIn(group, counts) {
  return group.options.reduce((sum, o) => sum + (counts[o.id] ?? 0), 0);
}

/**
 * The first group that still needs a pick (fewer than its minimum), or null.
 * @param {MenuGroup[]} groups
 * @param {Counts} counts
 */
export function firstMissing(groups, counts) {
  return groups.find((g) => pickedIn(g, counts) < g.min_select) ?? null;
}

/**
 * How many picks the required groups still need, summed: a «בוחרים 2» group
 * with one picked owes one. The add button counts these down (DoorDash's
 * «1 required selection remaining», 27/12).
 * @param {MenuGroup[]} groups
 * @param {Counts} counts
 */
export function picksLeft(groups, counts) {
  return groups.reduce((sum, group) => sum + Math.max(0, group.min_select - pickedIn(group, counts)), 0);
}

/**
 * The counts after one tap. A group of exactly one (radio) swaps; any other
 * group adds up to its maximum and each option up to max_per_option; a
 * negative step takes one away. A tap past a limit changes nothing.
 * @param {MenuGroup} group
 * @param {Counts} counts
 * @param {{ id: string, step: 1 | -1 }} tap
 * @returns {Counts}
 */
export function tapOption(group, counts, { id, step }) {
  const next = { ...counts };
  const have = counts[id] ?? 0;
  if (step < 0) {
    if (have <= 1) delete next[id];
    else next[id] = have - 1;
    return next;
  }
  if (group.max_select === 1 && (group.max_per_option ?? 1) === 1) {
    for (const o of group.options) delete next[o.id];
    next[id] = 1;
    return next;
  }
  if (have >= (group.max_per_option ?? 1) || pickedIn(group, counts) >= group.max_select) return counts;
  next[id] = have + 1;
  return next;
}

/**
 * The ids to send, one per unit, in the menu's order.
 * @param {MenuGroup[]} groups
 * @param {Counts} counts
 * @returns {string[]}
 */
export function optionIdsOf(groups, counts) {
  return groups.flatMap((g) => g.options.flatMap((o) => Array(counts[o.id] ?? 0).fill(o.id)));
}

/**
 * The counts behind a list of ids (a cart key's).
 * @param {string[]} ids
 * @returns {Counts}
 */
export function countsOf(ids) {
  /** @type {Counts} */
  const counts = {};
  for (const id of ids) counts[id] = (counts[id] ?? 0) + 1;
  return counts;
}

/**
 * The add-ons' share of one unit, in agorot.
 * @param {MenuGroup[]} groups
 * @param {Counts} counts
 * @param {string | null} variantName
 */
export function optionsAgorot(groups, counts, variantName) {
  let sum = 0;
  for (const g of groups) for (const o of g.options) sum += (counts[o.id] ?? 0) * optionPrice(o, variantName);
  return sum;
}

/**
 * Whether a cart line's ids still make a valid choice on today's menu: every
 * id is an option of this dish and in stock, and every group is within its
 * limits. A line that fails is dropped from the cart, as a sold-out size is.
 * @param {MenuGroup[]} groups
 * @param {string[]} ids
 */
export function choiceValid(groups, ids) {
  const counts = countsOf(ids);
  /** @type {Map<string, MenuOption>} */
  const known = new Map(groups.flatMap((g) => g.options.map((o) => [o.id, o])));
  for (const [id, n] of Object.entries(counts)) {
    const option = known.get(id);
    if (!option || !option.in_stock) return false;
    const group = groups.find((g) => g.options.includes(option));
    if (group && n > (group.max_per_option ?? 1)) return false;
  }
  return groups.every((g) => {
    const n = pickedIn(g, counts);
    return n >= g.min_select && n <= g.max_select;
  });
}

/**
 * A cart line's add-ons as names and counts, in the menu's order.
 * @param {MenuGroup[]} groups
 * @param {string[]} ids
 * @returns {{ name: string, qty: number }[]}
 */
export function pickedOptions(groups, ids) {
  const counts = countsOf(ids);
  return groups.flatMap((g) => g.options.filter((o) => counts[o.id]).map((o) => ({ name: o.name, qty: counts[o.id] })));
}
