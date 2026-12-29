// @ts-check
/**
 * Module:   hebrew-search
 * Purpose:  The word forms a Hebrew search word also matches («גבינות» finds
 *           «גבינה», «לחיפה» finds «חיפה»), for the lists searched in the
 *           browser. The same rules as the server's general search, so one
 *           word finds the same things in both places.
 * Related:  backend/app/utils/hebrew_search.py token_variants (the source of
 *           the rules); __tests__/fixtures/hebrew-variants.json is read by the
 *           tests of both sides, so a change to one side fails the other.
 */
import SHARED from "@/lib/server-constants.json";

const PREFIXES = "הבלמשכו";
const FINAL = { "כ": "ך", "מ": "ם", "נ": "ן", "פ": "ף", "צ": "ץ" };
const MIN_LEN = SHARED.search_stem_min_letters;
const REGULAR = Object.fromEntries(Object.entries(FINAL).map(([regular, final]) => [final, regular]));
const MAX_VARIANTS = SHARED.search_max_variants;
/** The other number is not a suffix away (_IRREGULAR_FORMS on the server). @type {Record<string, string[]>} */
const IRREGULAR = { "סדנאות": ["סדנה", "סדנת"], "שווקים": ["שוק"], "שוק": ["שווק"], "חלות": ["חלה"], "יינות": ["יין"], "יין": ["יינות"], "עופות": ["עוף"], "עוף": ["עופות"], "שום": [] };

/** @param {string} word */
const isImPlural = (word) => word.endsWith("ים");

/** @param {string} word */
export const withoutPrefix = (word) => (word.length >= MIN_LEN && PREFIXES.includes(word[0]) ? word.slice(1) : word);
/** @param {string} word */
const stem = (word) => (word.length >= MIN_LEN && "הת".includes(word[word.length - 1]) ? word.slice(0, -1) : word);
/** @param {string} word */
const finalForm = (word) => word.slice(0, -1) + (FINAL[/** @type {keyof typeof FINAL} */ (word.slice(-1))] ?? word.slice(-1));

/** @param {string} word */
function numberForms(word) {
  if (Object.hasOwn(IRREGULAR, word)) return IRREGULAR[word];
  const base = word.slice(0, -2);
  if (word.length >= 5 && isImPlural(word)) return [base, finalForm(base)];
  if (word.length >= 5 && word.endsWith("ות")) return [`${base}ה`, `${base}ת`, ...(word.endsWith("יות") ? [`${base}יה`] : [])];
  if (word.length >= 5 && word.endsWith("ייה")) return [`${word.slice(0, -3)}יות`, `${word.slice(0, -3)}יה`];
  if (word.length === 3 && word.endsWith("ה")) return [`${word.slice(0, -1)}ות`];
  const regular = REGULAR[word.slice(-1)];
  if (word.length >= 3 && regular && !isImPlural(word)) return [`${word.slice(0, -1)}${regular}ים`];
  return [];
}

/**
 * The first letter was only assumed to be a prefix: «כריכים» is not «כ» + «ריכים», and «ריך» is in every «צריך»;
 * nor is «לימון» «ל» + «ימון» («אימונים»). So no form that adds or drops a final letter.
 * @param {string} bare
 */
const bareNumberForms = (bare) => {
  const ends = (/** @type {string} */ w) => Object.hasOwn(REGULAR, w.slice(-1));
  if (isImPlural(bare)) return numberForms(bare).filter((form) => !ends(form));
  return ends(bare) ? [] : numberForms(bare);
};

/** @param {string} word @returns {string[]} */
export function wordForms(word) {
  const bare = withoutPrefix(word);
  const forms = [word, bare, stem(word), stem(bare), finalForm(word), ...numberForms(word), ...(bare === word ? [] : bareNumberForms(bare))];
  return [...new Set(forms.filter(Boolean))].slice(0, MAX_VARIANTS);
}
