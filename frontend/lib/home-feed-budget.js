// @ts-check
/**
 * Module:   home-feed-budget
 * Purpose:  How many businesses the home grid draws, and how many of them the
 *           server puts in the first HTML (MEH-3080, improvement 10 of 11/12).
 * Does NOT: fetch (app/[locale]/page.js does), or own the grid's state
 *           (lib/use-home-page.js does).
 * Related:  app/[locale]/page.js (the one caller of budgetHomeFeed),
 *           lib/use-home-page.js (PAGE_SIZE / LOAD_MORE_CAP read from here),
 *           lib/use-catalog-snapshot.js (the browser's own full catalog).
 *
 * Before this, the server sent the whole GET /producers answer to the browser:
 * fine at 34 businesses, but the first HTML grew by every business that joined
 * (and the API stops at 100 rows, so past 100 the list was cut anyway). Now the
 * HTML carries at most HOME_SSR_PRODUCER_BUDGET rows, plus the few facts that
 * were read off the whole list: the total, the «היכרות» business and which
 * categories have businesses. Everything else that needs the whole catalog
 * (filter chips, the mini-map) loads it in the browser when it is used.
 */
import { selectFeaturedProducer } from "@/lib/featured-producer";
import { catalogLengthComplete } from "@/lib/catalog-complete";
import { ProducersFeedSchema } from "@/lib/schemas";

/**
 * The grid's first screen. 12 fills whole rows on the phone (2 columns) and on
 * desktop (4), and one number on both keeps the server HTML and the first
 * browser paint the same (a count by screen width would swap cards after
 * hydration). It was 8: people saw 8 cards and «מציגים 8 מתוך 34».
 */
export const HOME_FIRST_PAGE = 12;
/**
 * The most businesses the server puts in the home page's HTML: the grid's cap
 * (LOAD_MORE_CAP in lib/use-home-page.js, the first page plus one «show more»
 * step; MEH-1387: home is the entry, /producers the list). Equal on purpose:
 * the grid never draws more than that, so every card the reader can reach on
 * home (the first screen, the one «show more», a Back that restores the
 * expanded grid before the first paint, MEH-3983) is already in the page, with
 * no request and no wait. HomeFeedBudget.test.jsx holds the two equal.
 */
export const HOME_SSR_PRODUCER_BUDGET = HOME_FIRST_PAGE * 2;

/**
 * The category ids that have at least one business, over the rows the browser's
 * schema keeps (the MEH-4400 rule), or null when the list is not the whole
 * catalog: a category missing from a partial list may sit past it.
 * @param {unknown[]} rows
 * @param {number} total
 * @returns {string[] | null}
 */
function presentCategoryIds(rows, total) {
  if (!catalogLengthComplete(rows.length, total)) return null;
  const parsed = ProducersFeedSchema.safeParse(rows);
  if (!parsed.success) return null;
  const ids = new Set();
  for (const p of parsed.data) for (const c of p?.categories ?? []) ids.add(String(c.id));
  return [...ids];
}

/**
 * Cut the server's unfiltered GET /producers answer to the page budget.
 *
 * @param {unknown} rows   the answer, already slimmed for cards (slimCardList).
 * @param {number} [total] its X-Total-Count (NaN or missing: the rows' length).
 * @returns {{
 *   producers: object[] | null,
 *   total: number | null,
 *   whole: boolean,
 *   featured: object | null,
 *   categoryIds: string[] | null,
 * }}
 *   `producers` is what the grid gets. `whole` says it is the whole catalog,
 *   so the browser's snapshot may take it as its seed (MEH-4088); a flag, not
 *   a second copy, so the page does not carry the rows twice. `featured` and
 *   `categoryIds` are read off the whole answer, so a recommended business or
 *   a category past the budget still counts.
 */
export function budgetHomeFeed(rows, total) {
  if (!Array.isArray(rows)) {
    return { producers: null, total: null, whole: false, featured: null, categoryIds: null };
  }
  const count = Number.isFinite(total) && Number(total) >= rows.length ? Number(total) : rows.length;
  const producers = rows.slice(0, HOME_SSR_PRODUCER_BUDGET);
  return {
    producers,
    total: count,
    whole: producers.length === count,
    featured: selectFeaturedProducer(rows),
    categoryIds: presentCategoryIds(rows, count),
  };
}
