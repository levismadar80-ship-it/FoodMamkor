// @ts-check
/**
 * Module:   hero-search-model
 * Purpose:  What the search field's list holds and what a key does to it, as
 *           plain functions: which rows show out of an answer, in what order the
 *           arrow keys walk them, and the action a key press asks for.
 * Does NOT: draw, fetch, hold state or navigate. components/HeroSearch.jsx does,
 *           and it passes the offers in, already read by SearchOffers.
 * Related:  components/HeroSearch.jsx (the only user)
 * History:  MEH-4467 (creation: moved out of HeroSearch.jsx, same rules)
 */

export const MAX_PER_SECTION = 5;
// 24/12/2026: products sit under the businesses, a few only.
const MAX_PRODUCTS = 3;
// MEH-1685: total visible suggestions across ALL sections (Baymard choice-
// paralysis threshold). Three sections × MAX_PER_SECTION used to reach 15.
// The cap trims rows, never whole sections — see allocateCaps.
const MAX_TOTAL_MOBILE = 8;
const MAX_TOTAL_DESKTOP = 10;
export const EMPTY_RESULT = { producers: [], products: [], offers: [], cities: [], categories: [], forQuery: null, forAsTyped: false, failed: false };

/** @typedef {{ kind: string, id: any, data: any }} SearchRow */
/** @typedef {{ id: number, name: string, slug?: string | null }} SearchCategory */

/**
 * MEH-1685: split a total budget across sections round-robin, so each
 * non-empty section keeps at least one row before any section gets a second.
 * Pure. `counts` = rows available per section (already ≤ perSection).
 *   allocateCaps([5, 5, 5], 8)  → [3, 3, 2]
 *   allocateCaps([5, 5, 5], 10) → [4, 3, 3]
 *   allocateCaps([1, 5, 0], 8)  → [1, 5, 0]
 * @param {number[]} counts @param {number} total
 */
function allocateCaps(counts, total) {
  const caps = counts.map(() => 0);
  let left = total;
  let progressed = true;
  while (left > 0 && progressed) {
    progressed = false;
    for (let i = 0; i < counts.length && left > 0; i++) {
      if (caps[i] < counts[i]) {
        caps[i] += 1;
        left -= 1;
        progressed = true;
      }
    }
  }
  return caps;
}

/**
 * MEH-1685: the ONE capped view of the results.
 * @param {any} results the answer of GET /search
 * @param {any[]} allOffers its offers, as SearchOffers reads them
 * @param {boolean} isDesktop
 */
export function visibleResults(results, allOffers, isDesktop) {
  const producers = results.producers.slice(0, MAX_PER_SECTION);
  const categories = results.categories.slice(0, MAX_PER_SECTION);
  const cities = results.cities.slice(0, MAX_PER_SECTION);
  const offers = allOffers.slice(0, MAX_PER_SECTION);
  const products = (results.products || []).slice(0, MAX_PRODUCTS);
  const [pCap, prodCap, oCap, cCap, cityCap] = allocateCaps(
    [producers.length, products.length, offers.length, categories.length, cities.length],
    isDesktop ? MAX_TOTAL_DESKTOP : MAX_TOTAL_MOBILE
  );
  return {
    producers: producers.slice(0, pCap),
    products: products.slice(0, prodCap),
    offers: offers.slice(0, oCap),
    categories: categories.slice(0, cCap),
    cities: cities.slice(0, cityCap),
  };
}

/** The visible results in the order they are drawn. @param {any} visible @returns {SearchRow[]} */
export function resultRows(visible) {
  /** @param {string} kind */
  const as = (kind) => (/** @type {any} */ data) => ({ kind, id: data.id, data });
  return [
    ...visible.producers.map(as("producer")),
    ...visible.products.map(as("product")),
    ...visible.offers.map(as("offer")),
    ...visible.categories.map(as("category")),
    ...visible.cities.map((/** @type {string} */ city) => ({ kind: "city", id: city, data: city })),
  ];
}

// How a name answers one typed letter: 0 = a word starts with it, 1 = it is
// inside a word, -1 = not there.
/** @param {string} name @param {string} letter */
export function letterRank(name, letter) {
  const text = name.toLocaleLowerCase();
  const typed = letter.toLocaleLowerCase();
  if (text.split(/[\s,&/-]+/).some((word) => word.startsWith(typed))) return 0;
  return text.includes(typed) ? 1 : -1;
}

/**
 * The categories one typed letter leaves, best answer first.
 * @param {SearchCategory[]} all @param {string} letter
 * @param {(category: SearchCategory) => string} nameOf the name on the row
 */
export function categoriesForLetter(all, letter, nameOf) {
  return all
    .map((c) => ({ c, rank: letterRank(nameOf(c), letter) }))
    .filter(({ rank }) => rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MAX_PER_SECTION)
    .map(({ c }) => c);
}

// How a question opens. «יש» is left out: «יש לי בטן» is a business name.
const QUESTION_WORDS = new Set(["איך", "איזה", "איזו", "אילו", "אפשר", "לאן", "מה", "מהו", "מהי", "מי", "מתי", "איפה", "היכן", "למה", "מדוע", "כמה", "האם",
  "how", "what", "who", "when", "where", "why", "which"]);

/**
 * Typed words that ask something (MEH-4467, Sapir 26/12). The search matches
 * names, so «איך עובדת קבוצת רכישה» came back with two unrelated businesses;
 * for these words the list offers the assistant too, above the rows.
 * @param {string} typed
 */
export function isQuestion(typed) {
  const [first, second] = typed.toLowerCase().split(/\s+/);
  return typed.length > 2 && (typed.endsWith("?") || (Boolean(second) && QUESTION_WORDS.has(first)));
}

/**
 * What the open list says about the words typed so far.
 * @param {{ isOpen: boolean, typed: string, asTyped: boolean, results: any, settled: boolean, hasRows: boolean }} now
 *   `settled`: no request is running and the answer is for these words
 */
export function listState({ isOpen, typed, asTyped, results, settled, hasRows }) {
  const isAutocomplete = typed.length >= 2;
  const answered = isOpen && isAutocomplete && settled;
  const searchFailed = answered && Boolean(results.failed);
  const foundNothing = answered && !results.failed && !hasRows;
  const corrected = answered && !asTyped ? results.corrected_query : null;
  // «לחפש «…»» leads the list while typing: the visible way to search the words
  // as they are. Not beside a note that already carries that way out.
  const queryRows = isOpen && typed && !corrected && !foundNothing && !searchFailed
    ? [{ kind: "query", id: "query", data: typed }]
    : [];
  return { isAutocomplete, searchFailed, foundNothing, corrected, queryRows };
}

/**
 * What Enter chooses: the marked row, or the one business whose name was typed
 * in full. Never a fuzzy suggestion (including a pointer hovering its row).
 * @param {SearchRow[]} rows @param {number} marked @param {boolean} byKeyboard @param {string} typed
 * @returns {SearchRow | null} null = search the words as typed
 */
function chosenRow(rows, marked, byKeyboard, typed) {
  if (rows[marked] && byKeyboard) return rows[marked];
  const name = typed.toLocaleLowerCase();
  const exact = rows.filter((r) => r.kind === "producer" && r.data.name?.trim().toLocaleLowerCase() === name);
  return exact.length === 1 ? exact[0] : null;
}

/**
 * One keyboard model for both dropdown states (autocomplete + recent):
 * lib/use-combobox.js moves the active option on ArrowUp/Down; Enter selects it or submits typed text,
 * Escape closes, Delete removes the active recent query (APG combobox).
 * @param {string} key
 * @param {{ isOpen: boolean, rows: SearchRow[], marked: number, byKeyboard: boolean, typed: string }} list
 * @returns {{ do: "close" | "submit" } | { do: "select" | "forget", row: SearchRow } | null}
 *   null = the key is the field's own
 */
export function searchKeyAction(key, { isOpen, rows, marked, byKeyboard, typed }) {
  if (key === "Enter") {
    const row = isOpen ? chosenRow(rows, marked, byKeyboard, typed) : null;
    return row ? { do: "select", row } : { do: "submit" };
  }
  if (!isOpen) return null;
  if (key === "Escape") return { do: "close" };
  if (key === "Delete" && rows[marked]?.kind === "recent") return { do: "forget", row: rows[marked] };
  return null;
}
