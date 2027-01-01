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
  // «המשתתפים משלמים ישירות לכם» has no test of its own: a workshop sign-up has no payment step in the code.
  "pricing.workshop_cost": {
    sha: "e834f90863bb",
    claims: [
      { says: "sign-up is free for now: nothing is billed yet", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
      { says: "the commission is only on the part above the free amount", check: "pytest:tests/test_meh3180_monthly_statement.py::test_the_commission_is_only_on_the_part_above_the_threshold_and_has_no_cap" },
      { says: "a free workshop's sign-ups never count toward the fee", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_free_sign_ups_never_reach_the_threshold" },
      { says: "product orders and workshop sign-ups count together", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_many_rows_of_every_kind" },
      { says: "nothing starts without the approval", check: "pytest:tests/test_meh3180_billing_notice.py::test_no_answer_by_the_last_day_is_not_charged" },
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
  "pricing.page.notes_title": {
    sha: "73167f4142c4",
    noClaim: "a heading over the closed questions",
  },
  "pricing.page.launch_title": {
    sha: "3b3605525f48",
    claims: [
      { says: "nothing is billed yet", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "pricing.page.launch_body": {
    sha: "09faeb7c4acd",
    claims: [
      { says: "nothing is billed yet", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
      { says: "nothing starts without the approval", check: "pytest:tests/test_meh3180_billing_notice.py::test_no_answer_by_the_last_day_is_not_charged" },
    ],
  },
  "pricing.page.step2_title": {
    sha: "bdb64cb4f617",
    claims: [
      { says: "a business that joins now pays the reduced rate for its first charged months", check: "pytest:tests/test_meh3180_monthly_statement.py::test_a_launch_joiner_pays_the_reduced_rate_for_twelve_charged_months" },
    ],
  },
  "pricing.page.step2_body": {
    sha: "d7adae2523d2",
    claims: [
      { says: "a business that joins now pays the reduced rate for its first charged months", check: "pytest:tests/test_meh3180_monthly_statement.py::test_a_launch_joiner_pays_the_reduced_rate_for_twelve_charged_months" },
      { says: "the commission is only on the part above the free amount", check: "pytest:tests/test_meh3180_monthly_statement.py::test_the_commission_is_only_on_the_part_above_the_threshold_and_has_no_cap" },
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
  "pricing.page.counted_unmarked": {
    sha: "c9cbaef6097f",
    claims: [
      { says: "an approved order nobody marked is counted two days after the reminder", check: "pytest:tests/test_meh3180_unmarked_orders.py::test_reminded_first_and_counted_two_days_later" },
      { says: "Shabbat and holidays are not counted in the two days", check: "pytest:tests/test_meh3180_unmarked_orders.py::test_shabbat_does_not_eat_the_two_days" },
      { says: "marking it \"לא הגיע\" later takes it out", check: "pytest:tests/test_meh3180_unmarked_orders.py::test_a_no_show_marked_late_takes_the_count_back" },
      { says: "so does cancelling it", check: "pytest:tests/test_meh3180_unmarked_orders.py::test_a_late_cancel_takes_the_count_back" },
      { says: "a bag kept for a customer is counted too", check: "pytest:tests/test_meh3180_unmarked_bags_groups.py::test_a_bag_is_reminded_then_counted_with_the_fixed_fee" },
      { says: "and a group buy that reached its goal", check: "pytest:tests/test_meh3180_unmarked_bags_groups.py::test_a_group_is_reminded_once_then_each_order_counts" },
    ],
  },
  "pricing.page.counted_unmarked_no_rescue": {
    sha: "807364f27266",
    claims: [
      { says: "an approved order nobody marked is counted two days after the reminder", check: "pytest:tests/test_meh3180_unmarked_orders.py::test_reminded_first_and_counted_two_days_later" },
      { says: "Shabbat and holidays are not counted in the two days", check: "pytest:tests/test_meh3180_unmarked_orders.py::test_shabbat_does_not_eat_the_two_days" },
      { says: "marking it \"לא הגיע\" later takes it out", check: "pytest:tests/test_meh3180_unmarked_orders.py::test_a_no_show_marked_late_takes_the_count_back" },
      { says: "so does cancelling it", check: "pytest:tests/test_meh3180_unmarked_orders.py::test_a_late_cancel_takes_the_count_back" },
      { says: "and a group buy that reached its goal", check: "pytest:tests/test_meh3180_unmarked_bags_groups.py::test_a_group_is_reminded_once_then_each_order_counts" },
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
    sha: "c168d0437098",
    claims: [
      { says: "the line shows the next list's value beside today's", check: "vitest:__tests__/PricingNextList.test.jsx::has a line for every value of a list that differs" },
    ],
  },
  "pricing.page.coming_minCharge": {
    sha: "709c5a03c51c",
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
    sha: "41f861180542",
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
    sha: "e59433bdef17",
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
  "join.cta": { sha: "205f50c98b53", noClaim: "a button label" },
  "pricing.page.step3_title": {
    sha: "2574de3d0ef2",
    claims: [
      { says: "after the reduced months the business picks a track", check: "pytest:tests/test_meh3180_billing_notice.py::test_the_joiners_choice_starts_when_the_reduced_rate_ends" },
    ],
  },
  "pricing.page.fee_off": {
    sha: "3b5203b5afed",
    claims: [
      { says: "the owner can turn product ordering off and the page then takes no orders", check: "pytest:tests/test_meh3216_order_cart.py::test_ordering_switched_off_or_never_set_reads_false" },
      { says: "the shop stays, free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
    ],
  },
  "pricing.page.fee_item_group": {
    sha: "1d151ca0d990",
    claims: [
      { says: "an order in a group buy is charged once the group is completed, at the list's percent", check: "pytest:tests/test_meh3179_billing_ledger.py::TestGroupBuy::test_each_order_counts_when_the_group_is_fulfilled" },
    ],
  },
  "pricing.page.cancel_body": {
    sha: "b689370e8fc4",
    claims: [
      { says: "a yearly plan refunds the part of its fee for the full months left", check: "pytest:tests/test_meh3180_monthly_statement.py::test_a_cancelled_yearly_plan_refunds_the_full_months_left" },
    ],
  },
  "pricing.page.vat": { sha: "0f6b66d9fff2", noClaim: "how a price is quoted; the operator is VAT-exempt today and no code adds VAT" },
};
