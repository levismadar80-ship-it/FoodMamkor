// @ts-check
/**
 * Module:   business-find-keywords
 * Purpose:  Scores a business's own products, offers and facts against the
 *           words typed in its page's quick search.
 * Does NOT: decide what is safe for an allergy, or fetch anything.
 * Related:  app/[locale]/producer/[id]/components/BusinessQuickFind.jsx,
 *           lib/offer-search.js
 */
import { hasDiet } from "@/lib/product-diet-keys";

// Small, conservative vocabulary for discovery, not an ingredients or
// fulfillment model. Never equate borrowed food names with dietary claims.
const PRODUCT_WORDS = new Map([
  ["שאור", "מחמצת"],
  ["שבולת", "שיבולת"],
  ["עגבניה", "עגבנייה"],
  ["עגבניות", "עגבנייה"],
  ["צרי", "שרי"],
  ["גרגירי", "גרגרי"],
  ["גרגירים", "גרגרים"],
]);

const SERVICE_WORDS = new Map([
  ["משלוחים", "משלוח"],
  ["מישלוח", "משלוח"],
  ["מישלוחים", "משלוח"],
  ["לעסק", "עסק"],
  ["העסק", "עסק"],
]);

// One pattern for each key of DIET_FLAGS (BusinessFindKeywords.test.js).
export const DIET_WORDS = /** @type {const} */ ([
  ["gluten_free", /(?:ללא|בלי|נטול(?:ת|י)?) גלוטן|gluten free|free of gluten/u],
  ["lactose_free", /(?:ללא|בלי|נטול(?:ת|י)?) לקטוז|lactose free|free of lactose/u],
  ["no_added_sugar", /(?:ללא|בלי) תוספת סוכר|no added sugar/u],
  ["vegan", /(?:^| )טבעוני(?:ת|ם|ות|ים)?(?: |$)|(?:^| )vegan(?: |$)/u],
  ["vegetarian", /(?:^| )צמחוני(?:ת|ם|ות|ים)?(?: |$)|(?:^| )vegetarian(?: |$)/u],
]);

const NOT_VEGETARIAN = /(?:^| )(?:לא|not|non) (?:צמחוני|vegetarian)/u;

const CAUTION = /(?:^| )(?:אלרג[ה-ת]*|צליאק|ציליאק|רגיש[ה-ת]*|מכיל[ה-ת]*|לא|not|ללא|נטול[ה-ת]*|בלי|free|contains|allerg[a-z]*|celiac|coeliac)(?: |$)/u;
const SCHEDULE_OR_CONDITION = /(?:^| )(?:מתי|מחיר|כמה|חינם|זמינות|זמין|היום|להיום|מחר|למחר|ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת|בערב|בבוקר|דקות|when|today|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|price|cost|free)(?: |$)|\d/u;
const CONDITIONS_INTRO = /(?:^| )(?:יש|האם|אפשר|עם|של|מוצר|מוצרים|do|you|have|products|product)(?: |$)/gu;

/** Drop vowel marks and intra-word geresh/gershayim, then tokenize punctuation
 * as boundaries (incl. maqqef). Keep entire words so ״כוסמין״ ≠ ״כוסמת״.
 * @param {unknown} value */
export function normalizeBusinessText(value) {
  return String(value ?? "").normalize("NFKC").toLowerCase()
    .replace(/\p{M}/gu, "")
    .replace(/[׳״'’‘"“”]/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Score one field. Do not search for different words in different records
 * or concatenate title, descriptions and other facts into one fictitious phrase.
 * @param {string} query @param {unknown} field @param {Map<string,string>} aliases */
function scoreField(query, field, aliases) {
  const value = normalizeBusinessText(field);
  if (!query || !value) return 0;
  if (query === value) return 4;
  const words = value.split(" ");
  const requested = [...new Set(query.split(" "))];
  if ((" " + value + " ").includes(" " + query + " ")) return 3;
  if (requested.every((word) => words.includes(word))) return 2;
  const canonical = words.map((word) => aliases.get(word) ?? word);
  if (requested.every((word) => canonical.includes(aliases.get(word) ?? word))) return 1;
  // Like an ordinary typeahead, complete ONLY the last, unfinished word.
  const last = requested.at(-1);
  if (last && last.length >= 4 && !aliases.has(last) && requested.slice(0, -1).every((word) => canonical.includes(aliases.get(word) ?? word))
      && canonical.some((word) => word.startsWith(last))) return 1;
  return 0;
}

/** The owner ticked the box, or wrote «צמחוני» in the product's own name.
 * Only for vegetarian: a word about gluten, lactose or sugar needs the box.
 * @param {any} item @param {string} key @param {RegExp} pattern */
function answersDiet(item, key, pattern) {
  if (hasDiet(item, key)) return true;
  const name = key === "vegetarian" ? normalizeBusinessText(item?.name) : "";
  return pattern.test(name) && !NOT_VEGETARIAN.test(name);
}

/**
 * Any allergen, exclusion, or dated fulfillment question must not be
 * satisfied by loose keyword hits in a description. A well-defined diet
 * label can use explicit per-product flags, never the producer-wide badge.
 * No allergy-safety or delivery promise is inferred here.
 * @param {string} query @param {any[]} products
 * @param {{ id: string, terms: unknown[] }[]} topics
 */
export function matchBusinessFind(query, products, topics) {
  const term = normalizeBusinessText(query);
  const empty = { products: [], topics: [] };
  if (!term) return query.trim() ? empty : { ...empty, topics };

  const matches = DIET_WORDS.filter(([, pattern]) => pattern.test(term));
  const rest = matches.reduce((text, [, pattern]) => text.replace(pattern, " "), term)
    .replace(CONDITIONS_INTRO, " ").replace(/ +/g, " ").trim();
  if (CAUTION.test(rest) || !matches.length && CAUTION.test(term)) return empty;

  const service = /(?:^| )(?:משלוח(?:ים)?|מישלוח(?:ים)?|(?:ב|ל)משלוח|(?:ב|ל)?איסוף|delivery|pickup)(?: |$)/u;
  const dateOrCondition = SCHEDULE_OR_CONDITION.test(term);
  const isService = service.test(term);
  if (isService && dateOrCondition) return empty;

  const found = (isService ? [] : products).flatMap((item) => {
    if (matches.some(([key, pattern]) => !answersDiet(item, key, pattern))) return [];
    if (matches.length && !rest) return [{ item, score: 1 }];
    const needle = matches.length ? rest : term;
    const name = scoreField(needle, item?.name, PRODUCT_WORDS);
    const description = scoreField(needle, item?.description, PRODUCT_WORDS);
    return name || description ? [{ item, score: name ? name + 5 : description }] : [];
  }).sort((a, b) => b.score - a.score).slice(0, 8).map(({ item }) => item);

  return {
    products: found,
    // For hints on where facts live, use surfaced metadata only. Do not use
    // arbitrary description strings, especially in a time-sensitive query.
    topics: matches.length || dateOrCondition ? [] : topics.filter((topic) =>
      topic.terms.some((value) => scoreField(term, value, SERVICE_WORDS) > 0)),
  };
}

/**
 * Words a customer types to reach a business page section. Search
 * vocabulary (Hebrew and English), like PRODUCT_WORDS above, never shown.
 * @param {{ offers_delivery?: boolean | null, delivery_areas?: Array<{ city?: string | null }> | null, pickup_points?: unknown }} producer
 */
export function sectionFindTerms(producer) {
  return {
    delivery: [
      ...(producer.offers_delivery === true ? [
        "משלוח", "משלוחים", "delivery",
        ...((producer.delivery_areas ?? []).filter((area) => area?.city).map((area) => `משלוח ${area.city}`)),
      ] : []),
      ...(producer.pickup_points ? ["איסוף", "איסוף עצמי", "pickup"] : []),
    ],
    hours: ["שעות פתיחה", "opening hours"],
  };
}
