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
  "pricing.page.cta": { sha: "205f50c98b53", noClaim: "a button label" },
};
