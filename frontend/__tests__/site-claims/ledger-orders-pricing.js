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
    sha: "007395526be6",
    claims: [
      { says: "only what took place is counted, a cancelled one is not", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_voided_and_other_months_are_not_counted" },
      { says: "a paid sign-up, a group buy, a product order and a bag are the kinds that count", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_many_rows_of_every_kind" },
      { says: "a free sign-up is not counted", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_free_sign_ups_never_reach_the_threshold" },
    ],
  },
  "pricing.page.counted_body_no_rescue": {
    sha: "7424dcd6eee6",
    claims: [
      { says: "only what took place is counted, a cancelled one is not", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_voided_and_other_months_are_not_counted" },
      { says: "a paid sign-up, a group buy, a product order and a bag are the kinds that count", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_many_rows_of_every_kind" },
      { says: "a free sign-up is not counted", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_free_sign_ups_never_reach_the_threshold" },
    ],
  },
  "pricing.page.coming_title": {
    sha: "8a74009ecbf8",
    noClaim: "a heading over the next list's changes; it renders only while a list waits",
  },
  "pricing.page.coming_lead": {
    sha: "0e56282f1f94",
    claims: [
      { says: "the prices of today hold until the new list's first day", check: "vitest:__tests__/PricingNextList.test.jsx::is nothing when no list waits, and once the new one applies" },
      { says: "a yearly plan keeps the prices it was bought at", check: "pytest:tests/test_meh3180_price_change.py::test_a_yearly_plan_keeps_the_prices_it_was_bought_at" },
    ],
  },
  "pricing.page.coming_percent": {
    sha: "3b83a2e56b8d",
    claims: [
      { says: "the line shows the next list's value beside today's", check: "vitest:__tests__/PricingNextList.test.jsx::has a line for every value of a list that differs" },
    ],
  },
  "pricing.page.coming_subPercent": {
    sha: "2ef0fac93f19",
    claims: [
      { says: "the line shows the next list's value beside today's", check: "vitest:__tests__/PricingNextList.test.jsx::has a line for every value of a list that differs" },
    ],
  },
  "pricing.page.coming_monthly": {
    sha: "6cd93088f479",
    claims: [
      { says: "the line shows the next list's value beside today's", check: "vitest:__tests__/PricingNextList.test.jsx::has a line for every value of a list that differs" },
    ],
  },
  "pricing.page.coming_yearly": {
    sha: "76cbe30070a9",
    claims: [
      { says: "the line shows the next list's value beside today's", check: "vitest:__tests__/PricingNextList.test.jsx::has a line for every value of a list that differs" },
    ],
  },
  "pricing.page.coming_threshold": {
    sha: "6c0eaefca876",
    claims: [
      { says: "the line shows the next list's value beside today's", check: "vitest:__tests__/PricingNextList.test.jsx::has a line for every value of a list that differs" },
    ],
  },
  "pricing.page.coming_bagFee": {
    sha: "1356bf943b52",
    claims: [
      { says: "the line shows the next list's value beside today's", check: "vitest:__tests__/PricingNextList.test.jsx::has a line for every value of a list that differs" },
    ],
  },
  "pricing.page.coming_subBagFee": {
    sha: "e487122f9501",
    claims: [
      { says: "the line shows the next list's value beside today's", check: "vitest:__tests__/PricingNextList.test.jsx::has a line for every value of a list that differs" },
    ],
  },
  "pricing.page.coming_disputeDays": {
    sha: "7dd9df81e670",
    claims: [
      { says: "the line shows the next list's value beside today's", check: "vitest:__tests__/PricingNextList.test.jsx::has a line for every value of a list that differs" },
    ],
  },
  "pricing.page.coming_trialDays": {
    sha: "341f788d67e2",
    claims: [
      { says: "the line shows the next list's value beside today's", check: "vitest:__tests__/PricingNextList.test.jsx::has a line for every value of a list that differs" },
    ],
  },
  "pricing.page.coming_earlyMonths": {
    sha: "5778a5859d9f",
    claims: [
      { says: "the line shows the next list's value beside today's", check: "vitest:__tests__/PricingNextList.test.jsx::has a line for every value of a list that differs" },
    ],
  },
  "pricing.page.coming_noticeDays": {
    sha: "4aed6f7450ca",
    claims: [
      { says: "the line shows the next list's value beside today's", check: "vitest:__tests__/PricingNextList.test.jsx::has a line for every value of a list that differs" },
    ],
  },
  "pricing.page.coming_priceChangeDays": {
    sha: "8f35a666135b",
    claims: [
      { says: "the line shows the next list's value beside today's", check: "vitest:__tests__/PricingNextList.test.jsx::has a line for every value of a list that differs" },
    ],
  },
  "pricing.page.cta": { sha: "205f50c98b53", noClaim: "a button label" },
};
