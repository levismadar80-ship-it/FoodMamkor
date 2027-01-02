// @ts-check
/**
 * Module:   holiday-shelf-rows
 * Purpose:  The businesses on the homepage holiday shelf (MEH-4051): first
 *           the holiday's own category (chanuka → שמנים), then, to fill up to
 *           the shelf's max, businesses whose own text names the holiday's
 *           phrase word for word (Sapir 30/11: «סנדרה גם מוכרת שמן זית»).
 * Touches:  GET /categories, GET /producers?category=<id>, GET /producers?q=.
 * Does NOT: decide whether the shelf shows (the rule of 3 is the component's,
 *           app/[locale]/home/HomeHolidayShelf.jsx), or pick the holiday
 *           (lib/holidays.js).
 * Related:  lib/home-categories.js (ids resolve by slug at runtime) ·
 *           backend/app/services/producer_listing.py `_token_search_filter`
 *           (?q= is an AND of single words, not a phrase).
 * History:  MEH-4051 (creation) · 05/12 (an injectable reader, so the
 *           home page can read the same rows on the server).
 */
import { ProducersFeedSchema } from "@/lib/schemas";

/** At most this many cards on the shelf; its link carries the rest. */
export const HOLIDAY_SHELF_MAX = 5;
/** The shelf shows nothing below this many (HomeSeasonalNow's SEASONAL_MIN_PRODUCERS). */
const HOLIDAY_SHELF_MIN = 3;

/**
 * How many free-text results to read before the phrase check. The free text
 * rarely finds more than a handful, and the phrase check keeps only some.
 */
const TEXT_CANDIDATES = 20;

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
 * How the rows are read: the browser's `api` by default; the home page passes
 * a server reader (lib/holiday-shelf-ssr.js) so the shelf is in the first HTML.
 * @typedef {(path: string, params?: Record<string, any>) => Promise<unknown>} ShelfGet
 */
/** @type {ShelfGet} */
const browserGet = async (path, params) => {
  // Loaded on use, so the server module that imports this file
  // (lib/holiday-shelf-ssr.js) does not carry axios into the page's bundle.
  const { default: api } = await import("@/lib/api");
  const r = await (params ? api.get(path, { params }) : api.get(path));
  return r.data;
};

/** @param {string} slug @param {ShelfGet} get @returns {Promise<number | null>} */
async function categoryIdFor(slug, get) {
  try {
    const data = await get("/categories");
    const id = (Array.isArray(data) ? data : []).find((c) => c?.slug === slug)?.id;
    return id ?? null;
  } catch {
    // no category id: the shelf leaves out that holiday's row; the read's own failure is reported by lib/api.js or serverFetch
    return null;
  }
}

/**
 * @param {ShelfGet} get
 * @param {Record<string, any>} params
 * @param {(row: any) => boolean} [keep] read on the RAW row: the parsed card
 *   row drops `description` (lib/schemas.js ProducerDetailSchema), which is where a
 *   business most often names what it sells.
 */
async function fetchFeed(get, params, keep) {
  const data = await get("/producers", params);
  const raw = Array.isArray(data) ? data : [];
  return parseFeed(keep ? raw.filter(keep) : raw);
}

/**
 * One half of the shelf failing leaves the other half on screen.
 * @param {ShelfGet} get
 * @param {Record<string, any>} params @param {(row: any) => boolean} [keep]
 */
async function fetchFeedOrEmpty(get, params, keep) {
  try {
    return await fetchFeed(get, params, keep);
  } catch {
    // one row failed: the shelf shows the other rows; the read's own failure is reported by lib/api.js or serverFetch
    return [];
  }
}

/**
 * @param {{ categorySlug?: string, searchParams?: { q?: string } }} holiday
 * @param {number} max
 * @param {ShelfGet} [get] the reader; the browser's `api` when left out.
 * @param {number} [minRows] side-line category members fill up to this many.
 * @returns {Promise<{ rows: any[], href: string | null, categoryCount: number }>}
 */
export async function loadHolidayShelfRows(holiday, max, get = browserGet, minRows = HOLIDAY_SHELF_MIN) {
  const q = holiday?.searchParams?.q;
  const slug = holiday?.categorySlug;
  if (!slug) {
    // A holiday with no category (pesach's «כשר לפסח») keeps its search.
    if (!q) return { rows: [], href: null, categoryCount: 0 };
    const rows = await fetchFeed(get, { q, limit: max });
    return { rows: rows.slice(0, max), href: `/producers?q=${encodeURIComponent(q)}`, categoryCount: 0 };
  }
  const id = await categoryIdFor(slug, get);
  // MEH-3080 (11/12): a business tagged with the category only as a side
  // line (Farmerim: ירקות, פירות, then שמנים) read as wrong under «שמן זית
  // מהמסיק של השנה». The category's own businesses lead: it is their first,
  // primary category (models.py orders `categories` by position), or their own
  // text names the phrase, or the row does not say its categories. Then the
  // free-text fill; side-line businesses come last, only to reach the minimum.
  // Read on the RAW rows: parsing drops `description` (see fetchFeed).
  const leadIds = new Set();
  /** @param {any} p */
  const markLead = (p) => {
    const first = p?.categories?.[0]?.slug;
    if (!first || first === slug || (q && namesPhrase(p, q))) leadIds.add(String(p?.id));
    return true;
  };
  const inCategory = id === null ? [] : await fetchFeedOrEmpty(get, { category: id, limit: TEXT_CANDIDATES }, markLead);
  const side = inCategory.filter((p) => !leadIds.has(String(p.id)));
  let rows = inCategory.filter((p) => leadIds.has(String(p.id))).slice(0, max);
  if (rows.length < max && q) {
    const seen = new Set(inCategory.map((p) => p.id));
    const named = (await fetchFeedOrEmpty(get, { q, limit: TEXT_CANDIDATES }, (p) => namesPhrase(p, q))).filter(
      (p) => !seen.has(p.id),
    );
    rows = [...rows, ...named].slice(0, max);
  }
  if (rows.length < minRows) rows = [...rows, ...side.slice(0, minRows - rows.length)];
  const href = id !== null ? `/producers?category=${id}` : q ? `/producers?q=${encodeURIComponent(q)}` : null;
  // MEH-4285: how many rows came from the category itself — the shelf links
  // to the holiday page only when that page has enough to be indexed.
  return { rows, href, categoryCount: inCategory.length };
}
