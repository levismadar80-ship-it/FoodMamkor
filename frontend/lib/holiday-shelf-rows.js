// @ts-check
/**
 * Module:   holiday-shelf-rows
 * Purpose:  The businesses on the homepage holiday shelf (MEH-4051): first
 *           the holiday's own category (chanuka → שמנים), then, to fill up to
 *           the shelf's max, businesses whose own text names the holiday's
 *           phrase word for word (Sapir 30/11: «סנדרה גם מוכרת שמן זית»).
 * Touches:  GET /categories, GET /producers?category=<id>, GET /producers?q=,
 *           through `api` in the browser, or through the reader the server
 *           passes in (lib/holiday-shelf-ssr.js, MEH-3993, 05/12).
 * Does NOT: decide whether the shelf shows (the rule of 3 is the component's,
 *           app/[locale]/home/HomeHolidayShelf.jsx), or pick the holiday
 *           (lib/holidays.js).
 * Related:  lib/home-categories.js (ids resolve by slug at runtime) ·
 *           backend/app/services/producer_listing.py `_token_search_filter`
 *           (?q= is an AND of single words, not a phrase).
 * History:  MEH-4051 (creation) · MEH-3993, 05/12 (reader passed in, for the server).
 */
import api from "@/lib/api";
import { ProducersFeedSchema } from "@/lib/schemas";

/**
 * How many free-text results to read before the phrase check. The free text
 * rarely finds more than a handful, and the phrase check keeps only some.
 */
const TEXT_CANDIDATES = 20;

/** At most this many cards; the link carries the rest. */
export const HOLIDAY_SHELF_MAX = 5;

/**
 * What the shelf's rows answer: the category when the holiday has one, else
 * its search. The server seed and the shelf compare it to know the rows are
 * this holiday's (one owner, so the two can never drift into a re-read).
 * @param {{ categorySlug?: string, searchParams?: { q?: string } } | null | undefined} holiday
 * @returns {string | null}
 */
export function holidayShelfQuery(holiday) {
  return holiday?.categorySlug ? `category:${holiday.categorySlug}` : holiday?.searchParams?.q ?? null;
}

/**
 * The fields a card's list payload carries that a business writes itself.
 * Products are not in the list payload; `top_product_name` is.
 */
const PHRASE_FIELDS = /** @type {const} */ (["name", "short_description", "description", "top_product_name"]);

/**
 * Words that, just before the phrase, say the business does NOT sell it
 * («בלי שמן זית», «ללא שמן זית»). Search engines read negation as a filter,
 * not as a match (Amazon Science, "Improving the relevance of product search
 * for queries with negations"); here it is the business text that negates.
 * These Hebrew words (and the prefix letters in `occurrenceSells`) are words
 * the code matches on, not copy the English locale translates — the 10
 * literals are allowed for this file in
 * __tests__/fixtures/hebrew-literals-baseline.json (MEH-4051).
 */
const NEGATIONS = new Set(["בלי", "מבלי", "ללא", "לא", "אין", "נטול", "נטולי", "נטולת", "חסר"]);
/** How many words before the phrase a negation still reaches («בלי סוכר ושמן זית»). */
const NEGATION_REACH = 3;
/** A negation never reaches across a sentence («ללא סוכר. שמן זית כתית»). */
const SENTENCE_END = /[.!?\n]/;
const HEBREW_LETTER = /[\u05D0-\u05EA]/;

/**
 * One occurrence of the phrase counts when it stands as its own word (at most
 * a ו / ה / ל / ש prefix: «ושמן זית» yes, «מדבש» and «דבשת» no), is not used
 * as an ingredient («אפוי בשמן זית» — the ב prefix), and no negation sits
 * before it in the same sentence.
 * @param {string} text @param {number} at index of the phrase in `text`
 * @param {number} end index just after the phrase
 */
function occurrenceSells(text, at, end) {
  if (HEBREW_LETTER.test(text.charAt(end))) return false;
  const before = text.slice(0, at);
  const prev = before.charAt(at - 1);
  const joinedPrefix = "והלש".includes(prev) && !HEBREW_LETTER.test(before.charAt(at - 2));
  if (HEBREW_LETTER.test(prev) && !joinedPrefix) return false;
  const sentence = before.split(SENTENCE_END).at(-1) ?? "";
  const words = sentence.split(/[\s,;:()־-]+/).filter(Boolean).slice(-NEGATION_REACH);
  return !words.some(isNegation);
}

/**
 * A negation word, alone or behind a ו / ש prefix («ולא», «שאין», «ושלא»).
 * @param {string} word
 */
function isNegation(word) {
  return [0, 1, 2].some((n) => /^[וש]*$/.test(word.slice(0, n)) && NEGATIONS.has(word.slice(n)));
}

/**
 * True when one of the business's own fields holds the phrase as written, in a
 * way that says it sells it. ?q= matches each word on its own, anywhere:
 * «בלי סוכר, שמן ושמרים» plus a loaf «עם זיתים» put a bakery under «שמן זית»
 * (prod, 29/11).
 * @param {Record<string, any>} producer @param {string} phrase
 */
function namesPhrase(producer, phrase) {
  return PHRASE_FIELDS.some((f) => {
    const text = producer?.[f];
    if (typeof text !== "string") return false;
    for (let at = text.indexOf(phrase); at !== -1; at = text.indexOf(phrase, at + 1)) {
      if (occurrenceSells(text, at, at + phrase.length)) return true;
    }
    return false;
  });
}

/** @param {any} data */
function parseFeed(data) {
  const parsed = ProducersFeedSchema.safeParse(data);
  return parsed.success ? parsed.data : [];
}

/**
 * Reads one API path and returns its body; throws when the read fails.
 * @typedef {(path: string, params?: Record<string, any>) => Promise<any>} ReadJson
 */

/** @type {ReadJson} the browser's reader. */
async function readWithApi(path, params) {
  const r = params ? await api.get(path, { params }) : await api.get(path);
  return r.data;
}

/** @param {string} slug @param {ReadJson} read @returns {Promise<number | null>} */
async function categoryIdFor(slug, read) {
  try {
    const data = await read("/categories");
    const id = (Array.isArray(data) ? data : []).find((c) => c?.slug === slug)?.id;
    return id ?? null;
  } catch {
    return null;
  }
}

/**
 * @param {ReadJson} read
 * @param {Record<string, any>} params
 * @param {(row: any) => boolean} [keep] read on the RAW row: the parsed card
 *   row drops `description` (lib/schemas.js ProducerSchema), which is where a
 *   business most often names what it sells.
 */
async function fetchFeed(read, params, keep) {
  const data = await read("/producers", params);
  const raw = Array.isArray(data) ? data : [];
  return parseFeed(keep ? raw.filter(keep) : raw);
}

/**
 * One half of the shelf failing leaves the other half on screen.
 * @param {ReadJson} read
 * @param {Record<string, any>} params @param {(row: any) => boolean} [keep]
 */
async function fetchFeedOrEmpty(read, params, keep) {
  try {
    return await fetchFeed(read, params, keep);
  } catch {
    return [];
  }
}

/**
 * @param {{ categorySlug?: string, searchParams?: { q?: string } }} holiday
 * @param {number} max
 * @param {ReadJson} [read] the server passes its own (lib/holiday-shelf-ssr.js).
 * @returns {Promise<{ rows: any[], href: string | null, categoryCount: number }>}
 */
export async function loadHolidayShelfRows(holiday, max, read = readWithApi) {
  const q = holiday?.searchParams?.q;
  const slug = holiday?.categorySlug;
  if (!slug) {
    // A holiday with no category (pesach's «כשר לפסח») keeps its search.
    if (!q) return { rows: [], href: null, categoryCount: 0 };
    const rows = await fetchFeed(read, { q, limit: max });
    return { rows: rows.slice(0, max), href: `/producers?q=${encodeURIComponent(q)}`, categoryCount: 0 };
  }
  const id = await categoryIdFor(slug, read);
  const inCategory = id === null ? [] : await fetchFeedOrEmpty(read, { category: id, limit: max });
  let rows = inCategory.slice(0, max);
  if (rows.length < max && q) {
    const seen = new Set(rows.map((p) => p.id));
    const named = (await fetchFeedOrEmpty(read, { q, limit: TEXT_CANDIDATES }, (p) => namesPhrase(p, q))).filter(
      (p) => !seen.has(p.id),
    );
    rows = [...rows, ...named].slice(0, max);
  }
  const href = id !== null ? `/producers?category=${id}` : q ? `/producers?q=${encodeURIComponent(q)}` : null;
  // MEH-4285: how many rows came from the category itself — the shelf links
  // to the holiday page only when that page has enough to be indexed.
  return { rows, href, categoryCount: inCategory.length };
}
