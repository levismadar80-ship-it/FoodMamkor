// @ts-check
/**
 * Module:   pricing-ingredients
 * Purpose:  What the ingredients of one batch cost when the owner lists them
 *           one by one (MEH-4124): the price of a package, how much is in it
 *           and how much goes into the batch. Only the price is a must: with
 *           no amounts the whole price counts.
 * Touches:  nothing, pure functions.
 * Does NOT: price the product (lib/pricing-calculator.js), keep the list
 *           (lib/use-pricing-sheet.js) or draw it
 *           (components/pricing/IngredientList.jsx).
 */
import { agorotToShekels, shekelsToAgorot } from "@/lib/money";
import { parseCostInput } from "@/lib/pricing-calculator";

/** Unit → its family and its size in the family's small unit. */
const UNITS = /** @type {const} */ ({
  kg: { family: "weight", size: 1000 },
  g: { family: "weight", size: 1 },
  l: { family: "volume", size: 1000 },
  ml: { family: "volume", size: 1 },
  unit: { family: "count", size: 1 },
});

/** @typedef {keyof typeof UNITS} Unit */
/**
 * @typedef {{ id: number, name: string, price: string, pack: string,
 *   packUnit: Unit, used: string, usedUnit: Unit }} Ingredient
 *   The three numbers are kept as typed.
 */

export const UNIT_KEYS = /** @type {Unit[]} */ (Object.keys(UNITS));
const NUMBER_KEYS = /** @type {const} */ (["price", "pack", "used"]);
const MAX_COST = 1e9; // as MAX_INPUT in lib/pricing-calculator.js

/** The units an amount can be written in when the package is in `unit`. @param {Unit} unit */
export const unitsLike = (unit) => UNIT_KEYS.filter((u) => UNITS[u].family === UNITS[unit].family);

/** An empty row; the units follow the row before it. @param {Ingredient[]} items @returns {Ingredient} */
export function newIngredient(items) {
  const last = items.at(-1);
  return {
    id: items.reduce((max, i) => Math.max(max, i.id), 0) + 1,
    name: "", price: "", pack: "", used: "",
    packUnit: last?.packUnit ?? "kg",
    usedUnit: last?.usedUnit ?? "g",
  };
}

/** Bought by the litre is not used by the gram: the second unit follows. @param {Ingredient} item @param {Unit} packUnit @returns {Ingredient} */
export function withPackUnit(item, packUnit) {
  const fits = unitsLike(packUnit);
  return { ...item, packUnit, usedUnit: fits.includes(item.usedUnit) ? item.usedUnit : fits[fits.length - 1] };
}

/** @param {string} raw */
const isEmpty = (raw) => raw.trim() === "";

/** Nothing was typed in it. @param {Ingredient} item */
export const isBlank = (item) => isEmpty(item.name) && NUMBER_KEYS.every((k) => isEmpty(item[k]));

/** What it costs in one batch, or null while a number is missing or is not a
 * number: an empty field must never count as free. @param {Ingredient} item @returns {number | null} */
export function ingredientCost(item) {
  const price = parseCostInput(item.price);
  const pack = parseCostInput(item.pack);
  const used = parseCostInput(item.used);
  if (isEmpty(item.price) || [price, pack, used].some(Number.isNaN)) return null;
  if (isEmpty(item.pack) && isEmpty(item.used)) return Math.min(price, MAX_COST);
  if (pack === 0 || isEmpty(item.used)) return null;
  const share = (used * UNITS[item.usedUnit].size) / (pack * UNITS[item.packUnit].size);
  return Math.min(price * share, MAX_COST);
}

/** The sum of the list as a field's text, or null when there is nothing in it
 * or one of the rows has no cost yet. @param {Ingredient[]} items @returns {string | null} */
export function ingredientsTotal(items) {
  const costs = items.filter((i) => !isBlank(i)).map(ingredientCost);
  if (costs.length === 0 || costs.includes(null)) return null;
  const sum = costs.reduce((/** @type {number} */ a, c) => a + (c ?? 0), 0);
  const rounded = agorotToShekels(shekelsToAgorot(Math.min(sum, MAX_COST)));
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

/** A row read back from the browser, or null when it is not one. @param {any} raw @returns {Ingredient | null} */
export function readIngredient(raw) {
  const known = (/** @type {unknown} */ u) => UNIT_KEYS.includes(/** @type {Unit} */ (u));
  if (!raw || !Number.isInteger(raw.id) || !known(raw.packUnit) || !known(raw.usedUnit)) return null;
  if (typeof raw.name !== "string" || NUMBER_KEYS.some((k) => typeof raw[k] !== "string")) return null;
  const { id, name, price, pack, used, packUnit, usedUnit } = raw;
  const item = { id, name, price, pack, used, packUnit, usedUnit };
  return unitsLike(packUnit).includes(usedUnit) ? item : withPackUnit(item, packUnit);
}
