// @ts-check
/**
 * Module:   list-pages
 * Purpose:  The one list of pages that show a list, and which of the four
 *           basic controls each is without, and why. A page has every control
 *           that is not named here. The header reads it, so the server's HTML
 *           already keeps their place.
 * Does NOT: hold the actions; each page registers them (mobile-discovery-toolbar.ts).
 * Add one:  a new page with a list needs a line here. ListPages.test.js fails
 *           without it, and e2e/flows/106-list-pages-same-controls.spec.ts opens
 *           every line and looks for the controls on the screen.
 * History:  MEH-4821 (Sapir 31/12/2026: the category pages had no «סינון» and
 *           the home page no «מיון», because each page was built on its own).
 */

/** The basics of a list, in the order they stand on the page. */
export const LIST_CONTROLS = /** @type {const} */ (["city", "filters", "sort", "view"]);
/** @typedef {typeof LIST_CONTROLS[number]} ListControl */
/** @typedef {{ page: string, at: RegExp, without?: Partial<Record<ListControl, string>>, sometimes?: Partial<Record<ListControl, string>> }} ListPage
 * `without`: never there. `sometimes`: comes and goes with the rows. Each with its why. */

const NO_REGION = "the list cannot filter by region yet, so this would drop the region";
const BY_DATE = "events come by date, the only order that helps";
const PICKABLE = "only when a row has a date or a category to pick";
const OWN_CARDS = "its cards are not business cards and have one look";
/** @param {string} why @returns {Record<ListControl, string>} */
const none = (why) => ({ city: why, filters: why, sort: why, view: why });

/** `page` is the file under app/[locale]. @type {ListPage[]} */
export const LIST_PAGES = [
  { page: "page.js", at: /^\/$/ },
  { page: "producers/page.jsx", at: /^\/producers$/ },
  { page: "map/page.js", at: /^\/map$/ },
  { page: "(whats-on)/events/page.js", at: /^\/events$/, without: { sort: BY_DATE, view: OWN_CARDS }, sometimes: { filters: PICKABLE } },
  { page: "(whats-on)/experiences/page.js", at: /^\/experiences$/, without: { sort: BY_DATE, view: OWN_CARDS }, sometimes: { filters: PICKABLE } },
  { page: "group-buys/page.js", at: /^\/group-buys$/, without: { filters: "its one filter, the status, is on the page", sort: "the first to close comes first", view: OWN_CARDS } },
  { page: "rescue/page.jsx", at: /^\/rescue$/, without: { sort: "the first pickup comes first", view: OWN_CARDS }, sometimes: { city: "once there are bags to narrow", filters: "once there are bags to narrow" } },
  { page: "producers/season/page.js", at: /^\/producers\/season$/, without: none("shelves of several months, not one list") },
  { page: "producers/holiday/[holidaySlug]/page.js", at: /^\/producers\/holiday\/[^/]+$/ },
  { page: "producers/diet/[dietSlug]/page.js", at: /^\/producers\/diet\/[^/]+$/ },
  { page: "producers/region/[region]/page.js", at: /^\/producers\/region\/[^/]+$/, without: { filters: NO_REGION, sort: NO_REGION } },
  { page: "producers/[category]/[region]/page.js", at: /^\/producers\/[^/]+\/[^/]+$/, without: { filters: NO_REGION, sort: NO_REGION } },
  { page: "producers/[category]/page.js", at: /^\/producers\/[^/]+$/ },
  { page: "favorites/page.js", at: /^\/favorites$/, without: none("a person's own short list") },
  { page: "favorites/shared/[token]/page.js", at: /^\/favorites\/shared\/[^/]+$/, without: none("a list someone sent") },
  { page: "stories/[slug]/page.js", at: /^\/stories\/[^/]+$/, without: none("an article with a few businesses in it") },
];

/** @param {ListPage | undefined} page @param {ListControl} control */
export const hasControl = (page, control) => Boolean(page) && !page?.without?.[control];

/** The first line that fits, so a fixed address stands above an open one.
 *  @param {string | null | undefined} pathname */
export const listPageOf = (pathname) => LIST_PAGES.find(({ at }) => at.test(pathname ?? ""));
