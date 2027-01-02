/**
 * Module:   site-claims ledger, the short texts that say «בית עסק»
 * Purpose:  Badge explanations and home-page lines whose word for a business
 *           changed on 26/12, each backed by a test CI runs.
 * Related:  ./ledger.js (the shape of an entry, and where this is spread in).
 * History:  MEH-4467 (creation: a changed text leaves unbacked.txt).
 */
export const BUSINESS_WORD_CLAIMS = {
  "home.producers.filter_prefix": { sha: "e35c0adcb6f6", noClaim: "the start of a line; the filter's own name follows it" },
  "home.producers.city_chip_nearby": {
    sha: "e05b106826e7",
    claims: [
      { says: "the chip of a pickup search near a town names the town, never a delivery", check: "vitest:__tests__/ActiveFilterChip.test.jsx::a pickup-near city (cityIntent nearby) never reads as delivery (15/12)" },
    ],
  },
  "home.producers.delivery_any_destination": {
    sha: "f0f58866a2f2",
    claims: [
      { says: "the delivery filter keeps a business that delivers to the whole country", check: "pytest:tests/test_has_delivery_filter.py::test_nationwide_only_matches" },
    ],
  },
  "home.whats_on.lead": {
    sha: "23eccec29e1f",
    claims: [
      { says: "the strip reads the events, experiences, group buys and baskets lists", check: "vitest:__tests__/HomeWhatsOn.test.jsx::all four types in supply: three rows, in a fixed order whatever the dates" },
    ],
  },
  "home.whats_on.lead_with_group_buys": {
    sha: "f35c7b91a68a",
    claims: [
      { says: "the strip reads the events, experiences, group buys and baskets lists", check: "vitest:__tests__/HomeWhatsOn.test.jsx::all four types in supply: three rows, in a fixed order whatever the dates" },
    ],
  },
  "badges.new.tooltip": {
    sha: "286d3e483cef",
    claims: [
      { says: "30 days from the day it was added", check: "vitest:__tests__/badges.test.js::new — when days_since_created is <= 30" },
    ],
  },
  "badges.gluten_free.tooltip": {
    sha: "fd40f97f4628",
    claims: [
      { says: "one marked product is enough, and one that is not marked is not", check: "pytest:tests/test_dietary_filter.py::test_gluten_free_filter_matches_any_gluten_free_product_only" },
    ],
  },
  "badges.vegetarian.tooltip": {
    sha: "91e723498eb3",
    claims: [
      { says: "one marked product is enough", check: "pytest:tests/test_dietary_filter.py::test_vegetarian_filter_returns_producer_with_vegetarian_product" },
    ],
  },
  "badges.vegan.tooltip": {
    sha: "d4a57548cf7f",
    claims: [
      { says: "one marked product is enough", check: "pytest:tests/test_dietary_filter.py::test_aggregated_has_vegan_products_field_reflects_any_product" },
    ],
  },
  "badges.lactose_free.tooltip": {
    sha: "3cd48fb0de78",
    claims: [
      { says: "one marked product is enough, and one that is not marked is not", check: "pytest:tests/test_dietary_filter.py::test_lactose_free_filter_matches_any_lactose_free_product_only" },
    ],
  },
  "badges.no_added_sugar.tooltip": {
    sha: "7e6f62ba6716",
    claims: [
      { says: "one marked product is enough", check: "pytest:tests/test_dietary_filter.py::test_no_added_sugar_filter_returns_producer_with_matching_product" },
    ],
  },
  "badges.delivery.tooltip": {
    sha: "06c416dd47ef",
    claims: [
      { says: "only a business the server says delivers", check: "vitest:__tests__/badges.test.js::delivery — via the server-computed delivers flag" },
    ],
  },
  "badges.rescue_saving.tooltip": {
    sha: "5bcf1d497836",
    claims: [
      { says: "a basket handed over this month lights it", check: "pytest:tests/test_meh2716_rescue_saving_badge.py::TestRescueSavingBadge::test_a_bag_handed_this_month_lights_it" },
      { says: "one from 31 days ago does not", check: "pytest:tests/test_meh2716_rescue_saving_badge.py::TestRescueSavingBadge::test_a_bag_saved_31_days_ago_does_not" },
    ],
  },
};
