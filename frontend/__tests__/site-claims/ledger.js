/**
 * Module:   site-claims ledger
 * Purpose:  Every string that tells a visitor what the site does is backed
 *           here, claim by claim, by code that runs: an inline check against a
 *           real module, or a named vitest / pytest that CI runs. Sapir 14/12:
 *           «תוודא שכל התשובות נאכפות בקוד … בלי שאני אצטרך להגיד לך».
 * Touches:  nothing; read by __tests__/SiteClaimsEnforced.test.js.
 * Does NOT: judge whether a sentence is well written (the cold read does, rule
 *           5a); cover answers still listed in unbacked.txt (a ratchet that
 *           only shrinks).
 * Related:  ./ledger-guides.js (the guides and /about/for-businesses) · ./helpers.js ·
 *           frontend/__tests__/SiteClaimsEnforced.test.js ·
 *           frontend/__tests__/site-claims/unbacked.txt · .claude/rules/testing.md
 *           «An answer that says what the site does is backed by code».
 * History:  MEH-4406 (creation, the shopper FAQ on /about).
 *
 * Shape: key (the he.json path of the answer) → { sha, claims }.
 *   sha    — first 12 hex of sha256 of the Hebrew answer. When the answer
 *            changes, the test fails until its claims are read again and the
 *            sha is updated, so a new sentence cannot slip in unbacked.
 *   noClaim — instead of claims, for a heading or a question: why there is
 *            nothing to check.
 *   claims — [{ says, check }]. `check` is a function (throws or returns
 *            false when the code no longer does it) or a string
 *            "vitest:<path from frontend/>::<it name>" /
 *            "pytest:<path from repo root>::<def name>" (or
 *            "…::<Class>::<method>") naming a test CI runs.
 */
import { CONTACT_METHODS, contactHref } from "@/lib/contact-method";
import { PAYMENT_METHODS, paymentAnswer } from "@/lib/payment-info";
import { fulfilmentsOffered } from "@/lib/order-sheet";
import { customerHelp } from "@/lib/help-topics";
import { LOW_STOCK_AT } from "@/lib/daily-stock";
import { ORDER_STYLES } from "@/lib/order-style";
import { submissionMissingItems } from "@/lib/submission-gate";
import { currentPriceList, pricingCopyValues } from "@/lib/pricing";
import { sortValuesFor } from "@/lib/producers-sort";
import { numberFormat } from "@/lib/intl-cache";
import { QUESTIONS as PRESENCE_QUESTIONS, CATEGORY_MAX as PRESENCE_CATEGORY_MAX } from "@/lib/presence-check";
import serverConstants from "@/lib/server-constants.json";
import he from "@/messages/he.json";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { FRONTEND, REPO, hasFeature, SAMPLE, slot, sourceFilesWith } from "./helpers";
import { AI_CUSTOMER_CLAIMS } from "./ledger-ai-customers";
import { CANCEL_CLAIMS } from "./ledger-cancel";
import { COMPARE_CLAIMS } from "./ledger-compare";
import { FEATURE_CLAIMS } from "./ledger-features";
import { GUIDE_CLAIMS } from "./ledger-guides";
import { JOIN_TYPES_CLAIMS } from "./ledger-join-types";
import { JOIN_WORKSHOPS_CLAIMS } from "./ledger-join-workshops";
import { LIST_PAGE_CLAIMS } from "./ledger-list-pages";
import { ORDER_AND_PRICE_CLAIMS } from "./ledger-orders-pricing";
import { PROCESS_CLAIMS } from "./ledger-process";
import { BUSINESS_WORD_CLAIMS } from "./ledger-business-word";
import { SIGN_IN_CLAIMS } from "./ledger-sign-in";
import { VERIFIED_BADGE_CLAIMS } from "./ledger-verified-badge";
import { WHATS_ON_FAQ_CLAIMS } from "./ledger-whats-on-faq";

const CARD_FIELD = /autocomplete=["'{]+cc-|card[-_]?number|\bcvv\b/i;

export const SITE_CLAIMS = {
  ...WHATS_ON_FAQ_CLAIMS,
  "rescue.faq.items.buy.a": {
    sha: "d5c5c6c14eeb",
    claims: [
      { says: "reserving on the site gives a code", check: "pytest:tests/test_rescue.py::TestReserve::test_happy_path_returns_a_four_digit_code_and_decrements_stock" },
      { says: "the buyer gets the code and the pickup hours", check: "pytest:tests/test_rescue.py::TestReserveEmail::test_a_reservation_emails_the_buyer_their_code_price_and_cutoff" },
    ],
  },
  ...AI_CUSTOMER_CLAIMS,
  ...COMPARE_CLAIMS,
  ...FEATURE_CLAIMS,
  ...ORDER_AND_PRICE_CLAIMS,
  "mcp_docs.heading": { sha: "3222a4935088", noClaim: "the page's title; the goals and connect steps under it say what can be done" },
  "mcp_docs.sections.tools.item_get_site_info": { sha: "d0ce81b71b9a", claims: [{ says: "answers how the site works, the prices and the guides", check: "pytest:tests/test_meh4821_site_info_tool.py::test_the_prompt_and_the_tool_say_the_same" }, { says: "reads every guide", check: "pytest:tests/test_meh4821_site_info_tool.py::test_every_guide_offered_can_be_read" }] },
  "mcp_docs.sections.connect.item_antigravity": { sha: "7c79ce26071d", noClaim: "Antigravity's own menu names; the sign-in itself is tests/test_meh2109_more_assistants.py" },
  "mcp_docs.sections.connect.item_antigravity_auth": { sha: "870c1c5a5e9a", noClaim: "Antigravity's own menu names; the sign-in itself is tests/test_meh2109_more_assistants.py" },
  "help.order_problem.title": { sha: "3ab087bb9c14", noClaim: "a question; the line under it carries the claims" },
  "help.order_problem.body": {
    sha: "816c24661082",
    claims: [
      { says: "\"ההזמנות שלי\" is a page of the site", check: () => he.my_orders.title === "ההזמנות שלי" && existsSync(path.join(FRONTEND, "app/[locale]/my-orders/page.js")) },
    ],
  },
  "help.order_problem.guest": {
    sha: "97f3ba404bd8",
    claims: [
      { says: "the buyer's WhatsApp carries the link to the order", check: "pytest:tests/test_meh3296_order_notifications.py::test_a_due_message_is_sent_once_with_the_buyer_link_in_the_fragment" },
      { says: "\"כתבו לנו\" is the contact page", check: () => existsSync(path.join(FRONTEND, "app/[locale]/contact/page.js")) },
    ],
  },
  "help.order_problem.words": { sha: "530d765446f0", noClaim: "extra search words, not shown on the page" },
  "directory.not_a_party.named": {
    sha: "90e9c8f8614a",
    claims: [
      { says: "the form names the business the deal is with", check: "vitest:__tests__/RegistrationCta.test.jsx::names the business when the page passes it" },
      { says: "the customer pays the business, not Mehamakor", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
    ],
  },
  "directory.not_a_party.unnamed": {
    sha: "d9ff46ec27c3",
    claims: [{ says: "the customer pays the business, not Mehamakor", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" }],
  },
  "shopper_faq.items.how.a": {
    sha: "a9614d079f06",
    claims: [
      { says: "\"קרוב אליי\" is a search control", check: () => he.home.location.near_me === "קרוב אליי" },
      { says: "a city you want delivery to is a filter", check: () => he.home.location.city === "בחירת עיר" && he.home.location.fulfillment_delivery === "משלוח" },
      { says: "some businesses take orders on the page, a draft never does", check: "pytest:tests/test_meh2312_drafts_not_orderable.py::test_a_draft_is_not_on_the_order_menu" },
      {
        says: "the others have a button for the channel they chose: WhatsApp, phone, email, Instagram, Facebook, website",
        check: () =>
          ["whatsapp", "phone", "email", "instagram", "facebook", "website"].every(
            (k) => CONTACT_METHODS.some((c) => c.key === k) && Boolean(contactHref(k, SAMPLE)),
          ),
      },
    ],
  },
  "shopper_faq.items.pay.a": {
    sha: "0542886c6fc3",
    claims: [
      { says: "an order is never marked paid on the site", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
      { says: "Bit, PayBox, bank transfer and cash are payment methods a business can list", check: () => ["bit", "paybox", "bank_transfer", "cash"].every((m) => PAYMENT_METHODS.includes(m)) },
      {
        says: "the page shows how to pay only when the business wrote it",
        check: () => paymentAnswer({}) === null && paymentAnswer({ methods: ["bit"] })?.methods?.[0] === "bit",
      },
    ],
  },
  "shopper_faq.items.payment_request.q": { sha: "eb9d2b1799a8", noClaim: "a question; its answer carries the claims" },
  "shopper_faq.items.payment_request.a": {
    sha: "ba8627d15685",
    claims: [
      { says: "a buyer pays the business: an order is never marked paid on the site", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
      { says: "no form on the site asks for a card number", check: () => CARD_FIELD.test('autoComplete="cc-number"') && CARD_FIELD.test('name="cardNumber"') && sourceFilesWith(CARD_FIELD).length === 0 },
      { says: "a business page has a way to contact it", check: () => CONTACT_METHODS.some((c) => Boolean(contactHref(c.key, SAMPLE))) },
      { says: "\"ספרו גם לנו\" leads to the contact page", check: () => customerHelp()[0].topics.find((x) => x.id === "shoppers.payment_request").link.href === "/contact" && existsSync(path.join(FRONTEND, "app/[locale]/contact/page.js")) },
    ],
  },
  "help.words.shoppers.payment_request": { sha: "2dfe74fa2c5c", noClaim: "extra search words, not shown on the page" },
  "shopper_faq.items.refund.q": { sha: "f474e9b6725f", noClaim: "a question; its answer carries the claims" },
  "shopper_faq.items.refund.a": {
    sha: "cb6ea02614e1",
    claims: [
      { says: "the payment goes to the business: an order is never marked paid on the site", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
      { says: "the terms say the same: the refund is the business's responsibility", check: () => he.terms.sections.orders.p7.includes("ההחזר הוא באחריותו") },
      { says: "no form on the site asks for a card number", check: () => sourceFilesWith(CARD_FIELD).length === 0 },
    ],
  },
  "help.words.business.who_can_join": { sha: "8eceb3d96cb5", noClaim: "extra search words, not shown on the page" },
  "help.words.shoppers.refund": { sha: "faec612e0a83", noClaim: "extra search words, not shown on the page" },
  "shopper_faq.items.pickup.a": {
    sha: "47d0384739db",
    claims: [
      { says: "the page shows pickup only when the business set it", check: "vitest:__tests__/BusinessInfo.test.jsx::delivery and pickup each have a row only when the business set them" },
      { says: "a pickup-only business shows no delivery line", check: "vitest:__tests__/BusinessInfo.test.jsx::delivery and pickup each have a row only when the business set them" },
      {
        says: "an order offers only the ways the business offers",
        check: () =>
          JSON.stringify(fulfilmentsOffered({ slots: [slot("pickup")] }, false)) === '["pickup"]' &&
          JSON.stringify(fulfilmentsOffered({ slots: [slot("delivery"), slot("pickup")] }, false)) === '["pickup","delivery"]',
      },
    ],
  },
  "shopper_faq.items.who.a": {
    sha: "e180e5d79eff",
    claims: [
      { says: "a business is public only after approval", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "the \"מאומת\" badge drops when the recorded licence expiry has passed", check: "pytest:tests/test_meh2520_verification_honesty.py::test_lapsed_licence_drops_the_verified_badge" },
    ],
  },
  "shopper_faq.items.order.q": { sha: "966cbec17e62", noClaim: "a question; its answer carries the claims" },
  "shopper_faq.items.order.a": {
    sha: "64005e814f8f",
    claims: [
      { says: "the order changes every day and every business is sometimes near the top", check: "pytest:tests/test_producers_sort.py::TestDailyOrder::test_every_business_reaches_the_top_half" },
      { says: "within a day the order holds still, also across pages", check: "pytest:tests/test_producers_sort.py::TestDailyOrder::test_same_order_all_day_and_across_pages" },
      {
        says: "nobody pays for a place: no sort the API accepts knows about money",
        check: () => ["daily", "newest", "rating", "distance"].join() === sortValuesFor(true, true).join(),
      },
    ],
  },
  "shopper_faq.items.sold_out.a": {
    sha: "ccc1760ee841",
    claims: [
      { says: "\"נשארו\" shows only when few are left", check: () => LOW_STOCK_AT >= 1 && LOW_STOCK_AT <= 5 },
      { says: "many left: no line", check: "vitest:__tests__/DailyStock.test.jsx::many left: no line yet" },
      { says: "\"לעדכן אותי\" needs a signed-in account", check: "pytest:tests/test_meh4000_restock_requests.py::test_signed_out_is_401" },
      { says: "an email goes out when it is back", check: "pytest:tests/test_meh4000_restock_requests.py::test_back_in_stock_sends_one_email_each_and_only_once" },
    ],
  },
  "shopper_faq.items.my_area.a": {
    sha: "b8c21bc9e710",
    claims: [
      { says: "a city you want delivery to is a filter", check: () => he.home.location.city === "בחירת עיר" && he.home.location.fulfillment_delivery === "משלוח" },
      { says: "with none near you, the map shows the nearest ones", check: "vitest:__tests__/MapBottomSheetEmptyStates.test.jsx::near-me-empty renders a persistent notice above the rows" },
      { says: "some businesses deliver, and the page says where", check: "vitest:__tests__/DeliveryBlock.test.jsx::MEH-1305 A: 2+ distinct days group under day headers" },
      { says: "\"המליצו על בית עסק\" is in the footer of /about", check: "vitest:__tests__/FooterNavGroups.test.jsx::groups the links: 'גלו' (what to find) · 'עלינו' (who we are) · 'לבתי עסק'" },
    ],
  },
  "shopper_faq.items.how.q": { sha: "4c1c8a25edbe", noClaim: "a question; its answer carries the claims" },
  "about.img.duo_credit": {
    sha: "b04682686c67",
    claims: [
      { says: "the two duo photos are Meshek 24's and Meshek Dvir's, each linked to its page", check: "vitest:__tests__/AboutDuoBusinessPhotos.test.jsx::the duo shows business uploads, each credited with a link to its page" },
    ],
  },
  "about.img.duo_front_alt": { sha: "e897d6288aee", noClaim: "an image alt: describes the photo, says nothing about what the site does" },
  "about.img.duo_rear_alt": { sha: "b4f0594ee7be", noClaim: "an image alt: describes the photo, says nothing about what the site does" },
  "shopper_faq.items.my_area.q": { sha: "7fb4bad1cdf0", noClaim: "a question; its answer carries the claims" },
  "shopper_faq.items.pay.q": { sha: "3d3dc5b057e9", noClaim: "a question; its answer carries the claims" },
  "shopper_faq.items.pickup.q": { sha: "5bb0024ff734", noClaim: "a question; its answer carries the claims" },
  "shopper_faq.items.sold_out.q": { sha: "e8b76911c4f8", noClaim: "a question; its answer carries the claims" },
  "shopper_faq.items.who.q": { sha: "5bce8173e8fa", noClaim: "a question; its answer carries the claims" },

  // ── MEH-4406 follow-up: the strings staging added or changed (merge of 15/12) ──

  "home.open_cart.text": {
    sha: "7840e5a2a724",
    claims: [{ says: "the row names the business whose cart was changed last", check: "vitest:__tests__/HomeOpenCart.test.jsx::many carts: only the one changed last" }],
  },
  "home.location.choose_locality_short": { sha: "db8e3d1d897e", noClaim: "a button, the short form for narrow phones; Header.test.jsx reads it" },
  "home.producers.more_heading": { sha: "423d796251db", noClaim: "a heading over the cards that follow the seasonal row" },
  "home.seasonal.all_link": {
    sha: "681ac0a1fe3d",
    claims: [
      { says: "\"מה בעונה עכשיו\" is a page of its own", check: () => he.nav.footer.season === "מה בעונה עכשיו" && existsSync(path.join(FRONTEND, "app/[locale]/producers/season/page.js")) },
      { says: "the page lists the businesses in season", check: "vitest:__tests__/SeasonHubPage.test.jsx::draws one card per business in season, and says how many are left out" },
    ],
  },

  // /join, the hero's second link (MEH-4590, Sapir 22/12)
  "join.import_link": {
    sha: "328aaa612f51",
    claims: [
      { says: "the sign-up reads a website and a menu", check: "vitest:__tests__/SignupImportOpener.test.jsx::sits after the menu and before the draft request, and the form is the last way" },
    ],
  },

  // /join, the questions
  "join.compare.more_rows": { sha: "4504a00ad2c1", noClaim: "a button; its number is counted from the rows it opens" },
  "join.faq.q_orders": { sha: "9efe435c7915", noClaim: "a question; its answer carries the claims" },
  "join.faq.a_orders": {
    sha: "5c03fa0af656",
    claims: [
      { says: "customers contact the business directly, on WhatsApp, phone or the channel it chose", check: () => ["whatsapp", "phone", "email", "instagram", "facebook", "website"].every((k) => Boolean(contactHref(k, SAMPLE))) },
      { says: "or order through the site, priced by the server", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_guest_sends_an_order_priced_by_the_server" },
      { says: "the business decides: an order is approved by itself, or waits for it", check: () => ORDER_STYLES.hours.auto_confirm === true && ORDER_STYLES.coordinated.auto_confirm === false },
      { says: "an order approved by itself fills a time only up to the cap the business set", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_auto_confirm_fills_a_slot_up_to_the_cap_and_no_further" },
      { says: "the customer pays the business directly: the site never marks an order paid", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
    ],
  },
  "join.faq.q_leave": { sha: "666ca3ab5cbb", noClaim: "a question; its answer carries the claims" },
  "join.faq.a_leave": {
    sha: "c499ac721c7f",
    claims: [
      // «בלי שאלות» is how we answer such a message; no code holds it (reported).
      { says: "we remove a business on request: the admin deletes it", check: "pytest:tests/test_admin_delete_producer.py::test_admin_delete_self_registered_producer_unlinks_fk" },
      { says: "the contact is the business's own channel, not one the site holds", check: () => CONTACT_METHODS.length > 0 && contactHref("phone", SAMPLE)?.startsWith("tel:") },
      { says: "the business keeps its customers: one row per phone in its own list", check: "pytest:tests/test_meh3561_order_customers.py::test_one_row_per_phone_latest_name_count_and_date" },
    ],
  },
  "join.benefits.found_pain": { sha: "9fb224ebb4b4", noClaim: "a question to the reader about her own business; nothing the site does" },
  "join.benefits.direct_pain": { sha: "f0f6ec6abe77", noClaim: "a question to the reader about her own business; nothing the site does" },
  "join.benefits.one_place_pain": { sha: "4290bd12e16a", noClaim: "a question to the reader about her own business; nothing the site does" },
  "join.benefits.one_place_text": {
    sha: "31f01b5cf892",
    claims: [
      { says: "an order the business took by phone or WhatsApp can be typed into the same list", check: "vitest:__tests__/ManualOrder.test.jsx::opens the list that holds the order just added" },
      { says: "orders that come through Mehamakor are one list of cards, with their sum and delivery", check: "vitest:__tests__/ProductOrdersDashboard.test.jsx::the card reads the business's facts: total with delivery, alcohol note, phone link" },
      { says: "delivery areas and reviews are tools of the same dashboard", check: () => hasFeature("delivery_areas", "review_request") },
      { says: "the owner answers reviews from her account", check: "pytest:tests/test_reviews.py::test_owner_can_reply" },
      { says: "delivery areas are saved by the owner", check: "pytest:tests/test_meh1772_delivery_area_fee.py::test_owner_put_rows_persist_per_area_fee" },
      { says: "in the launch period everything is free: nothing is billed", check: () => currentPriceList().phase === "launch" },
      { says: "billing stays off in the code", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "join.closing.question": { sha: "e13fde6fc887", noClaim: "a heading that invites a question" },
  "join.draft.body": {
    sha: "4c6764ee9d3c",
    claims: [
      { says: "we build a draft of the page with the products", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
      { says: "the business gets a personal link to the draft", check: "pytest:tests/test_meh3896_share_links.py::test_admin_claim_link_is_short_and_on_the_c_path" },
      { says: "the link shows the draft before anything is sent", check: "vitest:__tests__/ClaimPage.test.jsx::shows the draft's public fields and the explainer" },
      { says: "after claiming it she edits it in her own dashboard", check: "pytest:tests/test_producer_claim.py::TestClaim::test_owner_can_open_her_dashboard_after_claiming" },
      { says: "the page does not go up without her approval: the draft is 404 to the public", check: "pytest:tests/test_producer_draft_preview.py::test_the_draft_stays_404_on_the_public_route" },
      { says: "and publishing it for her needs her recorded consent", check: "pytest:tests/test_producer_draft_preview.py::test_publish_refused_without_the_consent_box" },
    ],
  },
  "join.features.panel_hint": {
    sha: "95e2b395a69e",
    claims: [
      { says: "the selected card says its tools are below", check: "vitest:__tests__/JoinFeatures.test.jsx::the selected card says the tools are below; the others count their tools" },
      { says: "a tap brings that group's panel into view", check: "vitest:__tests__/JoinFeatures.test.jsx::a tap centres the tapped card in the shelf, then brings the panel into view" },
    ],
  },
  "join.features.shelf_aria": { sha: "2de76209b060", noClaim: "the accessible name of the row of group cards" },
  "join.how.step2_text": {
    sha: "38d95b7afade",
    claims: [
      { says: "a photo, an offering, the phone and the email are asked for before review", check: () => ["image", "product", "phone_verified", "email_verified"].every((item) => submissionMissingItems({}).includes(item)) },
      { says: "how customers receive the goods is asked for before review", check: () => submissionMissingItems({}).includes("receiving") },
      { says: "the server's review gate asks the same", check: "pytest:tests/test_meh4467_receiving_gate.py::test_the_submit_gate_names_it_once" },
      { says: "a workshop counts where a product is asked for", check: "pytest:tests/test_meh4423_workshop_host_gate.py::test_submit_passes_for_a_workshop_only_host" },
      { says: "the button is called \"שליחה לבדיקה\"", check: () => he.dashboard.producer.draft.submit_cta === "שליחה לבדיקה" },
    ],
  },
  "join.how.step3_title": {
    sha: "4d6bfcc44450",
    claims: [
      { says: "a page waiting for review is not on the site", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "an admin approves it, and then it is public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
    ],
  },
  "join.meta_line": {
    sha: "7309bf23a276",
    claims: [
      // «כ־3 דקות» and «בדרך כלל» are estimates; no code holds them (reported).
      { says: "the page itself is free: it is never a paid tool", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "the 3 business days are counted from the submission for review", check: "pytest:tests/test_submission_confirmation_email.py::test_body_carries_every_approved_line_and_both_interpolations" },
      { says: "the admin queue turns red at 3 business days waiting", check: "vitest:__tests__/QueueSlaSummary.test.jsx::3 and above are red" },
    ],
  },
  "join.sticky_line": {
    sha: "af613c7f4b73",
    claims: [
      // «כ־3 דקות» and «בדרך כלל» are estimates, as in join.meta_line.
      { says: "the 3 business days are counted from the submission for review", check: "pytest:tests/test_submission_confirmation_email.py::test_body_carries_every_approved_line_and_both_interpolations" },
      { says: "the admin queue turns red at 3 business days waiting", check: "vitest:__tests__/QueueSlaSummary.test.jsx::3 and above are red" },
    ],
  },
  "join.prepare.item_license": {
    sha: "a95c52c1daef",
    claims: [
      { says: "without a licence the page goes up, without \"מאומת\"", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
      { says: "with one it is checked and the badge is granted", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_stamps_verified_at_and_doc_type" },
      { says: "the dashboard sends a business with no licence to add it later", check: "vitest:__tests__/LicenseRecommendedChipAndLink.test.jsx::licence missing → the licence section" },
    ],
  },

  // MEH-4785: a guest's saves stay in the browser, so only account saves are counted.
  // /about (shoppers)
  // Reported 15/12: «מקום הכנה נקי, אחסון נכון, ועמידה ברגולציה» is what we
  // ask of a business; no code checks a kitchen.
  "about.consumer.values.safety.body": { sha: "414b21346212", noClaim: "what we look for in a business; the badge rule is values.licence" },
  "about.consumer.values.licence": {
    sha: "ad4c411e9c8c",
    claims: [
      { says: "some categories need a production licence", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_with_license_succeeds" },
      { says: "a licence or an exemption, once checked, grants \"מאומת\"", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
      { says: "a business that showed none appears without the badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
    ],
  },
  "about.consumer.values.not_for_sale": {
    sha: "f87bbadb8679",
    claims: [
      { says: "the list is ordered by date, not by badges", check: "pytest:tests/test_producer_listing_stable_order.py::TestVisibleOrderUnchanged::test_visible_order_unchanged" },
      { says: "no badge has a price", check: () => !/badge|verified|recommend/i.test(JSON.stringify(currentPriceList())) },
    ],
  },
  "about.consumer.values.intro": {
    sha: "575e26fa547a",
    claims: [
      { says: "every business is approved by us before it shows", check: "pytest:tests/_test_api__p03.py::TestProducers::test_list_producers_returns_only_approved" },
    ],
  },
  "about.consumer.values.proximity.body": { sha: "60299ad55dc6", noClaim: "what we prefer when choosing; the site promises no distance" },
  "about.consumer.story.full": { sha: "f8d73c7a666f", noClaim: "the label of the closed row that holds the rest of the story" },
  "about.consumer.logo.heading": { sha: "04ffa9768b62", noClaim: "a question; the row under it answers" },
  "about.consumer.contact.heading": { sha: "83ddc3921328", noClaim: "a question; the links under it answer" },
  "about.consumer.contact.submit": { sha: "78960b379c9c", noClaim: "a button's name: says what pressing it sends, not what the site does" },

  // /join, the questions
  "join.compare.more_rows": { sha: "4504a00ad2c1", noClaim: "a button; its number is counted from the rows it opens" },
  // the business-features list
  // MEH-4467 «מי משגיח»
  "kashrut.supervision.with_rabbinate": {
    sha: "1eaf395259bf",
    claims: [
      { says: "said only beside a checked rabbinate certificate", check: "pytest:tests/test_meh4467_kashrut_supervisor.py::test_beside_a_checked_certificate_the_body_joins_the_kosher_line" },
    ],
  },
  "kashrut.supervision.no_rabbinate": {
    sha: "baf14da93211",
    claims: [
      { says: "the server says there is no rabbinate certificate, and nothing about the business reads as kosher", check: "pytest:tests/test_meh4467_kashrut_supervisor.py::test_a_body_without_the_rabbinate_never_reads_as_kosher" },
      { says: "the page shows exactly this sentence", check: "vitest:__tests__/KashrutSupervision.test.jsx::no rabbinate certificate: a private body, and no certificate, and never «כשר»" },
    ],
  },
  "kashrut.supervision.filter_note": {
    sha: "0a3010d644c8",
    claims: [
      { says: "the filter returns businesses with no rabbinate certificate too", check: "pytest:tests/test_meh4467_kashrut_supervisor.py::test_a_body_without_the_rabbinate_never_reads_as_kosher" },
      { says: "and their page says so", check: "vitest:__tests__/KashrutSupervision.test.jsx::no rabbinate certificate: a private body, and no certificate, and never «כשר»" },
    ],
  },
  "kashrut.supervisors.sup-edah-charedit": { sha: "34e64370366c", noClaim: "the name of a supervising body" },
  "kashrut.supervisors.sup-beit-yosef": { sha: "138b86918072", noClaim: "the name of a supervising body" },
  "kashrut.supervisors.sup-landa": { sha: "040e43f3a6b3", noClaim: "the name of a supervising body" },
  "kashrut.supervisors.sup-rubin": { sha: "1365344d3491", noClaim: "the name of a supervising body" },
  "kashrut.supervisors.sup-machpud": { sha: "7415efc1de48", noClaim: "the name of a supervising body" },
  "kashrut.supervisors.sup-sheerit-israel": { sha: "048bf9b584ee", noClaim: "the name of a supervising body" },
  "kashrut.supervisors.sup-chatam-sofer": { sha: "3136eb8deace", noClaim: "the name of a supervising body" },
  "kashrut.supervisors.sup-kehilot": { sha: "ca496a6d4acd", noClaim: "the name of a supervising body" },
  "kashrut.supervisors.sup-belz": { sha: "6ece822f4f12", noClaim: "the name of a supervising body" },
  "kashrut.supervisors.sup-tzohar": { sha: "a4eb02f99b92", noClaim: "the name of a supervising body" },
  "kashrut.supervisors.sup-other": { sha: "288ce3b34c21", noClaim: "the name of a supervising body" },

  // the delivery-days guide
  "presence_check.result.cta_body": {
    sha: "6ecf8849e60c",
    claims: [
      { says: "every business is approved by hand: until then it is not public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "before approval the dashboard has no tabs, so no ordering", check: "vitest:__tests__/DashboardSharePlacement.test.jsx::not approved: no tabs at all, only the waiting line" },
    ],
  },
  // the price list
  "join.faq.a_cost": {
    sha: "763e935ca224",
    claims: [
      { says: "the page stays, free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "the commission is only on the part above the free amount", check: "pytest:tests/test_meh3180_monthly_statement.py::test_the_commission_is_only_on_the_part_above_the_threshold_and_has_no_cap" },
      { says: "{threshold} is the price list's number", check: () => pricingCopyValues().threshold === numberFormat("en-US").format(currentPriceList().thresholdPaidBookingsPerMonth) },
      { says: "the subscriber's lower commission", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_subscriber_fee_is_rounded_per_booking" },
      { says: "{noticeDays} is the price list's number", check: () => pricingCopyValues().noticeDays === String(currentPriceList().noticeDays) && currentPriceList().noticeDays > 0 },
    ],
  },
  "pricing.page.early_title": { sha: "fcf38f8ca2db", noClaim: "a heading over what applies to a business that joins now" },
  "pricing.page.early_body": {
    sha: "47ef5bc6a254",
    claims: [
      { says: "only the payment terms are approved, no track is picked", check: "pytest:tests/test_meh3180_billing_notice.py::test_a_launch_joiner_is_charged_only_after_it_approved_the_terms" },
      { says: "the subscriber's lower commission", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_subscriber_fee_is_rounded_per_booking" },
      { says: "{noticeDays} and {earlyMonths} are the price list's numbers", check: () => pricingCopyValues().noticeDays === String(currentPriceList().noticeDays) && currentPriceList().noticeDays > 0 && Number(pricingCopyValues().earlyMonths) > 0 },
      { says: "a month with a commission under {minCharge} is not one of the {earlyMonths}", check: "pytest:tests/test_meh3180_monthly_statement.py::test_a_month_under_the_smallest_charge_does_not_use_a_joiner_month" },
      { says: "the reduced rate does not end without a notice", check: "pytest:tests/test_meh3180_monthly_summary.py::test_the_reduced_rate_does_not_end_without_a_notice" },
    ],
  },
  "pricing.page.early_body_no_rescue": {
    sha: "11d57569664e",
    claims: [
      { says: "only the payment terms are approved, no track is picked", check: "pytest:tests/test_meh3180_billing_notice.py::test_a_launch_joiner_is_charged_only_after_it_approved_the_terms" },
      { says: "the subscriber's lower commission", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_subscriber_fee_is_rounded_per_booking" },
      { says: "{noticeDays} and {earlyMonths} are the price list's numbers", check: () => pricingCopyValues().noticeDays === String(currentPriceList().noticeDays) && currentPriceList().noticeDays > 0 && Number(pricingCopyValues().earlyMonths) > 0 },
      { says: "a month with a commission under {minCharge} is not one of the {earlyMonths}", check: "pytest:tests/test_meh3180_monthly_statement.py::test_a_month_under_the_smallest_charge_does_not_use_a_joiner_month" },
      { says: "the reduced rate does not end without a notice", check: "pytest:tests/test_meh3180_monthly_summary.py::test_the_reduced_rate_does_not_end_without_a_notice" },
    ],
  },
  "pricing.page.lead": {
    sha: "238ad00a0e6a",
    claims: [
      { says: "joining asks for no card details", check: () => !/card_number|cardNumber|cvv|cc-number/i.test(readFileSync(path.join(REPO, "backend/openapi.json"), "utf8")) },
      { says: "nothing is charged", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "pricing.page.results_lead": {
    sha: "ae7ef8ef7c57",
    claims: [
      { says: "an order taken on WhatsApp, by phone or on another site is not counted", check: "pytest:tests/test_meh4320_product_order_ledger.py::test_an_order_the_business_entered_itself_is_not_counted" },
    ],
  },
  "pricing.page.step3_body": { sha: "89d662e04f71", noClaim: "names the two ways to pay and points at the comparison under it, whose rows carry the numbers" },
  "pricing.page.table_monthly": { sha: "f13d1923fba0", noClaim: "a row heading" },
  "pricing.page.table_fee": {
    sha: "7ae2b6bc518f",
    claims: [
      { says: "the commission is only on the part above the free amount", check: "pytest:tests/test_meh3180_monthly_statement.py::test_the_commission_is_only_on_the_part_above_the_threshold_and_has_no_cap" },
      { says: "{threshold} is the price list's number", check: () => pricingCopyValues().threshold === numberFormat("en-US").format(currentPriceList().thresholdPaidBookingsPerMonth) },
    ],
  },
  "pricing.page.table_bag": { sha: "916f5385f6d2", noClaim: "a row heading" },
  "pricing.page.table_fit": { sha: "fbeb2158e377", noClaim: "a row heading" },
  "pricing.page.table_none": { sha: "a959e5128c18", noClaim: "the cell of the plan without a subscription: no subscription, no monthly fee" },
  "pricing.page.table_sub_price": {
    sha: "769113cc47e9",
    claims: [
      { says: "{monthly} and {yearly} are the price list's numbers", check: () => { const v = pricingCopyValues(); const l = currentPriceList(); return v.monthly === String(l.subscription.monthly) && v.yearly.replace(/,/g, "") === String(l.subscription.yearly); } },
    ],
  },
  "pricing.page.table_fee_plain": {
    sha: "02a35530e04a",
    claims: [
      { says: "{percent} is the price list's number", check: () => { const v = pricingCopyValues(); const l = currentPriceList(); return v.percent === String(l.commission.paidBookingPercent); } },
    ],
  },
  "pricing.page.table_fee_sub": {
    sha: "7508daf59142",
    claims: [
      { says: "{subPercent} is the price list's number", check: () => { const v = pricingCopyValues(); const l = currentPriceList(); return v.subPercent === String(l.subscriberCommission.paidBookingPercent); } },
    ],
  },
  "pricing.page.table_bag_plain": {
    sha: "5963fc81d50e",
    claims: [
      { says: "{bagFee} is the price list's number", check: () => { const v = pricingCopyValues(); const l = currentPriceList(); return v.bagFee === String(l.commission.rescueBagFee); } },
    ],
  },
  "pricing.page.table_bag_sub": {
    sha: "00874d829dd2",
    claims: [
      { says: "{subBagFee} is the price list's number", check: () => { const v = pricingCopyValues(); const l = currentPriceList(); return v.subBagFee === String(l.subscriberCommission.rescueBagFee); } },
    ],
  },
  "pricing.page.table_fit_plain": { sha: "c1a8f394e2c4", noClaim: "advice on who the plan fits" },
  "pricing.page.table_fit_sub": { sha: "9e763be252e2", noClaim: "advice on who the plan fits; the amount is in sub_example" },
  "pricing.page.compare_body": {
    sha: "7b0b61c83537",
    claims: [
      { says: "a contact goes to the business's own channel, outside anything billed", check: () => ["whatsapp", "phone", "email", "instagram", "facebook", "website"].every((k) => Boolean(contactHref(k, SAMPLE))) },
      { says: "nothing is billed yet", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "pricing.page.sub_always": {
    sha: "9df120d5d0b1",
    claims: [
      { says: "a month under the free amount still pays the subscription", check: "pytest:tests/test_meh3180_monthly_statement.py::test_a_subscriber_under_the_threshold_pays_only_the_fee" },
    ],
  },
  "pricing.page.free_title": { sha: "40f51a725aa4", noClaim: "a heading: the list under it is checked item by item" },
  "pricing.page.sub_title": { sha: "dad15a0649b5", noClaim: "a column heading" },
  "about_business.categories.money_value": { sha: "388defa77ba3", noClaim: "a heading over a group of questions" },
  "about_business.categories.control": { sha: "247d33b080d0", noClaim: "a heading over a group of questions" },
  "about_business.categories.trust": { sha: "679113eeb1b3", noClaim: "a heading over a group of questions" },
  "about_business.categories.time_effort": { sha: "bbb5839cf9d5", noClaim: "a heading over a group of questions" },
  "about_business.categories.difference": { sha: "23e56d5ac274", noClaim: "a heading over a group of questions" },
  "help.groups.trust": { sha: "679113eeb1b3", noClaim: "a heading over a group of questions" },
  "pricing.page.sub_example": {
    sha: "f803748e5108",
    claims: [
      { says: "once the month passes {breakEven}, orders and sign-ups alike, and in the example month, the subscription costs less", check: () => { const n = (x) => Number(x.replace(/,/g, "")); const v = pricingCopyValues(); const l = currentPriceList(); const free = l.thresholdPaidBookingsPerMonth; const plain = (m) => ((m - free) * l.commission.paidBookingPercent) / 100; const sub = (m) => l.subscription.monthly + ((m - free) * l.subscriberCommission.paidBookingPercent) / 100; const from = n(v.breakEven); const big = n(v.bigMonth); return sub(from) <= plain(from) && n(v.bigMonthSub) === sub(big) && n(v.bigMonthPlain) === plain(big) && sub(big) < plain(big); } },
    ],
  },
  "pricing.page.fee_note": {
    sha: "9b4def93a028",
    claims: [
      { says: "the commission is only on the part above the free amount", check: "pytest:tests/test_meh3180_monthly_statement.py::test_the_commission_is_only_on_the_part_above_the_threshold_and_has_no_cap" },
      { says: "{threshold} is the price list's number", check: () => pricingCopyValues().threshold === numberFormat("en-US").format(currentPriceList().thresholdPaidBookingsPerMonth) },
      { says: "the example: a month over the free amount pays only on the part above it, and enough to be collected", check: () => { const n = (s) => Number(s.replace(/,/g, "")); const v = pricingCopyValues(); const l = currentPriceList(); const free = l.thresholdPaidBookingsPerMonth; return n(v.monthAboveFee) >= l.minCharge && n(v.monthAboveFee) === ((n(v.monthAbove) - free) * l.commission.paidBookingPercent) / 100; } },
    ],
  },

  // ── MEH-4406 follow-up: the strings the staging merge of 15/12 (evening) added or changed ──

  // the surprise-bag guide
  "rescue_guide.handover_leftover": {
    sha: "011813c3ded5",
    claims: [
      { says: "what was not collected shows once a window is over", check: "vitest:__tests__/RescueSimplerScreens.test.jsx::the lists are read again, so what was not collected shows with no reload" },
      { says: "it can be reported as given away for free", check: "vitest:__tests__/RescueDashboardTab.test.jsx::adds up the leftover across today's bags and reports each one as given" },
    ],
  },
  // the business-features list
  // MEH-3506
  "about.consumer.can_do.heading": {
    sha: "67bbe6fdfede",
    noClaim: "a heading: it names the list below, which is checked item by item",
  },
  "about.consumer.can_do.items.alerts": {
    sha: "16196488704d",
    claims: [
      { says: "saving a business sends its followers updates on new products, events and delivery areas", check: () => hasFeature("follower_updates", "save_share", "delivery_areas") },
      { says: "the alert reaches only those who switched it on", check: "pytest:tests/test_alerts.py::TestFireAlerts::test_only_optedin_rows_for_alert_type_receive" },
      { says: "saving alone switches nothing on", check: "pytest:tests/test_alerts.py::TestGetAlertPrefs::test_no_row_returns_all_false" },
    ],
  },
  "about.consumer.can_do.items.route": {
    sha: "3e591ae37d68",
    claims: [
      { says: "a route takes up to 4 businesses", check: () => /MAX_ROUTE_STOPS = 4;/.test(readFileSync(path.join(FRONTEND, "lib/visit-route.js"), "utf8")) },
    ],
  },
  "about.consumer.can_do.items.orders": {
    sha: "ff1ae44b06f8",
    claims: [
      { says: "businesses that take orders on the site can be ordered from", check: () => hasFeature("product_orders") },
      { says: "an order can be repeated every week", check: () => hasFeature("standing_orders") },
    ],
  },
  "about.consumer.can_do.items.restock": {
    sha: "d19bdb175cb7",
    claims: [
      { says: "a sold-out product has a notify-me control that emails", check: () => hasFeature("restock_alerts") },
    ],
  },
  "about.consumer.can_do.items.waitlist": {
    sha: "c53466115ffa",
    claims: [
      { says: "a city with no delivery takes an email and is told when the business starts", check: () => hasFeature("waitlist") },
    ],
  },
  "about.consumer.can_do.items.payment": {
    sha: "8943a7d1d824",
    claims: [
      { says: "payment is between the business and the customer: the site never takes it", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
    ],
  },
  "about.consumer.can_do.items.app": {
    sha: "e4823733831c",
    claims: [
      { says: "the site can be added to the home screen and opens as an app", check: () => JSON.parse(readFileSync(path.join(FRONTEND, "public/manifest.json"), "utf8")).display === "standalone" },
    ],
  },
  "pricing.preview.launch": {
    sha: "4dc8403175f3",
    claims: [
      { says: "the page is free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "{noticeDays} is the price list number", check: () => pricingCopyValues().noticeDays === String(currentPriceList().noticeDays) && currentPriceList().noticeDays > 0 },
      { says: "in the launch period the tools are free", check: () => currentPriceList().phase === "launch" },
      { says: "billing stays off in the code", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "pricing.preview.billing": {
    sha: "a26c1e002ad1",
    claims: [
      { says: "the page is free: a business whose paid tools are closed keeps it", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "a paid sign-up through the site is counted toward the commission", check: "pytest:tests/test_meh3179_billing_ledger.py::TestRegistrations::test_paid_event_signup_is_counted_with_five_percent" },
      { says: "an order the business took itself is not counted", check: "pytest:tests/test_meh4320_product_order_ledger.py::test_an_order_the_business_entered_itself_is_not_counted" },
      { says: "the commission is only on the part above the free amount", check: "pytest:tests/test_meh3180_monthly_statement.py::test_the_commission_is_only_on_the_part_above_the_threshold_and_has_no_cap" },
      { says: "{threshold} is the price list number", check: () => pricingCopyValues().threshold === numberFormat("en-US").format(currentPriceList().thresholdPaidBookingsPerMonth) },
    ],
  },

  // /join, the questions
  // «לא» (no other system needed) states an absence, and «נעזור להעביר» is our
  // practice; no code holds either (reported).
  "join.faq.a_integrations": {
    sha: "e69bb609b09a",
    claims: [
      { says: "products come in from Google Sheets", check: "pytest:tests/test_catalog_sheet_door.py::test_a_share_link_becomes_the_csv_export_of_its_tab" },
      { says: "or from a CSV file saved from Excel", check: "pytest:tests/test_catalog_sheet_door.py::test_an_excel_hebrew_file_with_semicolons_is_read" },
      { says: "or from a photo of the menu", check: "pytest:tests/test_meh3430_menu_import.py::test_read_returns_rows_and_saves_nothing" },
      { says: "or from screenshots of the WhatsApp catalog", check: "pytest:tests/test_meh4590_whatsapp_catalog.py::test_a_repeat_cut_off_at_a_screenshots_edge_loses_to_the_whole_one" },
      { says: "a price changed in the sheet reaches the page on the next run", check: "pytest:tests/test_catalog_sheet_door.py::test_running_again_applies_a_new_price" },
      { says: "the run is the dashboard's \"עדכון עכשיו\"", check: () => he.settings.products.catalog_sync.run === "עדכון עכשיו" },
    ],
  },

  // the presence check
  // «בלי הרשמה ובלי מייל» states an absence; nothing to run (reported).
  // MEH-4407 prefill (Sapir 23/12): the link field on the opening screen.
  "presence_check.link.label": { sha: "f959778df7c6", noClaim: "a field label; the hint carries the claim" },
  "presence_check.link.hint": {
    sha: "da5dd74c77be",
    claims: [
      { says: "answers are marked from what the site says", check: "vitest:__tests__/PresenceCheckLink.test.jsx::her website: the found answers are pre-selected and she can pick another" },
      { says: "she confirms or changes them", check: "vitest:__tests__/PresenceCheckLink.test.jsx::her website: the found answers are pre-selected and she can pick another" },
    ],
  },
  "presence_check.link.owner": {
    sha: "275af7d44b07",
    claims: [{ says: "the site is read only after this tick", check: "vitest:__tests__/PresenceCheckLink.test.jsx::her website: nothing is read until she ticks that it is hers" }],
  },
  "presence_check.link.scanning": { sha: "a17cee13bb2f", noClaim: "a progress label while the scan runs" },
  "presence_check.link.suggested": {
    sha: "79de692cd973",
    claims: [{ says: "another answer can be picked", check: "vitest:__tests__/PresenceCheckLink.test.jsx::her website: the found answers are pre-selected and she can pick another" }],
  },
  "presence_check.link.failed": {
    sha: "ac24bc3a6c88",
    claims: [{ says: "a failed read marks nothing", check: "vitest:__tests__/PresenceCheckLink.test.jsx::a scan that fails marks nothing from the site and says so" }],
  },
  "presence_check.where.title": { sha: "d3e4ec8b2c24", noClaim: "a question about her own business; it says nothing about the site" },
  "presence_check.where.hint": {
    sha: "a2feab027c72",
    claims: [
      { says: "several can be picked", check: "vitest:__tests__/PresenceCheckLink.test.jsx::Instagram and WhatsApp, not on Google: only what is still open is asked" },
    ],
  },
  "presence_check.where.suggested": {
    sha: "15f947963e4a",
    claims: [
      { says: "answers are marked from the opening question, and can be changed", check: "vitest:__tests__/PresenceCheckLink.test.jsx::Instagram and WhatsApp, not on Google: only what is still open is asked" },
    ],
  },
  "presence_check.where.a.site": { sha: "9754d96a3d9a", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.where.a.social": { sha: "7a6b4e2b987c", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.where.a.whatsapp": { sha: "8a44dbc50453", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.where.a.maps": { sha: "3847c8eb594c", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.where.a.ordering": { sha: "fb17088a7a63", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.where.a.none": { sha: "4cf0bbcf7bab", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.maps_search.label": { sha: "27dae7508018", noClaim: "a field label" },
  "presence_check.maps_search.cta": {
    sha: "826d086eda5e",
    claims: [
      { says: "opens a search on Google Maps", check: "vitest:__tests__/PresenceCheckLink.test.jsx::the Google Maps question opens a search for the name she typed, and sends nothing" },
    ],
  },
  "presence_check.resume.title": {
    sha: "85e4a1e77146",
    claims: [
      { says: "an unfinished check is offered again", check: "vitest:__tests__/PresenceCheckSaved.test.jsx::a check left in the middle continues at the same question with its answers and picks" },
    ],
  },
  "presence_check.resume.go": {
    sha: "c3eb9db4549e",
    claims: [
      { says: "it continues at the same question", check: "vitest:__tests__/PresenceCheckSaved.test.jsx::a check left in the middle continues at the same question with its answers and picks" },
    ],
  },
  "presence_check.resume.forget": {
    sha: "71fb7f7f7068",
    claims: [
      { says: "starting over forgets the unfinished check", check: "vitest:__tests__/PresenceCheckSaved.test.jsx::«start over» forgets the unfinished check" },
    ],
  },
  "presence_check.result.note": {
    sha: "54b860e0b0b8",
    claims: [
      { says: "the result (the score and what was missing) is kept, on this device only", check: "vitest:__tests__/PresenceCheckSaved.test.jsx::a finished check keeps its score and what was missing, never the answers, and the next one is compared with it" },
      { says: "no score is counted that is not from her answers", check: "vitest:__tests__/PresenceCheckSaved.test.jsx::a finished check keeps its score and what was missing, never the answers, and the next one is compared with it" },
    ],
  },
  "presence_check.q.faq.title": { sha: "5291145f0724", noClaim: "a question of the check, about her own business; it says nothing about the site" },
  "presence_check.q.faq.a.yes": { sha: "895f26d5aef7", noClaim: "an answer to the question" },
  "presence_check.q.faq.a.partly": { sha: "a20fb4da6266", noClaim: "an answer to the question" },
  "presence_check.q.faq.a.no": { sha: "795bc8ac7b3a", noClaim: "an answer to the question" },
  "presence_check.result.gaps_heading_first": { sha: "2b996ebba23e", noClaim: "a heading over her own gaps; it says nothing about the site" },
  "presence_check.result.gaps_more": { sha: "88559a004ddc", noClaim: "a button label" },
  "presence_check.result.gaps_less": { sha: "066c839ccc7e", noClaim: "a button label" },
  "presence_check.result.gap.maps.yes_no_reviews": { sha: "3344f773f7cc", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.maps.unsure": { sha: "adc4affd3994", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.maps.no": { sha: "f2f8b494dd7d", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.website.social_only": { sha: "fb05e22e6cf7", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.website.no": { sha: "52378f2869db", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.details.unsure": { sha: "2862c85e3881", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.details.no": { sha: "f5f7abb860be", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.ai.unknown": { sha: "12df83b1315d", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.ai.no": { sha: "38bd1aa5f747", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.products.no_prices": { sha: "198c85add30b", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.products.no": { sha: "d6070ded2675", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.ordering.whatsapp": { sha: "401174643097", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.ordering.phone": { sha: "3a1da5f90d20", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.ordering.none": { sha: "8bbf70c797a8", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.hours.partly": { sha: "79b5e1d0d3b8", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.hours.no": { sha: "56b988ccc051", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.faq.partly": { sha: "1ef150e9b9cc", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.faq.no": { sha: "8af13ec5659d", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "join.prepare.item_photos": { sha: "9a187152452d", noClaim: "what she gathers before she signs up; it says nothing about what the site does" },
  "presence_check.result.gap.photos.few": { sha: "96cb861d50b1", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.photos.none": { sha: "388e04f61aeb", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.reviews.few": { sha: "03def8f83dca", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.reviews.almost_none": { sha: "d3aa3739f5d3", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.replies.sometimes": { sha: "682a69e57a0c", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.replies.never": { sha: "93d83d828f21", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.mentions.once_twice": { sha: "d873bd32f192", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.gap.mentions.none": { sha: "c62aac9b172d", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
  "presence_check.result.unchecked_label": { sha: "bd5628ee5422", noClaim: "a label for something she has not checked" },
  "presence_check.q.ordering.a.whatsapp": { sha: "ac6837fa8e5b", noClaim: "an answer to the question" },
  "presence_check.q.ai.title": { sha: "580f0996fc3c", noClaim: "a question of the check, about her own business; it says nothing about the site" },
  "presence_check.result.works.faq": { sha: "543e45c9669a", noClaim: "her own answer, said back" },
  "presence_check.result.fill.faq": {
    sha: "ad83e2cde1ea",
    claims: [
      { says: "the business writes its own questions and answers", check: () => serverConstants.max_faqs === 10 },
      { says: "the chat assistant answers from them", check: "pytest:tests/test_meh3506_producer_faqs.py::test_chat_context_carries_question_and_answer" },
    ],
  },
  "presence_check.result.kept": {
    sha: "a53998318475",
    claims: [
      { says: "the check keeps what was missing on this device", check: "vitest:__tests__/PresenceCheckSaved.test.jsx::a finished check keeps what was missing, and the result says where it will show" },
      { says: "the dashboard marks it", check: "vitest:__tests__/PresenceGaps.test.jsx::the setup checklist says which missing rows the check found too" },
    ],
  },
  "presence_check.result.previous": {
    sha: "144a7150cab4",
    claims: [
      { says: "the earlier score and the new one", check: "vitest:__tests__/PresenceCheckSaved.test.jsx::a finished check keeps its score and what was missing, never the answers, and the next one is compared with it" },
    ],
  },
  "presence_check.result.previous_same": { sha: "76296fa6ce62", noClaim: "the same line when the two scores are equal" },
  "presence_check.next": { sha: "02eaaefe510e", noClaim: "a button label" },
  "presence_check.owner_required": {
    sha: "1ea5f1ccf31e",
    claims: [
      { says: "nothing goes on until the tick", check: "vitest:__tests__/PresenceCheckLink.test.jsx::her website: nothing is read until she ticks that it is hers" },
    ],
  },
  "presence_check.lead": {
    sha: "8362ad45766c",
    claims: [
      { says: "up to fourteen short questions", check: () => PRESENCE_QUESTIONS.length === 14 },
      { says: "a score at the end, out of 100", check: () => Object.values(PRESENCE_CATEGORY_MAX).reduce((a, b) => a + b, 0) === 100 },
    ],
  },
  "home.hero.geo_failure": {
    sha: "a56c8bac2f00",
    claims: [
      { says: "a location that was not found says so", check: "vitest:__tests__/DeliveryCheckerMyLocation.test.jsx::no city from the reverse lookup: the generic failure, no verdict" },
      { says: "a city can be chosen by hand", check: "vitest:__tests__/HomeCompactLocationAndDay.test.jsx::offers the city and an explicit near me, and asks no day (MEH-4074: «מתי?» does)" },
    ],
  },
  "home.hero.search_area_label": { sha: "cd547ee1df4d", noClaim: "the name of the search landmark" },
  "home.hero.subtitle": {
    sha: "1f2db909c3e8",
    claims: [
      // «עוגות וקינוחים» is a category added in the admin (id 1523), so no code
      // lists it; the names that follow are the built-in categories.
      {
        says: "fruit, vegetables and oils are kinds of food the site sorts by",
        check: () => {
          const src = readFileSync(path.join(REPO, "backend/app/utils/hebrew_slug.py"), "utf8");
          return ["פירות", "ירקות", "שמנים"].every((name) => src.includes(`"${name}":`));
        },
      },
    ],
  },
  // the free tools on /join/tools (PR 7180). «בלי הרשמה» states an absence, as
  // in presence_check.lead: neither page asks for an account.
  "join.free_tools.heading": { sha: "3bf8a321bedc", claims: [{ says: "two tools stand under it", check: "vitest:__tests__/JoinTools.test.jsx::has the free tools, the presence check and the price calculator, under the list of tools" }] },
  "join.video.real_pages_link": {
    sha: "2428fa6b9bbc",
    claims: [
      { says: "it opens the list of businesses", check: "vitest:__tests__/JoinStepNumerals.test.jsx::under the video, one link opens the list of real business pages" },
      { says: "the pages there are real: a test business is not on the list", check: "pytest:tests/test_meh2952_is_test_exclusion.py::TestBusinessSurfaces::test_listing" },
    ],
  },
  "join.tools_link": { sha: "1238b1a1d17b", claims: [{ says: "the page it opens holds the two tools", check: "vitest:__tests__/JoinTools.test.jsx::has the free tools, the presence check and the price calculator, under the list of tools" }] },
  "join.free_tools.check_title": { sha: "f49493db2694", noClaim: "a question about the reader's own business" },
  "join.free_tools.check_text": {
    sha: "98c285696fbd",
    claims: [
      { says: "a short check", check: "vitest:__tests__/presence-flow.test.js::how many questions each kind of business is asked" },
      { says: "a score at the end", check: () => Object.values(PRESENCE_CATEGORY_MAX).reduce((a, b) => a + b, 0) === 100 },
    ],
  },
  "join.free_tools.check_link": { sha: "b51081341f63", noClaim: "a link label" },
  "join.free_tools.calc_title": { sha: "24e7f1bed7a2", noClaim: "a question about the reader's own product" },
  "join.free_tools.calc_text": {
    sha: "3d449994fc53",
    claims: [{ says: "ingredients, packaging, work time and profit give a unit price", check: "vitest:__tests__/PricingCalculator.test.jsx::the guide's jam jar: 9 + 4 + 15 min at 60/h = 28, +10% fixed +15% profit = 35" }],
  },
  "join.free_tools.calc_link": { sha: "ec6eb5d0eb0b", noClaim: "a link label" },
  "presence_check.q.type.a.dairy": { sha: "563676d0bb01", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.type.a.shop": { sha: "efd2b8d9cf40", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.type.a.workshop": { sha: "651f3d38ab24", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.maps.a.no_place": { sha: "c7de7dd43ce4", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.details.a.one_place": { sha: "ef8934fe3382", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.ai.example.produce": { sha: "e1a1867d1d6e", noClaim: "an example question to ask ChatGPT; it says nothing about the site" },
  "presence_check.q.ai.example.shop": { sha: "3a4412a80099", noClaim: "an example question to ask ChatGPT; it says nothing about the site" },
  "presence_check.q.ai.example.workshop": { sha: "28530473a490", noClaim: "an example question to ask ChatGPT; it says nothing about the site" },
  "presence_check.q.products.title": { sha: "bce1e4360bbe", noClaim: "a question of the check, about her own business; it says nothing about the site" },
  "presence_check.q.products.a.with_prices": { sha: "22fc4057a6c5", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.ordering.title": { sha: "d27ec4c808fa", noClaim: "a question of the check, about her own business; it says nothing about the site" },
  "presence_check.q.ordering.a.none": { sha: "f8bf9545d108", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.hours.title": { sha: "77ce9e3a8a3e", noClaim: "a question of the check, about her own business; it says nothing about the site" },
  "presence_check.q.hours.a.partly": { sha: "a7911a8aff65", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.photos.a.few": { sha: "3d3f4e5840ec", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.result.band.strong_full": { sha: "c0fb698a57d3", noClaim: "a verdict on her own answers; it says nothing about the site" },
  "presence_check.q.details.title": { sha: "9feb7590caf5", noClaim: "a question of the check, about her own business; it says nothing about the site" },
  "presence_check.q.replies.title": { sha: "5340b71e674b", noClaim: "a question of the check, about her own business; it says nothing about the site" },
  "presence_check.q.details.a.yes": { sha: "859ed8d7293d", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.details.a.unsure": { sha: "cdc1fddab42f", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.details.a.no": { sha: "7c4c425b81b5", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.replies.a.always": { sha: "384b2915c362", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.replies.a.sometimes": { sha: "d2396f3c91a0", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.replies.a.never": { sha: "f00d8590303f", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.replies.a.none_yet": { sha: "4b4580d9d053", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.result.og.title": {
    sha: "6ee0aaf922e2",
    claims: [
      { says: "the score is out of 100", check: () => Object.values(PRESENCE_CATEGORY_MAX).reduce((a, b) => a + b, 0) === 100 },
      { says: "the share card draws the score", check: "vitest:__tests__/OgPresenceCard.test.js::a score → a 1200×630 PNG with the score in its band colour and the og copy" },
    ],
  },
  "presence_check.result.part_verdict.found.strong": { sha: "9d6543702d9f", noClaim: "a verdict on her own answers; it says nothing about the site" },
  "presence_check.result.part_verdict.found.partial": { sha: "3a6d01c8a85a", noClaim: "a verdict on her own answers; it says nothing about the site" },
  "presence_check.result.part_verdict.found.weak": { sha: "92baa5142ac2", noClaim: "a verdict on her own answers; it says nothing about the site" },
  "presence_check.result.part_verdict.order.strong": { sha: "92eb564c4c81", noClaim: "a verdict on her own answers; it says nothing about the site" },
  "presence_check.result.part_verdict.order.partial": { sha: "30e95e727998", noClaim: "a verdict on her own answers; it says nothing about the site" },
  "presence_check.result.part_verdict.order.weak": { sha: "04d265bdcdba", noClaim: "a verdict on her own answers; it says nothing about the site" },
  "presence_check.result.part_verdict.trust.strong": { sha: "92bb85dca38b", noClaim: "a verdict on her own answers; it says nothing about the site" },
  "presence_check.result.part_verdict.trust.partial": { sha: "16fc56887f36", noClaim: "a verdict on her own answers; it says nothing about the site" },
  "presence_check.result.part_verdict.trust.weak": { sha: "8ba618402719", noClaim: "a verdict on her own answers; it says nothing about the site" },
  "presence_check.result.works.details": { sha: "d027472d2690", noClaim: "a strength named from her own answers; it says nothing about the site" },
  "presence_check.result.works.replies": { sha: "c0a7c8e54da4", noClaim: "a strength named from her own answers; it says nothing about the site" },
  "presence_check.result.fill.details": {
    sha: "f1b9a6df2bad",
    claims: [
      { says: "the Google profile tool is in the dashboard", check: () => hasFeature("google_profile") },
      { says: "she connects her own profile", check: "pytest:tests/test_meh3641_owner_google_profile.py::test_link_by_matching_name" },
      { says: "it compares name, phone and website, and shows both hours side by side", check: "pytest:tests/test_meh3641_owner_google_profile.py::test_check_gives_a_verdict_per_row_and_hours_side_by_side" },
    ],
  },
  "presence_check.result.fill.replies": {
    sha: "18805efe97ed",
    claims: [
      { says: "she replies to a review on her page", check: "pytest:tests/test_reviews.py::test_owner_can_reply" },
      { says: "with a suggested reply built from the review", check: "pytest:tests/test_meh3480_review_reply_suggest.py::test_owner_gets_a_draft_built_from_the_review" },
      { says: "the suggestion is a draft she edits: nothing is saved", check: "pytest:tests/test_meh3480_review_reply_suggest.py::test_nothing_is_saved" },
    ],
  },
  "presence_check.result.fill.orders": {
    sha: "c6260df01f75",
    claims: [
      { says: "customers order on the page", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_guest_sends_an_order_priced_by_the_server" },
      { says: "the business picks manual or automatic approval", check: () => ORDER_STYLES.hours.auto_confirm === true && ORDER_STYLES.coordinated.auto_confirm === false },
      { says: "the customer pays the business directly", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
    ],
  },

  // the price list
  // «בכתב» is how we give notice; no code holds it (reported).
  "pricing.page.notice_body": {
    sha: "720573730fd1",
    claims: [
      { says: "{noticeDays} is the price list's number", check: () => pricingCopyValues().noticeDays === String(currentPriceList().noticeDays) && currentPriceList().noticeDays > 0 },
      { says: "nobody is charged without an approval; the shop stays and new paid orders stop", check: "pytest:tests/test_meh3180_billing_notice.py::test_no_answer_by_the_last_day_is_not_charged" },
      { says: "an approval opens paid orders again", check: "pytest:tests/test_meh3180_billing_notice.py::test_a_late_approval_starts_the_same_day_and_opens_orders" },
    ],
  },
  // Billing cannot open before the approval of a rise and the yearly price are
  // built: both are switch blockers, and this test fails once one is dropped.
  "pricing.page.change_body": {
    sha: "0087365817cb",
    claims: [
      { says: "{priceChangeDays} is the price list's number", check: () => Number(pricingCopyValues().priceChangeDays) === currentPriceList().priceChangeNoticeDays },
      { says: "a rise needs an approval, a yearly plan keeps its price", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_every_unbuilt_promise_is_a_switch_blocker" },
      { says: "without an approval: no charge, the shop stays, new paid orders stop", check: "pytest:tests/test_meh3180_billing_notice.py::test_no_answer_by_the_last_day_is_not_charged" },
    ],
  },
  // «נשלח תזכורת»: no code sends a billing reminder yet (billing is off); reported.
  "pricing.page.unpaid_body": {
    sha: "e3f50d25e1c8",
    claims: [
      { says: "a new paid sign-up or group buy cannot be opened until it is settled", check: "pytest:tests/test_meh3180_billing_state.py::test_a_closed_state_cannot_open_a_new_paid_booking" },
      { says: "the page stays on the site", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "product orders go on", check: "pytest:tests/test_meh4320_product_order_ledger.py::test_a_business_with_closed_paid_tools_still_pays_the_commission_on_a_product_order" },
      { says: "{unpaidDays} is a real number of days", check: () => Number(pricingCopyValues().unpaidDays) > 0 },
      { says: "a new surprise bag cannot be published", check: "pytest:tests/test_meh3180_billing_state.py::TestRescueBags::test_closed_state_cannot_publish_a_bag" },
    ],
  },
  "pricing.page.unpaid_body_no_rescue": {
    sha: "fdc9ac3ba830",
    claims: [
      { says: "a new paid sign-up or group buy cannot be opened until it is settled", check: "pytest:tests/test_meh3180_billing_state.py::test_a_closed_state_cannot_open_a_new_paid_booking" },
      { says: "the page stays on the site", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "product orders go on", check: "pytest:tests/test_meh4320_product_order_ledger.py::test_a_business_with_closed_paid_tools_still_pays_the_commission_on_a_product_order" },
      { says: "{unpaidDays} is a real number of days", check: () => Number(pricingCopyValues().unpaidDays) > 0 },
    ],
  },

  // ── the site's new definition of itself (one founder) ──

  "about.consumer.hero.subheading": {
    sha: "69cd5667b9c2",
    claims: [
      { says: "the businesses on the site are ones we approved", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
    ],
  },
  "about.consumer.story.caption1": { sha: "5bfc8b1a5bd2", noClaim: "the founder's own story: who she is" },
  "about.consumer.story.greeting": { sha: "2c4e50176d72", noClaim: "a heading over the founder's story" },
  "about.consumer.story.image_alt": { sha: "0fbab647a5d3", noClaim: "the description of the founder's photo" },
  "about.consumer.story.image_aria": { sha: "59fc6a091205", noClaim: "the accessible name of the founder's photo" },
  "about.consumer.values.quality.body": { sha: "a53f0d8556ef", noClaim: "what we prefer, and advice to ask the business; the site promises no check of ingredients" },
  "about.consumer.values.transparency.body": {
    sha: "ba3cf1520aa1",
    claims: [
      { says: "the business page has its story and photos, and a button to reach it", check: () => hasFeature("gallery_story", "primary_cta") },
      { says: "the page shows who is behind it and where it is", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
    ],
  },
  "about.consumer.verification.body_1": {
    sha: "b6453430ec69",
    claims: [
      { says: "\"מאומת\" is granted by an admin, on a licence, exemption or cosmetics document", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
      { says: "a business that showed none is approved without the badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
      { says: "granting stamps the date of the check", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_stamps_verified_at_and_doc_type" },
      { says: "tapping the badge shows that date", check: "vitest:__tests__/VerifiedPopoverDocType.test.jsx::license → names the licence check, with the date" },
    ],
  },
  "about.consumer.verification.body_2": {
    sha: "3021e2d578b9",
    claims: [
      { says: "a business without the badge is still approved by us and public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
      { says: "approval without a licence document gives no badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
    ],
  },
  "about.signature.name": { sha: "1628704a4dbd", noClaim: "the founder's name" },
  "about.signature.role": { sha: "03ea53d81853", noClaim: "the founder's title" },
  // «קוראת כל מייל אישית» and «בלי שאלות» are how we answer; no code holds them (reported).
  "about_why_local.fairness_body": {
    sha: "df2a760af7e1",
    claims: [
      { says: "the customer pays the business directly: the site never marks an order paid", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
    ],
  },
  "about_why_local.start_body": {
    sha: "d24a1198684f",
    claims: [
      { says: "until an admin approves it, a business is not public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "once approved it is public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
      { says: "each business has a page with its story", check: () => hasFeature("gallery_story", "primary_cta") },
      { says: "contact goes straight to the business's own channel", check: () => ["whatsapp", "phone", "email", "instagram", "facebook", "website"].every((k) => Boolean(contactHref(k, SAMPLE))) },
    ],
  },
  // Not true for Sukkot: Rosh Hashana holds the slot until it ends (lib/holidays.js), reported.
  "home.cta.body_l1": {
    sha: "3a9e9ed1a0ee",
    claims: [
      { says: "customers find businesses by area and category", check: "pytest:tests/test_producers_cities_filter.py::TestCitiesFilter::test_combines_with_category" },
      { says: "and order from them on the site", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_guest_sends_an_order_priced_by_the_server" },
      { says: "or reach them on their own channel", check: () => ["whatsapp", "phone", "email", "instagram", "facebook", "website"].every((k) => Boolean(contactHref(k, SAMPLE))) },
    ],
  },
  "home.cta.body_l2": {
    sha: "206f56534a32",
    claims: [
      { says: "products and prices, orders, reviews and workshops are tools of the page", check: () => hasFeature("product_details", "product_orders", "reviews_contacted", "experiences") },
    ],
  },
  "home.cta.body_l3": {
    sha: "a853ddcdef26",
    claims: [
      { says: "the page is never a paid tool", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "in the launch period the tools are free", check: () => currentPriceList().phase === "launch" },
      { says: "billing stays off in the code", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "home.featured.delivery_some": {
    sha: "d9c244d71238",
    claims: [
      { says: "the business delivers, but not everywhere", check: "vitest:__tests__/featuredProducer.test.js::says nationwide only when no city is excluded" },
    ],
  },
  "home.featured.pickup_city": {
    sha: "f9c4416f918d",
    claims: [
      { says: "the city is one of a pickup point, not the business's own address", check: "vitest:__tests__/featuredProducer.test.js::reads the pickup city off the pickup rows, not the business's own city" },
    ],
  },
  "home.featured.pickup_city_more": {
    sha: "150a746f652c",
    claims: [
      { says: "there is more than one pickup point, and the visitor's city is named first", check: "vitest:__tests__/featuredProducer.test.js::prefers the visitor's city, then the business's own" },
    ],
  },
  "home.trust.lead": {
    sha: "c2ffb8773d2e",
    claims: [
      { says: "the customer pays the business directly", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
      { says: "pickup and delivery are both ways to order", check: () => JSON.stringify(fulfilmentsOffered({ slots: [slot("delivery"), slot("pickup")] }, false)) === '["pickup","delivery"]' },
    ],
  },
  "join.how.step3_text": {
    sha: "3fada8ab1bcf",
    claims: [
      { says: "until an admin approves it, a business is not public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "once approved it is public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
      { says: "the 3 business days are counted from the submission for review", check: "pytest:tests/test_submission_confirmation_email.py::test_body_carries_every_approved_line_and_both_interpolations" },
      { says: "the admin queue turns red at 3 business days waiting", check: "vitest:__tests__/QueueSlaSummary.test.jsx::3 and above are red" },
      { says: "the team can write back before approving", check: "pytest:tests/test_register_personas.py::TestPersona5ResubmitLoop::test_request_changes_then_owner_resubmit_closes_loop" },
    ],
  },
  // The line about Google is the reader's situation, not something the site does.
  "join.subhead": {
    sha: "7d48b67771b7",
    claims: [
      { says: "the page is free: nothing is billed, and the price list charges only orders or a chosen subscription", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
      { says: "the page has products and prices, orders, workshops and group buys", check: () => hasFeature("gallery_story", "product_details", "product_orders", "experiences", "group_buys") },
      { says: "visitors search by area and by kind of food", check: "pytest:tests/test_producers_cities_filter.py::TestCitiesFilter::test_combines_with_category" },
      { says: "customers reach the business on the channel it chose", check: () => ["whatsapp", "phone", "email", "instagram", "facebook", "website"].every((k) => Boolean(contactHref(k, SAMPLE))) },
    ],
  },
  "join.trust_hint": {
    sha: "be38f7cf82d0",
    claims: [
      { says: "the page itself is free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
    ],
  },
  "presence_check.result.works.hours": { sha: "2a5295b07134", noClaim: "her own answer, said back to her" },
  "presence_check.result.cta_heading_full": { sha: "d47a7e8563d1", noClaim: "a question to the business; the line under it carries the claims" },
  "presence_check.result.cta_heading": {
    sha: "d53fbd88cfdc",
    claims: [
      { says: "every gap the check can name has a tool that fills it", check: () => PRESENCE_QUESTIONS.every((x) => !x.fill || Boolean(he.presence_check.result.fill[x.fill])) },
    ],
  },
  "presence_check.result.fill_label": { sha: "c80fa853a27c", noClaim: "the column heading over the tools; each tool is its own line" },
  "presence_check.result.gaps_heading": {
    sha: "f2f5fce1cccf",
    claims: [
      { says: "every gap the check can name has a tool that fills it", check: () => PRESENCE_QUESTIONS.every((x) => !x.fill || Boolean(he.presence_check.result.fill[x.fill])) },
    ],
  },
  // The delivery apps' commission is about others; no code holds it (reported).
  "pricing.page.never_body": {
    sha: "5c001e85a2ac",
    claims: [
      {
        says: "nobody pays for a place: no sort the API accepts knows about money",
        check: () => ["daily", "newest", "rating", "distance"].join() === sortValuesFor(true, true).join(),
      },
    ],
  },
  "pricing.page.free_item_page": {
    sha: "0d6469633f5d",
    claims: [
      { says: "story, photos, products, prices, hours, reviews and contact are on the page", check: () => hasFeature("gallery_story", "product_details", "hours", "reviews_contacted", "primary_cta") },
      { says: "the page is free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
    ],
  },
  "kashrut.cert.source": {
    sha: "28fc1ebee58f",
    claims: [
      { says: "a business that asks for the badge gives its own certificate photo", check: "pytest:tests/test_meh3081_admin_kashrut_grant.py::test_owner_request_needs_a_photo" },
    ],
  },
  "kashrut.cert.verified_by": {
    sha: "30ba76631486",
    claims: [
      { says: "our team checked the certificate before the badge went on", check: "pytest:tests/test_meh3081_admin_kashrut_grant.py::test_admin_grant_turns_the_badge_on_with_the_printed_date" },
      { says: "the certificate window opens only for an approved certificate", check: "pytest:tests/test_meh1672_kashrut_cert_public.py::test_a_badge_code_without_an_approved_cert_is_404" },
    ],
  },
  "process.closing.attrib": { sha: "2c122b204170", noClaim: "the founder's signature" },
  "process.closing.quote": { sha: "f5ddb2fc268e", noClaim: "the founder's own words about why she built it" },
  "process.hero.h1": {
    sha: "9215826da99c",
    claims: [
      { says: "until an admin approves it, a business is not public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "once approved it is public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
    ],
  },
  "process.hero.sub": {
    sha: "528ebc30dd57",
    claims: [
      { says: "we go over a business before it is public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "we can write back before approving", check: "pytest:tests/test_register_personas.py::TestPersona5ResubmitLoop::test_request_changes_then_owner_resubmit_closes_loop" },
      { says: "\"מאומת\" is granted by an admin, on a licence, exemption or cosmetics document", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
      { says: "a business that showed none is approved without the badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
    ],
  },
  "process.meta.description": {
    sha: "ff3452cff3d3",
    claims: [
      { says: "until an admin approves it, a business is not public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "once approved it is public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
    ],
  },
  "join.how.heading": { sha: "e75a4e10b9f3", noClaim: "a heading; the three steps under it carry the claims" },
  ...JOIN_TYPES_CLAIMS,
  ...JOIN_WORKSHOPS_CLAIMS,
  ...CANCEL_CLAIMS,
  ...PROCESS_CLAIMS,
  ...GUIDE_CLAIMS,
  ...BUSINESS_WORD_CLAIMS,
  ...LIST_PAGE_CLAIMS,
  ...SIGN_IN_CLAIMS,
  ...VERIFIED_BADGE_CLAIMS,
  "join.compare.col_page": {
    sha: "61b185ed4bef",
    noClaim: "a column heading",
  },
  "join.features.heading": {
    sha: "da6d9bb5a28c",
    noClaim: "a heading; the groups under it carry the claims",
  },
  "join.how.step2_title": {
    sha: "2ecef08a2c51",
    noClaim: "a step title; its text says what happens",
  },
  "join.video.aria": {
    sha: "30a0ec9f2046",
    noClaim: "names the video for a screen reader",
  },
  "join.video.heading": {
    sha: "b9c5fef7508b",
    noClaim: "a heading over the video",
  },
  "presence_check.result.cta": {
    sha: "62a62caa7e0b",
    claims: [
      { says: "the site on Mehamakor is free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
    ],
  },
  "presence_check.result.fill.mentions": {
    sha: "94b9c4de0f55",
    claims: [
      { says: "there is a short link to share", check: () => hasFeature("vanity_link") },
    ],
  },
  "presence_check.result.fill.page": {
    sha: "0dff03e4a48c",
    claims: [
      { says: "products, story and reviews sit on the business's own page", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
      { says: "each business has its own address", check: "pytest:tests/test_indexnow.py::TestUrlShapesMatchSitemap::test_producer_with_slug" },
      { says: "there is a short link to share", check: () => hasFeature("vanity_link") },
    ],
  },
  "presence_check.result.no_gaps": {
    sha: "99fc287d2a60",
    claims: [
      { says: "a business has its own page people can open", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
    ],
  },
  "join.benefits.found_text": {
    sha: "8310a29a23de",
    claims: [
      { says: "an approved business is public, so the map and the search can list it", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
      { says: "a business with only a pickup point is on the map too", check: "pytest:tests/test_producer_locations_geo.py::test_delivery_only_with_pickup_reappears_on_map" },
      { says: "search by city finds it", check: "pytest:tests/test_search.py::TestProducerSearch::test_matches_producer_city" },
      { says: "search by a product finds it without knowing the business's name", check: "pytest:tests/test_search.py::TestProducerSearch::test_matches_product_name" },
    ],
  },
  "join.compare.rows.hours.page": {
    sha: "bc179e4756d5",
    claims: [
      { says: "location and delivery areas sit on the business's own page", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
    ],
  },
  "join.compare.rows.open.page": {
    sha: "43ff0796e78e",
    claims: [
      { says: "anyone opens an approved business with no account", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
    ],
  },
  "join.compare.rows.reviews.page": {
    sha: "d8bb8ee263fe",
    claims: [
      { says: "reviews sit together on the business's own page", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
    ],
  },
  "presence_check.result.fill.ai": {
    sha: "34053f646de0",
    claims: [
      { says: "the site is open to search engines and AI answers", check: "vitest:__tests__/AgentReadyFiles.test.js::robots.txt: every group that allows crawling says search yes, AI answers yes, training no (MEH-2109)" },
    ],
  },
  "presence_check.result.fill.maps": {
    sha: "b1f002c490f9",
    claims: [
      { says: "the Google profile tool is in the dashboard", check: () => hasFeature("google_profile") },
      { says: "it compares the profile with the page", check: "pytest:tests/test_meh3641_owner_google_profile.py::test_check_gives_a_verdict_per_row_and_hours_side_by_side" },
    ],
  },
  "presence_check.result.fill.photos": {
    sha: "1cc9f2f0c85d",
    claims: [
      { says: "the page has photos of the business and of its products", check: () => hasFeature("gallery_story", "product_details") },
    ],
  },
  "join.draft.title": {
    sha: "96a93cce86af",
    claims: [
      { says: "we build the page with its products for the business", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
      { says: "each business has its own address on Mehamakor", check: "pytest:tests/test_indexnow.py::TestUrlShapesMatchSitemap::test_producer_with_slug" },
    ],
  },
  // /about for businesses, the questions
  "join.features.media_alt.bakery": { sha: "46a7fe4668fd", noClaim: "names what a picture shows" },
  "join.features.media_alt.page": { sha: "be845b0aafc0", noClaim: "names what a picture shows" },
  "join.features.media_alt.found": { sha: "f4fa0a7a3261", noClaim: "names what a picture shows" },
  "about_business.showcase.shop_alt": { sha: "058e4e4c0f78", noClaim: "names what a picture shows" },
  "about_business.showcase.example_name": { sha: "3e0bf2d597d8", noClaim: "the example page's name" },
  "group_buys_guide.hero_alt": { sha: "83fa626d7b39", noClaim: "names what a picture shows" },
  "group_buys_guide.customer_1_alt": { sha: "effbc24e18c4", noClaim: "names what a picture shows" },
  "group_buys_guide.customer_2_alt": { sha: "a809e92e7326", noClaim: "names what a picture shows" },
  "group_buys_guide.customer_3_alt": { sha: "263c5659b404", noClaim: "names what a picture shows" },
  "group_buys_guide.owner_alt": { sha: "1673a97ab0f8", noClaim: "names what a picture shows" },
  "rescue_guide.hero_alt": { sha: "5ada21b923f0", noClaim: "names what a picture shows" },
  "rescue_guide.customer_1_alt": { sha: "f494cf9ed6f5", noClaim: "names what a picture shows" },
  "rescue_guide.customer_2_alt": { sha: "10c8217dbea5", noClaim: "names what a picture shows" },
  "rescue_guide.customer_3_alt": { sha: "b96b80ed6901", noClaim: "names what a picture shows" },
  "rescue_guide.owner_alt": { sha: "3e9bb93f7592", noClaim: "names what a picture shows" },
  "join.features.media_alt.trust": { sha: "7e06970a8b0a", noClaim: "names what a picture shows" },
  "join.demo.product_name": { sha: "6563ba0b5350", noClaim: "the made-up product on the sample card, marked \"לדוגמה\"" },
  "join.demo.body": {
    sha: "2a66e6d191ec",
    claims: [
      { says: "the business turns orders on, and customers order products", check: () => hasFeature("product_orders", "product_details") },
      { says: "a business is found in search by its product", check: "pytest:tests/test_meh4095_natural_search.py::TestNumber::test_dropdown_finds_a_business_by_its_product" },
    ],
  },

  "pricing.page.closing_heading": {
    sha: "e22605871ddc",
    noClaim: "a question over the signup button",
  },
  "pricing.page.closing_line": {
    sha: "25263740d484",
    claims: [
      { says: "the site is free: a business whose paid tools are closed keeps it", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
    ],
  },
  "pricing.page.h1": {
    sha: "a2c94fae9aa7",
    claims: [
      { says: "the site is free: a business whose paid tools are closed keeps it", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
    ],
  },
  "join.benefits.direct_text": {
    sha: "d9ce5e688502",
    claims: [
      { says: "the contact button opens WhatsApp, a call, or the channel the business chose", check: () => contactHref("whatsapp", SAMPLE)?.includes("wa.me") && contactHref("phone", SAMPLE)?.startsWith("tel:") && Boolean(contactHref("instagram", SAMPLE)) },
      { says: "payment is between the business and the customer: the site never takes it", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
    ],
  },

  "presence_check.ask_ai.label": { sha: "5ffe6ac545f5", noClaim: "a field label" },
  "presence_check.ask_ai.cta": {
    sha: "a203c8c3f092",
    claims: [
      { says: "opens ChatGPT with the question", check: "vitest:__tests__/PresenceCheckLink.test.jsx::the ChatGPT question opens there with her town in it, and sends us nothing" },
    ],
  },
  // Ora's scan of 23/12: 87 of 100, A. No code here holds it: rescan at each release, and change the line if the grade drops.
  "presence_check.result.extra.ai": {
    sha: "2439949f8399",
    claims: [
      { says: "the rating is Ora's: the line opens our public score there", check: "vitest:__tests__/PresenceCheckLink.test.jsx::the ChatGPT gap opens our Ora score, the mentions gap offers a post, and no other card has a second line" },
    ],
  },
  "presence_check.result.extra.mentions": {
    sha: "9e630d61a241",
    claims: [
      { says: "we post about a business on Instagram and Facebook only with its consent", check: "pytest:tests/test_meh3326_social_consent.py::test_registration_stores_consent_only_when_ticked" },
      { says: "the owner gets a ready post to share", check: "vitest:__tests__/ShareKitOwnerMode.test.jsx::renders NO upload button in owner mode, and still offers download + caption" },
    ],
  },
  "presence_check.q.ai.example.bakery": { sha: "13dba6d9552a", noClaim: "an example question to ask ChatGPT" },
  "presence_check.q.ai.example.dairy": { sha: "db74b94f7de9", noClaim: "an example question to ask ChatGPT" },
  "presence_check.q.ai.example.cooking": { sha: "69da7cf72b69", noClaim: "an example question to ask ChatGPT" },
  "presence_check.q.ai.example.other": { sha: "faa0d3529335", noClaim: "an example question to ask ChatGPT" },
  "presence_check.q.ai.area.mine": { sha: "5751588b2094", noClaim: "part of an example question to ask ChatGPT" },
  "presence_check.q.ai.area.city": { sha: "162153448ee2", noClaim: "part of an example question to ask ChatGPT" },
  "presence_check.q.maps.a.yes_reviews": { sha: "efbd11d82f16", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.result.works.ordering": { sha: "664b4f441e70", noClaim: "a strength named from her own answers; it says nothing about the site" },
  "presence_check.q.maps.a.yes_few_reviews": { sha: "610fa19137fb", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.website.a.yes": { sha: "90366fa5c94a", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.website.a.yes_not_mobile": { sha: "8348719096ed", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.reviews.a.many": { sha: "4ff0c4aa7731", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.reviews.a.few": { sha: "bdaae35cdbb4", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.reviews.a.almost_none": { sha: "1f19c0ceace0", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.updates.a.list": { sha: "9826ce7d23f3", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.updates.a.posts_only": { sha: "db811cab0657", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.updates.a.no": { sha: "881e0f7badc9", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.q.reviews.title": { sha: "46b84e5931c8", noClaim: "a question of the check, about her own business; it says nothing about the site" },
  "presence_check.q.updates.title": { sha: "ec76e697f5ae", noClaim: "a question of the check, about her own business; it says nothing about the site" },
  "presence_check.result.works.updates": { sha: "530bf81c4290", noClaim: "a strength named from her own answers; it says nothing about the site" },
  "presence_check.result.gap.updates.posts_only": { sha: "2285f14c6935", noClaim: "a gap named from her own answers; it says nothing about the site" },
  "presence_check.result.gap.updates.no": { sha: "2285f14c6935", noClaim: "a gap named from her own answers; it says nothing about the site" },
  "presence_check.result.gap.website.yes_not_mobile": { sha: "e85390ddb189", noClaim: "a gap named from her own answers; it says nothing about the site" },
  "presence_check.result.fill.updates": {
    sha: "663ce7556771",
    claims: [
      { says: "a short update shows on the business's page", check: "pytest:tests/test_meh4569_producer_posts.py::test_public_payload_carries_live_posts_newest_first" },
      { says: "who saved the business gets a notification on the site", check: "pytest:tests/test_meh4569_producer_posts.py::test_approved_business_fires_the_follower_alert" },
      { says: "someone who turned the updates off is not notified", check: "pytest:tests/test_meh4569_producer_posts.py::test_migration_keeps_fully_quiet_followers_quiet" },
      { says: "a person is told about updates at most once a week", check: "pytest:tests/test_meh4467_updates_reach.py::test_an_update_goes_to_a_person_once_a_week" },
    ],
  },
  "whats_this.primary_channel": {
    sha: "7b76c45d7530",
    claims: [
      { says: "the chosen channel is the big button", check: "vitest:__tests__/ContactChannelsPreview.test.jsx::shows the saved primary channel as the big button" },
      { says: "the channel can be changed", check: "pytest:tests/test_owner_mcp_profile.py::test_contact_details_change_after_confirm" },
    ],
  },
  "whats_this.order_window": {
    sha: "53482ebb2581",
    claims: [
      { says: "the page shows an order status", check: "vitest:__tests__/ProducerHeaderMetaLines.test.jsx::order window: after mount the line renders" },
      { says: "and a strip of the week's days", check: "vitest:__tests__/OrderWindowScheduleBlock.test.jsx::renders the headed block with compressed weekly ranges" },
      { says: "today is marked", check: "vitest:__tests__/OrderWindowScheduleBlock.test.jsx::marks exactly one row as today, and it is the right one" },
      { says: "a branch keeps its own opening hours", check: "pytest:tests/test_owner_mcp_hours.py::test_list_shows_each_place_with_its_hours" },
    ],
  },
  "holiday_pages.order_by": {
    sha: "1c0cc55271ac",
    claims: [
      { says: "the last day to order is the one the business closes orders on", check: "pytest:tests/test_meh4870_holiday_order_by.py::test_a_stated_cutoff_before_a_saturday_holiday" },
      { says: "a line with no hour ends with that day", check: "vitest:__tests__/HolidayOrderBy.test.js::in English" },
    ],
  },
  "holiday_pages.order_by_time": {
    sha: "52dbbdfe6271",
    claims: [
      { says: "the hour is the one orders close at", check: "pytest:tests/test_meh4870_holiday_order_by.py::test_site_orders_count_the_notice_from_the_last_slot" },
      { says: "several areas: the earliest that is still open", check: "pytest:tests/test_meh4870_holiday_order_by.py::test_several_areas_take_the_earliest_still_open" },
    ],
  },
  "holiday_pages.order_closed": {
    sha: "35566816f373",
    claims: [
      { says: "shown only once the moment passed", check: "pytest:tests/test_meh4870_holiday_order_by.py::test_closed_once_the_moment_passes" },
      { says: "a business that never closed is not called closed", check: "pytest:tests/test_meh4870_holiday_order_by.py::test_an_area_with_no_closing_time_is_not_called_closed" },
      { says: "it is the closed line", check: "vitest:__tests__/HolidayOrderBy.test.js::says which lines are closed, for the quieter colour" },
    ],
  },
  "recommend.own.subtitle": {
    sha: "f2ca5cac50cc",
    claims: [
      { says: "we build the shop: an admin fills a draft for the business", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
      { says: "there is a link to the draft that only its holder reads", check: "pytest:tests/test_producer_draft_preview.py::test_holder_of_the_link_reads_the_draft_page" },
      { says: "it goes live only with her recorded approval", check: "pytest:tests/test_producer_draft_preview.py::test_publish_refused_without_the_consent_box" },
    ],
  },
  "seo.group_buys_guide.og_description": {
    sha: "614e69976a9f",
    claims: [
      { says: "a customer joins on the site and the group is funded only at the number the business set", check: "pytest:tests/_test_group_buys_api__p01.py::TestFullLifecycle::test_create_join_fund_cancel_reopen" },
    ],
  },
  "directory.seller.number": {
    sha: "a0e4b585420f",
    claims: [
      { says: "the seller's number is shown once the buyer opens the details", check: "vitest:__tests__/SellerDetails.test.jsx::open: the full seller line and the law line; closing hides them again" },
      { says: "and the server sends it only then", check: "pytest:tests/test_meh3262_order_windows.py::test_the_sellers_number_leaves_only_when_asked_for" },
    ],
  },
  "directory.seller.no_number_yet": {
    sha: "04882d8c0264",
    claims: [
      { says: "an owner with no number on file reads that it is missing", check: "vitest:__tests__/SellerDetails.test.jsx::no number yet (owner's preview): the same link, and «עוד לא הוזן» when open" },
    ],
  },
  "season_page.businesses_note": {
    sha: "5ef471eb2882",
    claims: [
      { says: "some are marked by a person", check: "pytest:tests/test_meh1287_seasonal_module.py::test_a_future_mark_is_in_season" },
      { says: "the rest by what their shop says it sells", check: "pytest:tests/test_meh4406_in_season_unified.py::test_strawberries_are_in_season_in_december" },
    ],
  },
  "season_page.holidays_heading": { sha: "733933e3a143", noClaim: "the heading over the list of holidays" },
};
