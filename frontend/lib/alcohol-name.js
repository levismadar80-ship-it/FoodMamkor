// @ts-check
/**
 * Module:   alcohol-name
 * Purpose:  Reads from a product's name whether it is an alcoholic drink and
 *           whether it is a strong one, so the switch in the product form turns
 *           on while the owner types. The form's value and what is sent.
 * Does NOT: decide anything on its own: the server fills a missing answer by
 *           the same rule, and the owner's answer wins on both sides.
 * Related:  backend/app/alcohol_names.py (the same rule; the word lists come
 *           from it through server-form-constants.json) ·
 *           tests/fixtures/alcohol_name_cases.json (read by both sides).
 * History:  MEH-3218 (creation).
 */
import SHARED from "@/lib/server-form-constants.json";

const STRONG = new Set(SHARED.alcohol_words.strong);
const MILD = new Set(SHARED.alcohol_words.mild);
const NOT_DRINKS = new Set(SHARED.alcohol_words.not_drinks);
const PACKAGES = new Set(SHARED.alcohol_words.packages);
const FREE = /(?:ללא|בלי|נטול|נטולת|לא)\s+אלכוהול|\bnon[- ]?alcoholic\b|\balcohol[- ]free\b|\bno alcohol\b|(?:^|[^\d.,])0[.,0]*\s*%/i;
// «היין» and «ויין» are the drink. «ביין», «לבירה» are not, and «מרום» is a name.
const DRINK_PREFIXES = ["", "ה", "ו", "וה"];
const FOOD_PREFIXES = "והבלמ";

/** The drink a word names, or null. @param {string} word */
function drink(word) {
  if (word.startsWith("אלכוהול")) return "אלכוהול";
  for (const letters of DRINK_PREFIXES) {
    const rest = word.slice(letters.length);
    if (word.startsWith(letters) && (STRONG.has(rest) || MILD.has(rest))) return rest;
  }
  return null;
}

/** @param {string} word */
const isFood = (word) => NOT_DRINKS.has(word) || (FOOD_PREFIXES.includes(word[0]) && NOT_DRINKS.has(word.slice(1)));

/** @param {string | null | undefined} text */
function drinksIn(text) {
  const name = (text || "").toLowerCase().replaceAll(/[׳’`‘]/g, "'");
  if (FREE.test(name)) return [];
  const words = name.match(/[א-תa-z']+/g) || [];
  const isPackage = words.some((word) => PACKAGES.has(word));
  /** @type {string[]} */
  const drinks = [];
  let food = false;
  for (const [index, word] of words.entries()) {
    const found = drink(word);
    // «wine vinegar»: in English the food comes after the drink.
    const names = /^[a-z]/.test(word) && NOT_DRINKS.has(words[index + 1]);
    if (!found) food ||= isFood(word);
    // «מארז גבינות ויין» holds a bottle; «ריבה ויין» does not.
    else if (isPackage || !(food || names)) drinks.push(found);
  }
  return drinks;
}

/** @param {string | null | undefined} name */
export const isAlcoholicName = (name) => drinksIn(name).length > 0;

/** @param {string | null | undefined} name */
export const isStrongName = (name) => drinksIn(name).some((d) => STRONG.has(d));

/**
 * What the form shows and sends: her answer, and until she gives one, the name's.
 * @param {{ name?: string, contains_alcohol?: boolean | null, alcohol_strong?: boolean | null }} form
 */
export function alcoholPayload(form) {
  const contains = form.contains_alcohol ?? isAlcoholicName(form.name);
  return {
    contains_alcohol: contains,
    alcohol_strong: contains && (form.alcohol_strong ?? isStrongName(form.name)),
  };
}

/**
 * A stored product's answer as the form opens it. One that is not marked and
 * whose name says nothing has no answer yet, so a new name can still give one.
 * @param {{ name?: string, contains_alcohol?: boolean, alcohol_strong?: boolean }} product
 */
export function alcoholFormFields(product) {
  const answered = Boolean(product.contains_alcohol) || isAlcoholicName(product.name);
  return {
    contains_alcohol: answered ? Boolean(product.contains_alcohol) : null,
    alcohol_strong: product.contains_alcohol ? Boolean(product.alcohol_strong) : null,
  };
}
