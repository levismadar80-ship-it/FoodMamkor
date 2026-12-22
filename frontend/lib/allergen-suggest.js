// @ts-check
/**
 * Module:   allergen-suggest
 * Purpose:  Which of the 15 allergens a product's own name and description
 *           mention («פיסטוק», «שוקולד חלב»), to offer beside the row the
 *           menu reader found (MEH-4590).
 * Does NOT: decide. An offer is unticked, and only what the owner ticks is
 *           saved; a product with no offer is NOT a product with no allergens.
 * Related:  lib/allergens.js highlightAllergens (the word list and matcher) ·
 *           components/MenuRowAllergens.jsx.
 * History:  MEH-4590 (creation).
 */
import { ALLERGEN_CODES, highlightAllergens } from "@/lib/allergens";

const NOT = new Set(["ללא", "בלי", "לא", "נטול", "נטולת", "נטולי", "נטולות"].flatMap((w) => [w, `ו${w}`]));
/** «חלבי», «חלבית»: says dairy outright, and is no ingredient, so the shared word list has no entry for it. */
const DAIRY = /(?:^|[^א-ת])חלבי(?:ת|ים|ות)?(?![א-ת])/;
const ENDS_CLAUSE = /[,.;:)]$/;

/**
 * The text without what it says is NOT there: «ללא גלוטן וחלב», «gluten free».
 * Only the word after the negation and the «ו…» words that follow it go: an
 * extra offer is harmless, a missed one is not.
 * @param {string} text
 */
function withoutNegated(text) {
  /** @type {string[]} */
  const kept = [];
  let negated = 0; // 1 = the word right after «ללא»; 2 = its «ו…» words
  for (const word of text.split(/[\s-]+/)) {
    if (word.toLowerCase().startsWith("free")) kept.pop();
    else if (NOT.has(word)) negated = 1;
    else if (negated === 1 || (negated === 2 && word.startsWith("ו"))) negated = ENDS_CLAUSE.test(word) ? 0 : 2;
    else {
      negated = 0;
      kept.push(word);
    }
  }
  return kept.join(" ");
}

/** @param {string} text @returns {string[]} codes, in canonical order */
export function suggestAllergens(text) {
  const said = withoutNegated(text);
  return ALLERGEN_CODES.filter((code) => (code === "milk" && DAIRY.test(said))
    || highlightAllergens(said, [code]).some((part) => part.hit));
}
