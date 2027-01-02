/**
 * Module:   site-claims, the texts about signing in and delivery fees
 * Purpose:  The strings that took the names «כניסה» and «דמי משלוח» on
 *           31/12/2026 (MEH-3080), each with the code that backs it.
 * Touches:  nothing; read by ledger.js.
 * Does NOT: check the names themselves (tests/test_meh3080_replaced_wording.py).
 * Related:  scripts/checks/concepts.tsv
 * History:  MEH-3080 (creation).
 */
export const SIGN_IN_CLAIMS = {
  "guides.delivery_days.body.s12.i2": {
    sha: "4a3c7a4e3a98",
    claims: [
      { says: "an area has its days, a minimum and a fee", check: "pytest:tests/test_meh3484_delivery_zones.py::test_a_zone_gives_its_cities_its_days_minimum_fee_and_threshold" },
    ],
  },
  "guides.delivery_days.body.s18.i1": {
    sha: "8aeee83fda5c",
    claims: [
      { says: "the point is asked first, then its times", check: "vitest:__tests__/OrderSheetPlace.test.jsx::asks for the point first, and shows no time until one is picked" },
      { says: "a city shows the fee of its area", check: "pytest:tests/test_meh3484_delivery_zones.py::test_the_public_page_shows_each_citys_days_zone_and_threshold" },
    ],
  },
  "mcp_docs.meta_description": {
    sha: "de4ce053e296",
    claims: [
      { says: "the public connection only reads", check: "pytest:tests/test_meh2109_mcp_server.py::test_tools_list_names_exactly_the_read_only_tools" },
      { says: "it answers without an account or a key", check: "pytest:tests/test_meh2109_mcp_server.py::test_search_returns_approved_business_with_its_page_url" },
      { says: "an order from the account", check: "pytest:tests/test_meh2109_customer_order_tools.py::test_preview_sends_nothing_and_confirm_sends_one_order" },
      { says: "the owner connects and reaches her own business", check: "pytest:tests/test_owner_mcp_oauth.py::test_owner_connects_and_reads_her_own_business" },
    ],
  },
  "mcp_docs.sections.connect.sign_in": {
    sha: "e97feaa812bf",
    claims: [
      { says: "a private connection needs a sign-in", check: "pytest:tests/test_owner_mcp_oauth.py::test_approve_needs_a_signed_in_owner" },
      { says: "the owner connects and reaches her own business", check: "pytest:tests/test_owner_mcp_oauth.py::test_owner_connects_and_reads_her_own_business" },
    ],
  },
  "mcp_docs.sections.data.body": {
    sha: "f14fc7ac4db9",
    claims: [
      { says: "the public connection only reads", check: "pytest:tests/test_meh2109_mcp_server.py::test_tools_list_names_exactly_the_read_only_tools" },
      { says: "it answers without an account or a key", check: "pytest:tests/test_meh2109_mcp_server.py::test_search_returns_approved_business_with_its_page_url" },
      { says: "a private connection needs a sign-in", check: "pytest:tests/test_owner_mcp_oauth.py::test_approve_needs_a_signed_in_owner" },
      { says: "only an approved business is shown", check: "pytest:tests/test_meh2109_mcp_server.py::test_search_never_returns_a_pending_or_test_business" },
    ],
  },
  "mcp_docs.sections.examples.no_login": {
    sha: "f25574228e77",
    claims: [
      { says: "it answers without an account or a key", check: "pytest:tests/test_meh2109_mcp_server.py::test_search_returns_approved_business_with_its_page_url" },
    ],
  },
  "mcp_docs.sections.technical.body": {
    sha: "ed0e4d994a66",
    claims: [
      { says: "it answers without an account or a key", check: "pytest:tests/test_meh2109_mcp_server.py::test_search_returns_approved_business_with_its_page_url" },
      { says: "one POST address, as Streamable HTTP asks", check: "pytest:tests/test_meh2109_mcp_server.py::test_get_answers_405_with_allow_post" },
    ],
  },
  "seo.login.description": {
    sha: "77718110fdbb",
    claims: [
      { says: "the page signs in to the account", check: "vitest:__tests__/LoginLandsOwnerInDashboard.test.jsx::a business owner lands in the dashboard" },
    ],
  },
  "seo.login.og_description": {
    sha: "e23ff995e644",
    claims: [
      { says: "signing in shows the saved favorites", check: "vitest:__tests__/LoginReasonFavorites.test.jsx::says what signing in shows (guests can open /favorites since MEH-4785)" },
    ],
  },
  "seo.reset_password.og_description": {
    sha: "d5de37a87eac",
    claims: [
      { says: "a new password is saved, then the sign-in page opens", check: "vitest:__tests__/ResetPasswordClient.test.jsx::POSTs token + new_password, swaps to the success card, then redirects after 2 s" },
    ],
  },
};
