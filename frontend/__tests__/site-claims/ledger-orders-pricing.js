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
  "orders_guide.faq_mcp_q": { sha: "58055ad27af9", noClaim: "a question; its answer carries the claims" },
  "orders_guide.faq_mcp_a": {
    sha: "7d485718519f",
    claims: [
      { says: "Claude and ChatGPT connect to the business account", check: "pytest:tests/test_owner_mcp_oauth.py::test_registration_accepts_claude_and_chatgpt_redirects" },
      { says: "it shows the new orders", check: "pytest:tests/test_owner_mcp_orders.py::test_list_orders_shows_her_open_orders_only" },
      { says: "it approves only after the preview is confirmed", check: "pytest:tests/test_owner_mcp_orders.py::test_confirm_previews_first_and_applies_only_with_the_token" },
      { says: "it declines", check: "pytest:tests/test_owner_mcp_orders.py::test_decline_with_a_note" },
      { says: "it proposes a new time, and the preview says what will change", check: "pytest:tests/test_owner_mcp_orders.py::test_the_preview_says_what_will_be_applied" },
      { says: "the link goes to the page that explains connecting", check: "vitest:__tests__/OrdersGuidePage.test.jsx::the AI-assistant answer links to /mcp" },
    ],
  },
  "orders_guide.after_intro": {
    sha: "7e500cb7f950",
    claims: [
      { says: "approving sends the customer a message", check: "pytest:tests/test_meh3296_order_notifications.py::test_confirming_owes_the_buyer_a_message_and_a_day_before_reminder" },
      { says: "each answer of the business sends the customer a message", check: "pytest:tests/test_meh3296_order_notifications.py::test_a_business_answer_owes_the_buyer_a_message" },
    ],
  },
  "orders_guide.customer_title": { sha: "e9bb669c58ff", noClaim: "a heading over the customer's steps" },
  "orders_guide.customer_1": {
    sha: "edc9f7349bac",
    claims: [{ says: "the customer adds products from the business's page", check: "vitest:__tests__/OrderCartRows.test.jsx::offers «הוספה» only on products the menu has, and «אזל כרגע» on a sold-out one" }],
  },
  "orders_guide.customer_3_after": {
    sha: "1391502a5043",
    claims: [
      { says: "a phone nobody proved with a code gets no order", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_without_whatsapp_there_is_no_code_and_so_no_order" },
      { says: "a guest's order without a new code goes only from the device that proved the phone", check: "pytest:tests/test_meh3684_guest_device.py::test_without_the_cookie_the_same_order_is_refused" },
      { says: "a signed-in buyer's phone counts only once verified", check: "pytest:tests/test_meh3680_verified_buyer_order.py::test_an_unverified_account_phone_still_needs_a_code" },
      { says: "a code works once and only for its phone", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_code_works_once_and_only_for_its_own_phone" },
      { says: "the form names the business and says Mehamakor is not a party", check: "vitest:__tests__/SellerDetails.test.jsx::closed: «not a party» and the link are in view, the number is not" },
    ],
  },
  "orders_guide.faq_missed_a": {
    sha: "80f6a759770e",
    claims: [
      { says: "every new order is a message to the business, and a reminder is queued", check: "pytest:tests/test_meh3296_order_notifications.py::test_a_new_order_owes_the_business_a_message_and_a_reminder" },
      { says: "an auto-approved order gets no «waiting» reminder", check: "pytest:tests/test_meh3296_order_notifications.py::test_an_auto_confirmed_order_is_not_announced_as_waiting" },
      { says: "an unanswered order expires and the customer is told", check: "pytest:tests/test_meh3296_order_notifications.py::test_an_unanswered_request_expires_and_the_buyer_is_told" },
      { says: "a custom request has {customAnswerHours} active hours", check: "pytest:tests/test_meh4390_custom_requests.py::test_the_business_has_48_active_hours_to_answer" },
      { says: "the hours are the backend's", check: "vitest:__tests__/OrdersGuidePage.test.jsx::states each number where the copy says, and leaves no placeholder" },
    ],
  },
  "orders_guide.late_body": {
    sha: "bbf4a11d217b",
    claims: [
      { says: "a waiting order gets a reminder after {remindHours}", check: "pytest:tests/test_meh3296_order_notifications.py::test_a_new_order_owes_the_business_a_message_and_a_reminder" },
      { says: "after {answerHours} it expires and the customer is told", check: "pytest:tests/test_meh3296_order_notifications.py::test_an_unanswered_request_expires_and_the_buyer_is_told" },
      { says: "a custom request has {customAnswerHours} active hours", check: "pytest:tests/test_meh4390_custom_requests.py::test_the_business_has_48_active_hours_to_answer" },
      { says: "the hours are the backend's", check: "vitest:__tests__/OrdersGuidePage.test.jsx::states each number where the copy says, and leaves no placeholder" },
    ],
  },
  "orders_guide.more_staff_body": {
    sha: "d6ab979009f5",
    claims: [
      { says: "up to {maxStaff} people, and the number is the backend's", check: "vitest:__tests__/OrdersGuidePage.test.jsx::names three ways to share the orders, at #more" },
      { says: "a member joins with an account of her own", check: "pytest:tests/test_producer_staff.py::test_accept_makes_the_person_staff_and_me_says_so" },
      { says: "she sees the orders and moves them", check: "pytest:tests/test_producer_staff.py::test_staff_sees_and_moves_their_business_orders" },
      { says: "she marks an order paid", check: "pytest:tests/test_meh3962_order_paid.py::test_active_staff_may_mark_and_a_stale_closed_order_is_404" },
      { says: "she cannot change the business's settings", check: "pytest:tests/test_producer_staff.py::test_staff_is_refused_everything_but_the_orders" },
      { says: "for bags and group buys she sees today's codes, with «נמסר» only", check: "vitest:__tests__/StaffOrdersPageCodes.test.jsx::«היום» shows the group buy's and the bag's codes, open, with «נמסר» only" },
      { says: "she cannot mark a bag no-show or paid", check: "pytest:tests/test_meh4461_staff_hand_over.py::TestSurpriseBag::test_staff_cannot_mark_paid" },
      { says: "she cannot mark a group-buy no-show", check: "pytest:tests/test_meh4461_staff_hand_over.py::TestGroupBuy::test_staff_cannot_mark_a_no_show" },
    ],
  },
  "orders_guide.owner_wa_label": {
    sha: "6f54b1d98663",
    claims: [{ says: "a waiting order is a WhatsApp message and an email", check: "pytest:tests/test_meh3296_order_notifications.py::test_a_new_order_owes_the_business_a_message_and_a_reminder" }],
  },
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
    sha: "f6d641967439",
    claims: [
      { says: "nothing is billed yet", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "pricing.page.step2_title": {
    sha: "4c033534f083",
    claims: [
      { says: "the owner can leave ordering off and the page then takes no orders", check: "pytest:tests/test_meh3216_order_cart.py::test_ordering_switched_off_or_never_set_reads_false" },
    ],
  },
  "pricing.page.step2_body": {
    sha: "65735f497ae3",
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
  "pricing.page.cta": { sha: "7b92e7cc34c0", noClaim: "a button label" },
};
