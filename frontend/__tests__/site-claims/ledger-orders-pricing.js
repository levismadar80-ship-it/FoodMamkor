/**
 * Module:   site-claims ledger, the orders guide and the pricing page
 * Purpose:  Their sentences that a named vitest or pytest holds up.
 * Touches:  nothing; spread into SITE_CLAIMS by ./ledger.js.
 * Does NOT: hold a claim with an inline check; those stay in ledger.js, next
 *           to the modules they read.
 * Related:  frontend/__tests__/site-claims/ledger.js (the shape, and why)
 * History:  MEH-3200 (split out when ledger.js passed 1,500 lines).
 */
export const ORDER_AND_PRICE_CLAIMS = {
  "pricing.page.stay_price": {
    sha: "2333ffa4e60e",
    claims: [
      { says: "the page stays, free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
    ],
  },
  "pricing.page.results_title": {
    sha: "f6ff5982a33c",
    noClaim: "a heading: names the section on what is paid for after the launch",
  },
  "pricing.page.sub_more": {
    sha: "3c9c20b8dc0b",
    noClaim: "a row label: opens the month example in sub_example",
  },
  "pricing.page.fee_more": {
    sha: "ed9928c846cc",
    noClaim: "a row label: opens the list of what carries the commission",
  },
  "pricing.page.stay_more": {
    sha: "e6579ebc99e7",
    noClaim: "a row label: opens stay_body",
  },
  "pricing.page.notes_title": {
    sha: "73167f4142c4",
    noClaim: "a heading over the closed questions",
  },
  "pricing.page.launch_body": {
    sha: "582b9eb82920",
    claims: [
      { says: "nothing is billed yet", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "pricing.page.step2_title": {
    sha: "8691b3929458",
    claims: [
      { says: "the owner can leave ordering off and the page then takes no orders", check: "pytest:tests/test_meh3216_order_cart.py::test_ordering_switched_off_or_never_set_reads_false" },
    ],
  },
  "pricing.page.step2_body": {
    sha: "231aea4b79a7",
    claims: [
      { says: "the owner can leave ordering off and the page then takes no orders", check: "pytest:tests/test_meh3216_order_cart.py::test_ordering_switched_off_or_never_set_reads_false" },
    ],
  },
  "pricing.page.counted_body": {
    sha: "18967e45851c",
    claims: [
      { says: "only what took place is counted, a cancelled one is not", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_voided_and_other_months_are_not_counted" },
      { says: "a paid sign-up, a group buy, a product order and a bag are the kinds that count", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_many_rows_of_every_kind" },
      { says: "a free sign-up is not counted", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_free_sign_ups_never_reach_the_threshold" },
    ],
  },
  "pricing.page.counted_body_no_rescue": {
    sha: "9da27b425367",
    claims: [
      { says: "only what took place is counted, a cancelled one is not", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_voided_and_other_months_are_not_counted" },
      { says: "a paid sign-up, a group buy, a product order and a bag are the kinds that count", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_many_rows_of_every_kind" },
      { says: "a free sign-up is not counted", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_free_sign_ups_never_reach_the_threshold" },
    ],
  },
  "pricing.page.cta": { sha: "205f50c98b53", noClaim: "a button label" },
  "pricing.page.cancel_body": {
    sha: "b689370e8fc4",
    claims: [
      { says: "a yearly plan refunds the part of its fee for the full months left", check: "pytest:tests/test_meh3180_monthly_statement.py::test_a_cancelled_yearly_plan_refunds_the_full_months_left" },
    ],
  },
  "pricing.page.vat": { sha: "0f6b66d9fff2", noClaim: "how a price is quoted; the operator is VAT-exempt today and no code adds VAT" },
};
