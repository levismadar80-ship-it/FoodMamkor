// @ts-check
/**
 * Module:   site-claims ledger, where a deal is cancelled
 * Purpose:  Claims of /help/cancel (its rows are also the chat's answers) and
 *           of the short line under «בעיה בהזמנה?» on /help.
 * Touches:  nothing; read by ledger.js.
 * Does NOT: cover the law's return terms (tests/test_meh4008_seller_details.py).
 * Related:  frontend/__tests__/site-claims/ledger.js · frontend/lib/chat-faq.js
 * History:  MEH-4821 (screen review 1/1/2027).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import he from "@/messages/he.json";
import { FRONTEND } from "./helpers";

export const CANCEL_CLAIMS = {
  "help.cancel.order_account_title": { sha: "2f69a0d5e685", noClaim: "a row's title; the line under it carries the claims" },
  "help.cancel.order_account_where": {
    sha: "081b872f7a2e",
    claims: [
      { says: "\"ההזמנות שלי\" is a page of the site", check: () => he.my_orders.title === "ההזמנות שלי" && existsSync(path.join(FRONTEND, "app/[locale]/my-orders/page.js")) },
      { says: "a running order there opens its own page, where it is cancelled", check: "vitest:__tests__/MyOrdersPage.test.jsx::1 running order: one «פעילות» row with its tag and its pickup day, opening its status page; no «קודמות»" },
    ],
  },
  "help.cancel.order_guest_title": { sha: "c1f5338dfc81", noClaim: "a row's title; the line under it carries the claims" },
  "help.cancel.order_guest_where": {
    sha: "62ecaf327586",
    claims: [
      { says: "after sending, the order's own page opens", check: "vitest:__tests__/OrderSheet.test.jsx::sends the request and lands on the status page with its token in the hash" },
      { says: "the buyer can cancel on that page", check: "vitest:__tests__/OrderStatusPage.test.jsx::cancel asks first, then sends the token and shows the new state" },
      { says: "the WhatsApp of the approval carries the link to it", check: "pytest:tests/test_meh3296_order_notifications.py::test_a_due_message_is_sent_once_with_the_buyer_link_in_the_fragment" },
    ],
  },
  "help.cancel.registration_where": {
    sha: "4aa8252e0e7a",
    claims: [
      { says: "the confirmation email carries the link that cancels", check: "pytest:tests/test_meh2763_registrations.py::TestEventSignup::test_signup_is_stored_and_both_emails_queued" },
    ],
  },
  "help.cancel.group_buy_where": {
    sha: "0291d8d8cd2f",
    claims: [
      { says: "the group's page has the cancel button, which asks first", check: "vitest:__tests__/GroupBuyCancelModal.test.jsx::opens a dialog on cancel and does not DELETE until confirmed" },
    ],
  },
  "help.cancel.rescue_where": {
    sha: "de967eab5095",
    claims: [
      { says: "the reservation email carries the cancel button", check: "pytest:tests/test_rescue.py::TestReserveEmail::test_a_reservation_emails_the_buyer_their_code_price_and_cutoff" },
      { says: "the bag's page offers it until the cutoff", check: "vitest:__tests__/RescueBuyerFlow.test.jsx::before the cutoff a reserved bag can still be cancelled" },
    ],
  },
  "help.cancel.press": { sha: "e563c52f28ae", noClaim: "the verb before a button's own name, which the page reads from the screen that has the button" },
  "help.order_problem.lead": {
    sha: "0dcdf8d9a908",
    claims: [
      { says: "the order page has a button that writes to the business, with the order in the message", check: "vitest:__tests__/OrderProblemHelp.test.jsx::WhatsApp: the button is there at once, with the order in the message" },
    ],
  },
  "help.order_problem.then_us": {
    sha: "37258c3b229d",
    claims: [
      { says: "the contact form takes a problem with an order", check: "vitest:__tests__/HelpPage.test.jsx::an order that went wrong: one tap to «ההזמנות שלי», and the way without an account" },
    ],
  },
  "help.order_problem.guest_short": {
    sha: "e6291b416ecb",
    claims: [
      { says: "the buyer's WhatsApp carries the link to the order once the business answered", check: "pytest:tests/test_meh3296_order_notifications.py::test_a_due_message_is_sent_once_with_the_buyer_link_in_the_fragment" },
    ],
  },
};
