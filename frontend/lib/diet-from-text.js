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
 * The product's own warning about traces or a shared kitchen. People with
 * coeliac disease or an allergy filter by these two tags and may never open
 * the description, so with a warning they are not offered; the business can
 * still tick them in the product form.
 */
const FOR_ALLERGIES = new Set(["gluten_free", "lactose_free"]);
const WARNED =
  /סטרילי|עקבות|שאריות|(?:עלול|עשוי)(?:ה|ים|ות)? להכיל|(?:בסביבה|במטבח|במפעל|בקו ייצור) (?:עם|שיש|שעובד|שמכיל|המכיל|שמעבד|שמייצר)|may contain|traces of/i;

const DENIED = /(?<![א-ת])(?:לא|אינו|אינה|אינם|אינן)\s+$|\b(?:not|non)[ -]$/i;
/** Words before the tag that make it a denial, an option or a part of the product. */
const NOT_THE_PRODUCT =
  /(?<![א-ת])(?:לא|אינו|אינה|אינם|אינן|אפשר|אפשרות|אופציה|אופציות|ניתן|גרסה|גם|כולל|עם|ו?(?:גבינה|גבינות|חמאה|חמאת [א-ת]+|שמנת|קרם|שוקולד|מיונז|חלב|רוטב|קציצות|ממרח))[^.,;!?\n]{0,12}$/;

/**
 * The words of `text` that say the tag about the product itself, or null.
 * A name is always about the product; a description may speak of one part.
 * @param {RegExp} says @param {string} text @param {boolean} isName
 */
function wordsOf(says, text, isName) {
  for (const found of text.matchAll(says)) {
    const before = text.slice(0, found.index);
    if (DENIED.test(before)) continue;
    if (!isName && NOT_THE_PRODUCT.test(before)) continue;
    return found[0].replace(/^ו(?=ללא|בלי|נטול|טבעוני|צמחוני)/, "");
  }
  return null;
}

/**
 * @param {any} product an owner's product row
 * @returns {{ code: string, words: string }[]} written and not ticked
 */
export function dietOffers(product) {
  const name = product?.name || "";
  const description = product?.description || "";
  const warned = WARNED.test(`${name} ${description} ${product?.ingredients || ""}`);
  const found = TAGS.flatMap(({ code, says }) => {
    if (product?.[`is_${code}`]) return [];
    if (warned && FOR_ALLERGIES.has(code)) return [];
    if (code === "no_added_sugar" && SWEETENED.test(`${name} ${description}`)) return [];
    const words = wordsOf(says, name, true) ?? wordsOf(says, description, false);
    return words ? [{ code, words }] : [];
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
