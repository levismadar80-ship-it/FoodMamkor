/**
 * Module:   site-claims ledger, the lines above a list of businesses
 * Purpose:  The count line, the holiday's eve and the place names on the diet,
 *           region and holiday pages, each backed by a test CI runs.
 * Related:  ./ledger.js (the shape of an entry, and where this is spread in).
 * History:  MEH-4821 (creation).
 */
export const LIST_PAGE_CLAIMS = {
  "diet_pages.count_line": {
    sha: "a85b5a0feab7",
    claims: [
      { says: "the number is of businesses with a product marked this way", check: "pytest:tests/test_dietary_filter.py::test_gluten_free_filter_matches_any_gluten_free_product_only" },
    ],
  },
  "diet_pages.pages.vegan.products": { sha: "f53862fa8236", noClaim: "the products' name inside count_line" },
  "diet_pages.pages.vegetarian.products": { sha: "52f2e950c30b", noClaim: "the products' name inside count_line" },
  "diet_pages.pages.gluten_free.products": { sha: "5b9953236976", noClaim: "the products' name inside count_line" },
  "diet_pages.pages.lactose_free.products": { sha: "49d0403588fa", noClaim: "the products' name inside count_line" },
  "diet_pages.pages.no_added_sugar.products": { sha: "3799b26c8d81", noClaim: "the products' name inside count_line" },
  "holiday_pages.eve_line": {
    sha: "46fa3456ac80",
    claims: [
      { says: "the date is the eve's", check: "vitest:__tests__/HolidayLandingPage.test.jsx::the date line names the eve, and a holiday with no eve its own day" },
    ],
  },
  "region_pages.count_line_in": {
    sha: "a313db7b58e8",
    claims: [
      { says: "the number is of this category's businesses in the region's towns", check: "vitest:__tests__/RegionLandingPage.test.jsx::sends one repeated cities= per town in the region, plus the category" },
    ],
  },
  "region_pages.region_names.north": { sha: "08dc6b60ee4f", noClaim: "a region's name on the place button" },
  "region_pages.region_names.haifa": { sha: "1cf1ec9d9893", noClaim: "a region's name on the place button" },
  "region_pages.region_names.carmel_coast": { sha: "47ad07c23d94", noClaim: "a region's name on the place button" },
  "region_pages.region_names.sharon": { sha: "df1c2746cf7c", noClaim: "a region's name on the place button" },
  "region_pages.region_names.hefer_valley": { sha: "22cab287a8c7", noClaim: "a region's name on the place button" },
  "region_pages.region_names.gush_dan": { sha: "16d460a4b6bb", noClaim: "a region's name on the place button" },
  "region_pages.region_names.shfela": { sha: "462484b5e4d0", noClaim: "a region's name on the place button" },
  "region_pages.region_names.jerusalem": { sha: "ac3789fe61d9", noClaim: "a region's name on the place button" },
  "region_pages.region_names.south": { sha: "0cb7431006be", noClaim: "a region's name on the place button" },
  "seo.surprise.title": { sha: "23ff045f37de", noClaim: "the page's name" },
  "seo.surprise.og_title": { sha: "23ff045f37de", noClaim: "the page's name" },
  "seo.surprise.description": {
    sha: "64dbea8826a5",
    claims: [
      { says: "food, workshops and events come in one pile", check: "vitest:__tests__/SurpriseDeck.test.jsx::a workshop with two places left says it, and a full one does not come" },
      { says: "a swipe to the right keeps the card", check: "vitest:__tests__/SurpriseDeck.test.jsx::right keeps the card under the deck, undo takes it back, and each is counted" },
    ],
  },
  "seo.surprise.og_description": {
    sha: "bed283769f8e",
    claims: [
      { says: "food, workshops and events come in one pile", check: "vitest:__tests__/SurpriseDeck.test.jsx::a workshop with two places left says it, and a full one does not come" },
      { says: "a swipe to the right keeps the card", check: "vitest:__tests__/SurpriseDeck.test.jsx::right keeps the card under the deck, undo takes it back, and each is counted" },
    ],
  },
};
