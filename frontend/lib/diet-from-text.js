// @ts-check
/**
 * Module:   diet-from-text
 * Purpose:  The diet tags a business already wrote in a product's name or
 *           description and did not tick, with the words it used, so the
 *           dashboard can offer them. Also the «לא מתאים» answers, kept in
 *           this browser.
 * Touches:  localStorage `meh_diet_no` (which offers were turned down).
 * Does NOT: tick anything: only the business declares a tag (MEH-4237), and
 *           three of the five are read by people with a medical condition.
 *           Finds no tag in the ingredients field: «שוקולד טבעוני» there is
 *           about the chocolate, not the product. Only a warning counts there.
 * Related:  components/dashboard/ProductDietPanel.jsx · backend/app/diet_tags.py
 *           (the closed list) · services/menu_reader.py (the same offer when a
 *           menu is imported).
 * History:  MEH-4237 (creation, Sapir 30/12/2026).
 */
import { notifyClientStore } from "@/lib/use-client-store";
import { MEDICAL_DIET_CODES, NOT_VEGAN_ALLERGENS, NOT_VEGETARIAN_ALLERGENS } from "@/lib/server-lists";

/**
 * «ללא סוכר» alone is not offered: such a product can hold maple syrup or
 * silan, which the tag's own definition counts as added sugar.
 * @type {{ code: string, says: RegExp }[]}
 */
const TAGS = [
  { code: "gluten_free", says: /(?<![א-ת])ו?(?:ללא|בלי|נטול(?:ת|י|ות)?)[ -]+גלוטן(?![א-ת])|gluten[ -]free/gi },
  { code: "vegan", says: /(?<![א-ת])ו?טבעוני(?:ת|ים|ות)?(?![א-ת])|\bvegan\b/gi },
  { code: "vegetarian", says: /(?<![א-ת])ו?צמחוני(?:ת|ים|ות)?(?![א-ת])|\bvegetarian\b/gi },
  { code: "lactose_free", says: /(?<![א-ת])ו?(?:ללא|בלי|נטול(?:ת|י|ות)?)[ -]+לקטוז(?![א-ת])|lactose[ -]free/gi },
  { code: "no_added_sugar", says: /(?<![א-ת])ו?(?:ללא|בלי|נטול(?:ת|י|ות)?)[ -]+(?:סוכר מוסף|תוספת(?: של)? סוכר)(?![א-ת])|no added sugar/gi },
];
const SWEETENED = /מייפל|סילאן|דבש|סירופ|אגבה|maple|honey|syrup/i;

/**
 * People with coeliac disease, an allergy or diabetes filter by these and may
 * never open the description. So any doubt in the full text keeps the offer
 * out (the business can still tick it in the product form), and what is
 * offered shows the full description, not only the words that matched.
 */
const MEDICAL = new Set(MEDICAL_DIET_CODES);
/** A warning of traces or a shared kitchen, about any allergen. */
const WARNED =
  /סטרילי|עקבות|שאריות|(?:עלול|עשוי)(?:ה|ים|ות)? להכיל|(?:בסביבה|במטבח|במפעל|בקו ייצור) (?:עם|שיש|שעובד|שמכיל|המכיל|שמעבד|שמייצר)|may contain|traces of|shared (?:kitchen|facility|equipment)|cross[ -]conta/i;
/** Text that contradicts the tag. @type {Record<string, RegExp>} */
const CONTRADICTED = {
  gluten_free: /מכיל(?:ה|ים|ות)?[^.\n]{0,30}גלוטן|חיטה|שעורה|שיפון|כוסמין|סולת|בורגול|contains[^.\n]{0,30}gluten|\b(?:wheat|barley|rye|spelt|semolina)\b/i,
  lactose_free: /מכיל(?:ה|ים|ות)?[^.\n]{0,30}לקטוז|contains[^.\n]{0,30}lactose/i,
  no_added_sugar: SWEETENED,
};

/**
 * What the owner ticked under «מכיל» and «עלול להכיל» (backend/app/allergens.py)
 * against the tag. Milk in «מכיל» is not against «ללא לקטוז»: lactose-free
 * cheese is milk.
 * @type {Record<string, { contains?: readonly string[], may?: readonly string[] }>}
 */
const DECLARED_AGAINST = {
  gluten_free: { contains: ["gluten"], may: ["gluten"] },
  lactose_free: { may: ["milk"] },
  vegan: { contains: NOT_VEGAN_ALLERGENS },
  vegetarian: { contains: NOT_VEGETARIAN_ALLERGENS },
};
/** @param {any} product @param {string} code */
const declaredAgainst = (product, code) =>
  Boolean(
    DECLARED_AGAINST[code]?.contains?.some((a) => product?.allergens?.includes(a)) ||
      DECLARED_AGAINST[code]?.may?.some((a) => product?.may_contain?.includes(a)),
  );

/** The words before or after the tag deny it, or make it an option. */
const DENIED =
  /(?<![א-ת])(?:לא|אינו|אינה|אינם|אינן)\s[א-ת]{0,12}\s?$|(?:\b(?:not|non|never|cannot)|n[’']t)[ -][a-z]{0,12} ?$/i;
const OPTION_BEFORE =
  /(?<![א-ת])(?:אפשר|אפשרות|אופציה|אופציות|ניתן|גרסה|גם)[^.,;!?\n]{0,12}$|\b(?:can be|ask for|also|option|options|available)\b[^.,;!?\n]{0,12}$/i;
const OPTION_AFTER =
  /^[^.,;!?\n]{0,15}(?:אופציה|אופציונלי|אפשרי|בהזמנה|לפי בקשה|\b(?:options?|optional|available|versions?|alternatives?|on request|upon request)\b)/i;

/** The words speak of one part of the product. A name with «עם» may too. */
const PART_BEFORE =
  /(?<![א-ת])(?:כולל|עם|ו?(?:גבינה|גבינות|חמאה|חמאת [א-ת]+|שמנת|קרם|שוקולד|מיונז|חלב|רוטב|קציצות|ממרח))[^.,;!?\n]{0,12}$|\bwith\b[^.,;!?\n]{0,12}$/i;
const PART_IN_NAME =
  /(?<![א-ת])(?:כולל|עם) (?:גבינה|גבינות|חמאה|חמאת [א-ת]+|שמנת|קרם|שוקולד|מיונז|חלב|רוטב|קציצות|ממרח) $|\bwith $/i;
const PART_AFTER = /^[ -](?:cheese|butter|cream|chocolate|chips|mayo|sauce|milk|spread)\b/i;

/**
 * What `text` says about the tag: the words that say it about the product
 * itself, and whether somewhere it is denied or only an option.
 * @param {RegExp} says @param {string} text @param {boolean} isName
 */
function readTag(says, text, isName) {
  let words = null;
  let doubted = false;
  for (const found of text.matchAll(says)) {
    const before = text.slice(0, found.index);
    const after = text.slice(found.index + found[0].length);
    if (DENIED.test(before) || OPTION_BEFORE.test(before) || OPTION_AFTER.test(after)) doubted = true;
    else if (!(isName ? PART_IN_NAME : PART_BEFORE).test(before) && !PART_AFTER.test(after)) {
      words ??= found[0].replace(/^ו(?=ללא|בלי|נטול|טבעוני|צמחוני)/, "");
    }
  }
  return { words, doubted };
}

/**
 * @param {any} product an owner's product row
 * @returns {{ code: string, words: string }[]} written and not ticked. `words`:
 *   what to quote, empty when the name itself says it; the whole description
 *   for a medical tag, so its context is read
 */
export function dietOffers(product) {
  const name = product?.name || "";
  const description = (product?.description || "").trim();
  const everything = `${name}\n${description}\n${product?.ingredients || ""}`;
  const found = TAGS.flatMap(({ code, says }) => {
    if (product?.[`is_${code}`] || declaredAgainst(product, code)) return [];
    const inName = readTag(says, name, true);
    const inText = readTag(says, description, false);
    const words = inName.words ?? inText.words;
    if (!words) return [];
    // The name is on the screen anyway: nothing to quote.
    const quote = inName.words ? "" : words;
    if (!MEDICAL.has(code)) return [{ code, words: quote }];
    if (inName.doubted || inText.doubted || WARNED.test(everything) || CONTRADICTED[code].test(everything)) return [];
    return [{ code, words: quote && description }];
  });
  // Vegan is vegetarian too (MEH-1438): one offer, not two.
  const vegan = product?.is_vegan || found.some((o) => o.code === "vegan");
  return vegan ? found.filter((o) => o.code !== "vegetarian") : found;
}

const TURNED_DOWN = "meh_diet_no";

/** What was turned down, as one string: `useStoredValue` needs a stable value. */
export function readTurnedDown() {
  // eslint-disable-next-line no-restricted-syntax -- read through useStoredValue, on a screen behind login
  return window.localStorage.getItem(TURNED_DOWN) || "";
}

/** @param {any} product @param {string} code */
export const offerKey = (product, code) => `${product.id}:${code}`;

/** @param {string} key @param {boolean} down false takes the answer back */
export function setTurnedDown(key, down) {
  try {
    const keys = new Set(readTurnedDown().split(" ").filter(Boolean));
    if (down) keys.add(key);
    else keys.delete(key);
    window.localStorage.setItem(TURNED_DOWN, [...keys].join(" "));
  } catch {
    return false; // storage blocked: the offer stays
  }
  notifyClientStore();
  return true;
}
