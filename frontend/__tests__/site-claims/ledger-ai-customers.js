/**
 * Module:   site-claims ledger, the customer assistant
 * Purpose:  Claims of the «for customers» section of the AI-connect page.
 * Touches:  nothing; read by ledger.js.
 * Does NOT: cover the rest of mcp_docs (still in unbacked.txt).
 * Related:  frontend/__tests__/site-claims/ledger.js · docs/MCP.md «The customer server»
 * History:  MEH-2109 (sign-ups and surprise bags through an assistant).
 */
import { CONNECTORS_SCREEN, PREFILL_LINK } from "@/lib/ai-assistants";

const SIGNUPS = "pytest:tests/test_meh2109_customer_signups.py";
const ORDERS = "pytest:tests/test_meh2109_customer_order_tools.py";

export const AI_CUSTOMER_CLAIMS = {
  "mcp_docs.sections.business.title": {
    sha: "17572195c8c5",
    claims: [
      { says: "assistants connect to the business account", check: "pytest:tests/test_owner_mcp_oauth.py::test_registration_accepts_claude_and_chatgpt_redirects" },
      { says: "the shop is managed from there", check: "pytest:tests/test_owner_mcp_page_writes.py::test_price_and_allergen_change_previews_then_saves" },
    ],
  },
  "mcp_docs.sections.customers.title": {
    sha: "1403b45f367e",
    noClaim: "a heading; the body under it carries the claims",
  },
  "mcp_docs.sections.customers.body": {
    sha: "da8e2ad95688",
    claims: [
      { says: "an order is sent to a business that takes orders, a draft takes none", check: "pytest:tests/test_meh2312_drafts_not_orderable.py::test_a_draft_is_not_on_the_order_menu" },
      { says: "ordering from the chat", check: `${ORDERS}::test_preview_sends_nothing_and_confirm_sends_one_order` },
      { says: "her orders and their state can be read", check: `${ORDERS}::test_list_shows_only_her_orders_and_no_phone` },
      { says: "an order can be cancelled", check: `${ORDERS}::test_cancel_previews_then_cancels` },
      { says: "a proposed change can be accepted", check: `${ORDERS}::test_accept_a_proposed_change` },
      { says: "signing up to an event", check: `${SIGNUPS}::test_an_event_is_previewed_then_booked_once` },
      { says: "signing up to a workshop", check: `${SIGNUPS}::test_a_workshop_with_dates_asks_which_one_then_books_it` },
      { says: "reserving a surprise bag", check: `${SIGNUPS}::test_a_bag_is_previewed_then_reserved_once` },
      { says: "a sign-up is cancelled by the link in the email", check: "pytest:tests/test_meh2763_registrations.py::TestCancel::test_cancel_frees_the_spot_and_tells_the_owner_once" },
      { says: "a bag reservation is cancelled on the site", check: "pytest:tests/test_rescue.py::TestBuyerCancel::test_free_cancel_before_the_cutoff_gives_the_bag_back" },
    ],
  },
  "mcp_docs.sections.customers.confirm": {
    sha: "fedefdf5185f",
    claims: [
      { says: "a sign-up is not made without the preview's token", check: `${SIGNUPS}::test_confirm_without_the_preview_token_books_nothing` },
      { says: "an order is not sent without it", check: `${ORDERS}::test_confirm_without_a_token_is_refused` },
      { says: "nor a bag with a wrong one", check: `${SIGNUPS}::test_a_bag_with_the_wrong_token_is_not_reserved` },
    ],
  },
  "mcp_docs.sections.customers.phone": {
    sha: "07400465d657",
    claims: [
      { says: "an order needs a verified phone", check: `${ORDERS}::test_an_unverified_phone_is_sent_to_the_site` },
      { says: "a sign-up needs the account's details", check: `${SIGNUPS}::test_an_account_missing_a_detail_is_sent_to_the_site` },
      { says: "a bag needs only a verified email", check: `${SIGNUPS}::test_a_bag_needs_only_a_verified_email` },
      { says: "an older connection is told to reconnect", check: `${SIGNUPS}::test_a_connection_without_the_scope_is_told_to_reconnect` },
    ],
  },
  // The clicks inside Claude and ChatGPT are theirs, so no code of ours holds
  // them: read on 29/12/2026 in claude.com/docs/connectors/custom/add-unlisted,
  // and help.openai.com article 12584461 (read for us in another session).
  "mcp_docs.sections.connect.item_claude": {
    sha: "0fdd88459485",
    claims: [{ says: "the page that opens is Claude's Customize > Connectors", check: () => CONNECTORS_SCREEN.Claude === "https://claude.ai/customize/connectors" }],
  },
  "mcp_docs.sections.connect.item_chatgpt_settings": {
    sha: "97b7148ce525",
    noClaim: "says where ChatGPT offers this and on which accounts (OpenAI help 12584461: Pro connects for reading only, write actions are for Business and Enterprise/Edu); nothing our code decides",
  },
  "mcp_docs.sections.connect.item_chatgpt": {
    sha: "cc53133a37af",
    claims: [{ says: "the page that opens is ChatGPT's Plugins", check: () => CONNECTORS_SCREEN.ChatGPT === "https://chatgpt.com/plugins" }],
  },
  "mcp_docs.install.add": { sha: "9c55f2f4881a", noClaim: "the button's name; what it opens is checked under item_claude_prefill" },
  "mcp_docs.sections.connect.item_claude_prefill": {
    sha: "7e1b04a81f98",
    claims: [
      { says: "the link opens Claude's add window with the name and the address in it", check: () => PREFILL_LINK.Claude("https://a.example/mcp", "מהמקור") === `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent("מהמקור")}&connectorUrl=${encodeURIComponent("https://a.example/mcp")}` },
      { says: "the button carries that link for the picked goal", check: "vitest:__tests__/McpGuide.test.jsx::an assistant with a prefilled link: its button carries the address, and the address still shows under it, once" },
    ],
  },
  "mcp_docs.sections.connect.item_claude_fallback": {
    sha: "c07322860f1e",
    claims: [
      { says: "the address is under the button, to copy", check: "vitest:__tests__/McpGuide.test.jsx::an assistant with a prefilled link: its button carries the address, and the address still shows under it, once" },
    ],
  },
};
