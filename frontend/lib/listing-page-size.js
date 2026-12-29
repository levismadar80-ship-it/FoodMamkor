// @ts-check
/**
 * Module:   listing-page-size
 * Purpose:  How many businesses the server puts in the first page of a listing:
 *           /producers and every category, region, diet, holiday and season
 *           page, so that they all open with the same number.
 * Does NOT: size the home page's grid (lib/home-feed-budget.js) or say how
 *           many the server allows (lib/catalog-complete.js).
 * Related:  app/[locale]/producers/…/page.js(x)
 */
export const LISTING_PAGE_SIZE = 24;
