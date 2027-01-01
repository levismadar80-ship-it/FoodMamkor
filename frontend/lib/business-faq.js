// @ts-check
/**
 * Module:   business-faq
 * Purpose:  Which questions the business FAQ asks, by category and in order.
 *           One list for /about/for-businesses and /help, so a question added
 *           here shows on both.
 * Does NOT: hold copy: `about_business.categories.<key>` and
 *           `about_business.faq.<key>.{q,a}` do.
 * History:  Refs MEH-4467 — moved from app/[locale]/about/for-businesses/page.js
 *           when /help became its second reader (rule of two).
 */

// MEH-1770: FAQ set replaced 8 -> 10 (research-backed; money -> ownership ->
// numbers -> return). The locked copy fixes the Q1..Q10 order, and this array is
// what produces render order, so each category must hold a CONTIGUOUS run of that
// sequence — section order therefore follows the copy, not the previous grouping.
// DO NOT collapse this back to 4 sections. Q10 ("difference") needs its own:
// it lands after Q9, and `trust` — where it belongs by subject — is already spent
// on Q7/Q8, so any 4-section arrangement of this sequence mis-files at least one
// question. `categories.difference` ("ההבדל והאנשים") was approved for exactly
// this slot; the 4 pre-existing headings are unchanged (MEH-579: an unauthorized
// heading change cost a revert PR).
// Sapir 13/12: price, home, branches, license and updates join the categories
// they belong to by subject; the Q1..Q10 order above still holds among the ten,
// and organizers stays last.
export const BUSINESS_FAQ_CATEGORIES = [
  {
    key: "money_value",
    items: [
      // MEH-3003 (Sapir, 12/11): every question starts closed — this one
      // used to open on load. Same as /join (MEH-2799).
      { key: "cost" },
      // Sapir 13/12: moved here from /join.
      { key: "price" },
      { key: "revenue_model" },
    ],
  },
  {
    key: "control",
    items: [
      { key: "customer_ownership" },
      { key: "analytics" },
      // Sapir 25/12: a slow week is not a drop; what to check when it lasts.
      { key: "views_drop" },
      { key: "repeat_customers" },
      { key: "visibility" },
      // MEH-3869: where customers come from while the site is new.
      { key: "new_site" },
      // Sapir 25/12: why «בתי עסק דומים» stands at the end of every shop.
      { key: "similar" },
      // Sapir 13/12: moved here from /join.
      { key: "home" },
      { key: "branches" },
    ],
  },
  {
    key: "trust",
    items: [
      { key: "reviews" },
      // Sapir 01/01/2027: said only in the terms and on the joining pages.
      { key: "who_can_join" },
      // Sapir 06/12 + 13/12: without a licence the page goes up without «מאומת».
      { key: "license" },
    ],
  },
  {
    key: "time_effort",
    items: [{ key: "time" }, { key: "updates" }],
  },
  {
    key: "difference",
    // MEH-3000: appended after Q10 (not inserted), so Q1..Q10 keep their order.
    items: [{ key: "difference" }, { key: "organizers" }],
  },
];
