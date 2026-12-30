// @ts-check
/**
 * Module:   alcohol-name
 * Purpose:  Reads from a product's name whether it is an alcoholic drink and
 *           whether it is a strong one, so the switch in the product form turns
 *           on while the owner types. The form's value and what is sent.
 * Does NOT: decide anything on its own: the server fills a missing answer by
 *           the same rule, and the owner's answer wins on both sides.
 * Related:  backend/app/alcohol_names.py (the same rule; the word lists come
 *           from it through server-constants.json) ·
 *           tests/fixtures/alcohol_name_cases.json (read by both sides).
 * History:  MEH-3218 (creation).
 */
import SHARED from "@/lib/server-constants.json";

const STRONG = new Set(SHARED.alcohol_words.strong);
const MILD = new Set(SHARED.alcohol_words.mild);
const NOT_DRINKS = new Set(SHARED.alcohol_words.not_drinks);
const FREE = /(?:ללא|בלי|נטול|נטולת|לא)\s+אלכוהול|\bnon[- ]?alcoholic\b|\balcohol[- ]free\b|\bno alcohol\b/i;
const PREFIXES = "והבלמש";
const ONLY_WITH_AND = new Set(["רום", "סאקה"]); // «מרום» is a name

/** The drink in a word and the letters stuck to it, or null. @param {string} word */
function drink(word) {
  if (word.startsWith("אלכוהול")) return { name: "אלכוהול", letters: "" };
  if (STRONG.has(word) || MILD.has(word)) return { name: word, letters: "" };
  for (const size of [1, 2]) {
    const letters = word.slice(0, size);
    const name = word.slice(size);
    if (![...letters].every((c) => PREFIXES.includes(c))) return null;
    if (STRONG.has(name) || MILD.has(name)) {
      return ONLY_WITH_AND.has(name) && letters !== "ו" ? null : { name, letters };
    }
  }
  return null;
}

/** @param {string | null | undefined} text */
function drinksIn(text) {
  const name = (text || "").toLowerCase().replace(/[׳’`‘]/g, "'");
  if (FREE.test(name)) return [];
  /** @type {string[]} */
  const drinks = [];
  let food = false;
  for (const word of name.match(/[א-תa-z']+/g) || []) {
    const found = drink(word);
    if (!found) food ||= NOT_DRINKS.has(word);
    // «מארז גבינות ויין» holds a bottle; «ריבה ביין» does not.
    else if (!food || found.letters.includes("ו")) drinks.push(found.name);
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
