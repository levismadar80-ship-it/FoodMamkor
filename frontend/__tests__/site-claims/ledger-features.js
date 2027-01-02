// The claims of the business-features list that this file's neighbour, ledger.js,
// had no room for (file-size-ratchet, 1500 lines).
import { ORDER_STYLES } from "@/lib/order-style";
import { fulfilmentsOffered } from "@/lib/order-sheet";
import serverConstants from "@/lib/server-constants.json";
import he from "@/messages/he.json";
import { readFileSync } from "node:fs";
import path from "node:path";
import { REPO, hasFeature, slot } from "./helpers";

export const FEATURE_CLAIMS = {
  "business_features.more_tools": { sha: "34b67e077d40", noClaim: "a button; its number is counted from the rows it opens" },
  "business_features.more_tools": { sha: "34b67e077d40", noClaim: "a button; its number is counted from the rows it opens" },
  "business_features.groups.page.lead": {
    sha: "a9f3f77a0340",
    claims: [
      { says: "the page reads as an article: products, delivery, place, about, owner, reviews", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
      { says: "we help build it: an admin fills a draft for the business", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
    ],
  },
  "business_features.items.certificate_badges.label": {
    sha: "3c1e3461301e",
    claims: [
      { says: "a business can ask for the badge", check: "pytest:tests/test_meh4159_cert_badges.py::test_owner_may_request_a_certificate_but_not_an_unknown_code" },
      { says: "it shows after the certificate was approved", check: "pytest:tests/test_meh4159_cert_badges.py::test_approved_certificate_shows_with_its_own_expiry" },
      { says: "and not before", check: "pytest:tests/test_meh4159_cert_badges.py::test_pending_certificate_does_not_show" },
    ],
  },
  "business_features.items.kashrut_supervisor.label": {
    sha: "a694291d85b6",
    claims: [
      { says: "the owner sends the document, a listed body or another by name", check: "pytest:tests/test_meh4467_kashrut_supervisor.py::test_the_owner_sends_a_document_and_names_an_unlisted_body" },
      { says: "nothing shows before it was approved, or after it ended", check: "pytest:tests/test_meh4467_kashrut_supervisor.py::test_an_ended_or_unapproved_document_shows_nothing" },
    ],
  },
  "business_features.items.draft_claim.tile_line": {
    sha: "32f442f3be41",
    claims: [
      { says: "we write the draft", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
      { says: "the business approves it: nothing is public before", check: "pytest:tests/test_producer_draft_preview.py::test_the_draft_stays_404_on_the_public_route" },
      { says: "publishing for her needs her recorded consent", check: "pytest:tests/test_producer_draft_preview.py::test_publish_refused_without_the_consent_box" },
    ],
  },
  "business_features.items.faq_answers.label": {
    sha: "b2b04137c48e",
    claims: [
      { says: "the business writes up to 10 answers, and the eleventh is refused", check: () => serverConstants.max_faqs === 10 },
      { says: "the cap is held by the server", check: "pytest:tests/test_meh3506_producer_faqs.py::test_over_the_cap_is_409_in_hebrew" },
      { says: "they show on its page", check: "vitest:__tests__/ResolvedQuestionsParity.test.jsx::sit after the automatic answers and before the WhatsApp questions" },
    ],
  },
  "business_features.items.faq_answers.tip": {
    sha: "d5c7d4a8b32e",
    claims: [
      { says: "delivery and payment are answered from the details", check: "vitest:__tests__/ResolvedQuestionsParity.test.jsx::marks the data-driven rows answered and the chips by channel" },
      { says: "the owner writes the rest", check: "vitest:__tests__/DashboardFaqCard.test.jsx::saves the first question trimmed, lists it and closes the form" },
      { says: "the chat assistant answers from them", check: "pytest:tests/test_meh3506_producer_faqs.py::test_chat_context_carries_question_and_answer" },
    ],
  },
  "business_features.items.punch_card.label": {
    sha: "c5a6032db337",
    claims: [
      { says: "after enough orders a gift is due", check: "pytest:tests/test_punch_card.py::test_the_gift_starts_the_next_card_and_loses_no_stamp" },
    ],
  },
  "business_features.items.punch_card.tip": {
    sha: "f8aa78b95614",
    claims: [
      { says: "the business sets how many orders and what the gift is", check: "pytest:tests/test_punch_card.py::test_a_card_needs_both_answers" },
      { says: "the site counts", check: "pytest:tests/test_punch_card.py::test_one_stamp_a_day_from_the_day_it_was_switched_on" },
      { says: "customers see how many are left", check: "pytest:tests/test_punch_card.py::test_the_buyer_sees_her_card" },
    ],
  },
  "business_features.items.partner_stores.label": {
    sha: "941d9bffdc60",
    claims: [{ says: "\"שמות החנויות שמוכרות גם את המוצרים שלכם\" is a live tool of the page", check: () => hasFeature("partner_stores") }],
  },
  "business_features.items.prepay_deposit.label": {
    sha: "f7372831c151",
    claims: [{ says: "\"תשלום מראש או מקדמה, שעובר ישירות אליכם\" is a live tool of the page", check: () => hasFeature("prepay_deposit") }],
  },
  "business_features.items.cart_reminder.label": {
    sha: "9a5dcb279c6c",
    claims: [
      { says: "a customer can ask for a reminder about an order not sent", check: "vitest:__tests__/CartReminder.test.jsx::a tick turns it on, and a failed save unticks it with an error" },
      { says: "the reminder goes out by email", check: "pytest:tests/test_cart_order_by.py::test_the_email_leaves_it_out" },
    ],
  },
  "business_features.items.restock_alerts.label": {
    sha: "816132cc9843",
    claims: [
      { says: "on a sold-out product a customer asks to be told", check: "vitest:__tests__/RestockControl.test.jsx::signed in: the tap asks once, then shows the waiting line" },
      { says: "when it is back, each one who asked gets one email", check: "pytest:tests/test_meh4000_restock_requests.py::test_back_in_stock_sends_one_email_each_and_only_once" },
    ],
  },
  "business_features.items.staff_accounts.label": {
    sha: "dfef13d66c20",
    claims: [{ says: "\"חשבונות לעובדים, כדי לנהל את ההזמנות יחד\" is a live tool of the page", check: () => hasFeature("staff_accounts") }],
  },
  "business_features.items.standing_orders.label": {
    sha: "6d883b517b31",
    claims: [
      { says: "a standing order is a live tool of the page", check: () => hasFeature("standing_orders") },
      { says: "the customer orders once, and a new order is made every week", check: "pytest:tests/test_meh3933_order_repeats.py::test_when_due_one_order_is_made_and_a_second_run_makes_none" },
    ],
  },
  "business_features.items.weekly_summary.label": {
    sha: "b0acdb7e1ea8",
    claims: [{ says: "\"סיכום שבועי במייל עם הנתונים של העמוד\" is a live tool of the page", check: () => hasFeature("weekly_summary") }],
  },
  "business_features.items.product_details.label": {
    sha: "ae95ad1ea0ed",
    claims: [
      { says: "products with price, ingredients and allergens are a tool of the page", check: () => hasFeature("product_details") },
      { says: "they can be brought in from a sheet", check: "pytest:tests/test_catalog_sheet_door.py::test_connecting_a_sheet_reads_it_and_makes_drafts" },
    ],
  },
  "business_features.items.product_orders.tip": {
    sha: "b832bf1e7bb3",
    claims: [
      { says: "the customer picks products and a pickup or delivery time the business opened", check: () => JSON.stringify(fulfilmentsOffered({ slots: [slot("delivery"), slot("pickup")] }, false)) === '["pickup","delivery"]' },
      { says: "only a time the business opened is accepted", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_slot_the_business_does_not_offer_is_refused" },
      { says: "the business approves from the dashboard", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_confirming_sets_the_final_total_and_a_pickup_code" },
      { says: "or proposes a change", check: "pytest:tests/_test_meh3263_order_route__p02.py::test_a_proposed_change_becomes_the_order_when_the_buyer_accepts" },
      { says: "or declines", check: "pytest:tests/_test_meh3263_order_route__p02.py::test_decline_and_cancel_carry_the_business_note_into_the_log" },
      { says: "or turns on automatic approval, which needs a cap", check: () => ORDER_STYLES.hours.auto_confirm === true },
      { says: "automatic approval without a cap is refused", check: "pytest:tests/test_meh3218_product_orders.py::test_auto_confirm_without_a_slot_cap_is_refused_in_hebrew" },
      { says: "each day has a sheet of what to pack and who collects at each point", check: "vitest:__tests__/OrderDaySheet.test.jsx::many places: a group each, deliveries in driving order" },
      { says: "the customer pays the business directly", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
    ],
  },
  "business_features.items.follower_updates.label": {
    sha: "f748717a0844",
    claims: [
      { says: "new products, events, recipes and group buys each have an alert", check: () => {
        // Source text on purpose: the alert types are a Python table vitest cannot run.
        const src = readFileSync(path.join(REPO, "backend/app/services/alert_sends.py"), "utf8");
        return ["new_product", "new_event", "new_recipe", "new_group_buy"].every((t) => src.includes(`"${t}": "notify_${t}"`));
      } },
      { says: "the alert reaches only those who switched it on", check: "pytest:tests/test_alerts.py::TestFireAlerts::test_only_optedin_rows_for_alert_type_receive" },
      { says: "saving alone switches nothing on", check: "pytest:tests/test_alerts.py::TestGetAlertPrefs::test_no_row_returns_all_false" },
    ],
  },
  "business_features.items.posts.tip": {
    sha: "a571778ccfcd",
    claims: [
      { says: "a post from an approved business alerts its followers", check: "pytest:tests/test_meh4569_producer_posts.py::test_approved_business_fires_the_follower_alert" },
      { says: "the post is on the public page", check: "pytest:tests/test_meh4569_producer_posts.py::test_public_payload_carries_live_posts_newest_first" },
      { says: "the alert reaches only those who switched it on", check: "pytest:tests/test_alerts.py::TestFireAlerts::test_only_optedin_rows_for_alert_type_receive" },
      { says: "saving alone switches nothing on", check: "pytest:tests/test_alerts.py::TestGetAlertPrefs::test_no_row_returns_all_false" },
      { says: "a person is told about updates at most once a week", check: "pytest:tests/test_meh4467_updates_reach.py::test_an_update_goes_to_a_person_once_a_week" },
    ],
  },
  "business_features.groups.page.card_title": {
    sha: "578ca3b78b29",
    claims: [
      { says: "each business has its own address on Mehamakor", check: "pytest:tests/test_indexnow.py::TestUrlShapesMatchSitemap::test_producer_with_slug" },
    ],
  },
  "business_features.groups.page.label": {
    sha: "160fbbdd5011",
    noClaim: "a group label",
  },
  "business_features.groups.page.card_line": {
    sha: "ecdb9376bc65",
    claims: [
      { says: "we build the page with its products for the business", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
    ],
  },
  "business_features.items.draft_claim.label": {
    sha: "1341dbf388ea",
    claims: [
      { says: "we build the page with its products for the business", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
      { says: "the business approves it: nothing is public before", check: "pytest:tests/test_producer_draft_preview.py::test_the_draft_stays_404_on_the_public_route" },
    ],
  },
  "business_features.items.draft_claim.tile_title": {
    sha: "822a0f906cf8",
    claims: [
      { says: "we build the page with its products for the business", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
      { says: "the business approves it: nothing is public before", check: "pytest:tests/test_producer_draft_preview.py::test_the_draft_stays_404_on_the_public_route" },
    ],
  },
  "business_features.groups.found.lead": {
    sha: "e9080f362696",
    claims: [
      { says: "approved business pages are listed in the sitemap for search engines", check: "vitest:__tests__/sitemap.test.js::walks past 100: 150 businesses → 150 Hebrew URLs, no /en twins" },
      { says: "they are listed in llms.txt for AI assistants", check: "vitest:__tests__/LlmsTxtBusinesses.test.js::1 business → one line: name, slug URL, description on one line, city" },
      { says: "the page carries schema.org business data for Google", check: "vitest:__tests__/seo.test.js::uses @type=FoodEstablishment with required fields" },
    ],
  },
  "business_features.groups.insights.lead": {
    sha: "fc9b9a89e7a2",
    claims: [
      { says: "the insights screen offers 7 days, 30 days and \"הכל\"", check: "vitest:__tests__/InsightsPeriodSwitcher.test.jsx::has three periods, 30 days pressed by default, and one 30-day number per card" },
      { says: "switching the period changes the numbers", check: "vitest:__tests__/InsightsPeriodSwitcher.test.jsx::switching the period changes every card, and totals are full numbers (no K)" },
      { says: "the server counts each window from real visits", check: "pytest:tests/test_analytics.py::TestProducerAnalytics::test_analytics_window_counts" },
    ],
  },
  "business_features.items.page_fill.label": {
    sha: "42056f7d0cfa",
    claims: [
      { says: "the owner's own words become a draft of the page fields, nothing saved yet", check: "pytest:tests/test_meh3483_page_fill.py::test_owner_gets_a_draft_and_nothing_is_saved" },
      { says: "only the rows she checked are written, after \"שמירה\"", check: "vitest:__tests__/PageFill.test.jsx::many rows: only the checked ones are written; nothing before «שמירה»" },
    ],
  },
  "business_features.items.owner_assistant.label": {
    sha: "cf5420038e8c",
    claims: [
      { says: "a chat in the dashboard answers questions", check: "vitest:__tests__/OwnerAssistant.test.jsx::sends the screen with the question and links the answer" },
      { says: "a requested change is only a preview", check: "pytest:tests/test_meh2109_owner_assistant_tools.py::test_a_change_is_a_preview_and_saves_nothing" },
      { says: "it is applied when she presses the approve button", check: "pytest:tests/test_meh2109_owner_assistant_tools.py::test_her_button_applies_the_change_once" },
    ],
  },
  "business_features.items.top_product.label": {
    sha: "d8b882e14799",
    claims: [
      { says: "the owner marks one product", check: "vitest:__tests__/ProductsSectionTopProduct.test.jsx::radio semantics: marking B replaces A rather than adding a second" },
      { says: "it is featured at the head of the products, out of the grid", check: "vitest:__tests__/ProducerSectionsProducts.test.jsx::signature with a matching grid product: featured with its photo, deduped from the grid" },
    ],
  },
  "business_features.items.multi_locations.label": {
    sha: "a4e0817be377",
    claims: [
      { says: "one business holds several branches, pickup points and market stands", check: () => hasFeature("multi_locations") },
      { says: "an added point shows on the one public page", check: "pytest:tests/test_admin_locations.py::test_admin_adds_a_pickup_point_and_the_public_page_shows_it" },
      { says: "each location stores its own features, sent to the public page", check: "pytest:tests/test_meh4478_place_features.py::test_the_public_page_reads_the_features" },
      { says: "the features include three accessibility marks", check: "pytest:tests/test_meh4478_place_features.py::test_the_list_is_eight_features_with_three_for_accessibility" },
      { says: "seating and takeaway show on the page in words", check: "vitest:__tests__/PlaceFeatures.test.jsx::one line for the place, in the list's words" },
    ],
  },
  "business_features.items.wa_approval.label": {
    sha: "aee17192330e",
    claims: [
      { says: "approving the business sends it a WhatsApp message", check: "pytest:tests/test_meh_509_pr1_hooks.py::test_approve_fires_approval_template" },
    ],
  },
  "business_features.items.onboarding_emails.label": {
    sha: "e4245ba955a9",
    claims: [
      { says: "tip emails start two days after sign-up", check: "pytest:tests/test_onboarding_followup.py::test_step2_due_after_two_days" },
      { says: "the day-30 email ends the month", check: "pytest:tests/test_onboarding_followup.py::test_step5_variant_a_for_licensed_approved" },
      { says: "and carries the page's real numbers", check: "pytest:tests/test_onboarding_day30_numbers.py::TestNumbers::test_every_row_from_the_real_tables" },
    ],
  },
  "business_features.items.vanity_link.label": {
    sha: "94585e3266ca",
    claims: [
      { says: "the dashboard copies the short /p/ link", check: "vitest:__tests__/DashboardVanityCopy.test.jsx::copy succeeds → the label flips to «הועתק», the link is on the clipboard, no error" },
      { says: "the short link redirects to the business page", check: "vitest:__tests__/VanityRedirectKeepsQuery.test.js::control: a bare vanity URL redirects to /<slug>" },
    ],
  },
  "business_features.items.similar_businesses.label": {
    sha: "44db730677ba",
    claims: [
      { says: "a business page shows businesses of the same category, wherever they are", check: "vitest:__tests__/OtherBusinesses.test.jsx::similar only: the line names the category and claims no area" },
    ],
  },
  "business_features.items.structured_data.label": {
    sha: "65c8b42ef24a",
    claims: [
      { says: "the page carries schema.org business data Google reads", check: "vitest:__tests__/seo.test.js::uses @type=FoodEstablishment with required fields" },
      { says: "its products are in that data", check: "vitest:__tests__/seo.test.js::is an OfferCatalog of Offers wrapping Products; a product with no price is a bare Product (MEH-3973)" },
      { says: "AI assistants get a text twin of the page with products", check: "vitest:__tests__/AgentMarkdownNegotiation.test.js::/<slug>.md carries the page's products and prices, which the catalog row lacks (MEH-4735)" },
    ],
  },
  "business_features.items.structured_data.tip": {
    sha: "92ae2a102f8c",
    claims: [
      { says: "name and details are in structured data", check: "vitest:__tests__/seo.test.js::uses @type=FoodEstablishment with required fields" },
      { says: "place", check: "vitest:__tests__/seo.test.js::includes geo from a locations[] row when Producer.lat/lng are both null" },
      { says: "opening hours", check: "vitest:__tests__/seo.test.js::emits openingHoursSpecification parsed from opening_hours" },
      { says: "products", check: "vitest:__tests__/seo.test.js::is an OfferCatalog of Offers wrapping Products; a product with no price is a bare Product (MEH-3973)" },
      { says: "it happens with no action from the owner: built from the business record", check: "vitest:__tests__/seo.test.js::wraps the output in schema.org @graph (MEH-172 + MEH-452)" },
    ],
  },
  "business_features.items.product_orders.label": {
    sha: "f14dd3399502",
    claims: [
      { says: "customers add products from the business page", check: "vitest:__tests__/OrderCartRows.test.jsx::offers «הוספה» only on products the menu has, and «אזל כרגע» on a sold-out one" },
      { says: "and pick a time the business opened in advance", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_slot_the_business_does_not_offer_is_refused" },
    ],
  },
  "business_features.items.save_share.label": {
    sha: "21893d08604e",
    claims: [
      { says: "a signed-in customer saves the business", check: "vitest:__tests__/FavoriteButton.test.jsx::toggling on writes through to favorites-cache and notifies subscribers" },
      { says: "and shares it", check: "vitest:__tests__/ShareButton.test.jsx::uses navigator.share as the primary path when available" },
    ],
  },
  "business_features.items.offer.tip": {
    sha: "d8e18e68b7c2",
    claims: [
      { says: "the offer is shown with her headline", check: "vitest:__tests__/OfferBadge.test.jsx::badge variant shows the headline beneath the typed sentence" },
      { says: "she sets until when; save needs an expiry", check: "vitest:__tests__/OfferBadge.test.jsx::blocks save until an expiry is set, then sends the offer" },
      { says: "after that date it is gone", check: "pytest:tests/test_producer_offers.py::test_expired_offer_never_leaves_the_api" },
    ],
  },
  "business_features.items.posts.label": {
    sha: "eb75ff1a8044",
    claims: [
      { says: "short updates reach the public page", check: "pytest:tests/test_meh4569_producer_posts.py::test_public_payload_carries_live_posts_newest_first" },
      { says: "and are drawn there", check: "vitest:__tests__/ProducerPosts.test.jsx::one update, closed: a row with the heading, the date and the update's first line" },
    ],
  },
  "business_features.items.views.label": {
    sha: "69661c4496cb",
    claims: [
      { says: "a page visit is recorded", check: "pytest:tests/test_analytics.py::TestViewBeaconEndpoint::test_anonymous_view_beacon_records_one_row" },
      { says: "the owner sees the count per window", check: "pytest:tests/test_analytics.py::TestProducerAnalytics::test_analytics_window_counts" },
    ],
  },
  "business_features.items.search_impressions.label": {
    sha: "8a238bfab961",
    claims: [
      { says: "each on-site search that shows the business is counted", check: "pytest:tests/test_meh4613_search_terms.py::test_a_search_counts_shown_then_a_card_click_and_a_contact" },
      { says: "the owner sees the count per search term (under five is shown without a number)", check: "pytest:tests/test_meh4613_search_terms.py::test_the_owner_sees_terms_with_rare_ones_hidden" },
      { says: "the card words it \"הופעתם\"", check: () => he.dashboard.producer.analytics.search_terms.funnel.startsWith("הופעתם") },
    ],
  },
  "business_features.items.completeness.label": {
    sha: "57bd9c8dde24",
    claims: [
      { says: "a list shows what is still missing", check: "vitest:__tests__/ProfileCompletenessCard.test.jsx::many missing → exactly ONE open row (the first), the rest are plain rows" },
    ],
  },
  "business_features.items.testimonial_screenshots.label": {
    sha: "9d86a1e2b822",
    claims: [
      { says: "screenshots show on the business page", check: "vitest:__tests__/TestimonialShots.test.jsx::many: one card each; a tap opens that screenshot, close returns" },
      { says: "after the site approves them", check: "pytest:tests/test_meh4271_testimonials.py::test_many_public_shows_only_approved_in_upload_order" },
    ],
  },
  "business_features.items.video.label": {
    sha: "9f66994f7f1d",
    claims: [
      { says: "YouTube, Instagram and Facebook links are accepted", check: "pytest:tests/test_meh339_producer_video.py::test_parse_accepts" },
      { says: "the video is public after approval", check: "pytest:tests/test_meh339_producer_video.py::test_admin_approve_makes_it_public" },
      { says: "and plays on the page", check: "vitest:__tests__/VideoChipMeh339.test.jsx::YouTube: no iframe before the tap; the tap opens a youtube-nocookie player" },
    ],
  },
  "business_features.items.product_discounts.label": {
    sha: "ebe3c944e99c",
    claims: [
      { says: "a sale runs until a chosen date, at most 30 days, after 30 days at the regular price", check: "pytest:tests/test_product_sale_price.py::test_the_sale_runs_at_most_30_days" },
      { says: "the order charges the sale price", check: "pytest:tests/test_product_sale_price.py::test_the_menu_and_the_order_charge_the_sale_price" },
      { says: "a better price for several units is charged in the order", check: "pytest:tests/test_product_multi_buy.py::test_the_menu_the_quote_and_the_order_charge_the_deal" },
    ],
  },
  "business_features.items.product_discounts.tip": {
    sha: "27021604b2bb",
    claims: [
      { says: "a lower price next to the regular one, such as 22 instead of 28", check: "vitest:__tests__/ProductSaleField.test.jsx::shows the sale price and the regular one struck, with «במקום»" },
      { says: "a set price for several, such as 3 for 100", check: "pytest:tests/test_product_multi_buy.py::test_the_menu_the_quote_and_the_order_charge_the_deal" },
      { says: "a percent from a quantity up", check: "pytest:tests/test_product_multi_buy.py::test_percent_steps_reach_the_menu_the_quote_and_the_order" },
      { says: "with a cost filled, the form says what is left of one unit while the price is typed", check: "vitest:__tests__/ProductDiscountField.test.jsx::a sale: per unit, next to what is left today" },
      { says: "an offer on the whole order, such as free delivery, is another tool", check: () => hasFeature("offer") && readFileSync(path.join(REPO, "frontend/app/[locale]/producer/dashboard/edit/cards/OffersCard.jsx"), "utf8").includes("\"free_delivery_above\"") },
    ],
  },
  "business_features.items.orders_from_ai.label": {
    sha: "86aace96c8a8",
    claims: [
      { says: "Claude and ChatGPT can connect to the business account", check: "pytest:tests/test_owner_mcp_oauth.py::test_registration_accepts_claude_and_chatgpt_redirects" },
      { says: "orders are managed from there", check: "pytest:tests/test_owner_mcp_orders.py::test_confirm_previews_first_and_applies_only_with_the_token" },
      { says: "and products", check: "pytest:tests/test_owner_mcp_page_writes.py::test_price_and_allergen_change_previews_then_saves" },
    ],
  },
  "business_features.items.orders_from_ai.tip": {
    sha: "0b4bd5587c0d",
    claims: [
      { says: "she can ask which orders are waiting", check: "pytest:tests/test_owner_mcp_orders.py::test_list_orders_shows_her_open_orders_only" },
      { says: "a price change is previewed, and saved only with the preview's token", check: "pytest:tests/test_owner_mcp_page_writes.py::test_delivery_fee_previews_then_saves_only_with_the_token" },
      { says: "the preview says what will change", check: "pytest:tests/test_owner_mcp_orders.py::test_the_preview_says_what_will_be_applied" },
    ],
  },
  "business_features.items.month_summary.label": {
    sha: "189b4a7bede5",
    claims: [
      { says: "the month sums its orders, and what is left after the product costs filled in", check: "pytest:tests/test_order_month_report.py::test_the_month_sums_its_own_orders" },
      { says: "orders with no cost are named beside the figure", check: "vitest:__tests__/OrderMonthCard.test.jsx::orders without a cost are named, with the way to add one" },
    ],
  },
  "business_features.items.order_customers.label": {
    sha: "d49e9600ae3c",
    claims: [
      { says: "one row per customer phone, with how many orders", check: "pytest:tests/test_meh3561_order_customers.py::test_one_row_per_phone_latest_name_count_and_date" },
      { says: "a second order marks a returning customer", check: "vitest:__tests__/OrderCustomers.test.jsx::two orders make a returning customer, with the dual form" },
    ],
  },
  "business_features.items.manual_orders.label": {
    sha: "6e4b8eac79d8",
    claims: [
      { says: "an order taken by phone is added by the owner, already confirmed", check: "pytest:tests/test_meh4200_owner_order.py::test_an_owner_order_is_born_confirmed_with_no_code" },
      { says: "it opens in the same list as site orders", check: "vitest:__tests__/ManualOrder.test.jsx::opens the list that holds the order just added" },
    ],
  },
  "business_features.items.order_calendar.label": {
    sha: "77d87ff9bffb",
    claims: [
      { says: "only confirmed, ready and handed orders reach the feed", check: "pytest:tests/test_order_feed.py::test_only_orders_she_is_handing_over_reach_the_feed" },
      { says: "links for Google and for the iPhone", check: "vitest:__tests__/OrderCalendarFeedCard.test.jsx::webcal: for the iPhone, and Google's subscribe link carries it encoded" },
    ],
  },
  "business_features.items.menu_photo_import.label": {
    sha: "ce3753d7057b",
    claims: [
      { says: "a photo of the menu or price list is read into product rows, nothing saved yet", check: "pytest:tests/test_meh3430_menu_import.py::test_read_returns_rows_and_saves_nothing" },
      { says: "the owner checks the rows and publishes", check: "vitest:__tests__/MenuImport.test.jsx::publish sends the edited rows and reloads the list" },
    ],
  },
  "business_features.items.dish_options.label": {
    sha: "424a6d41d346",
    claims: [
      { says: "the customer picks add-ons on the dish", check: "vitest:__tests__/DishChoiceBlock.test.jsx::adds one line with the sorted option ids and the full price" },
      { says: "each add-on's price is added to the order", check: "pytest:tests/test_meh4572_dish_options.py::test_an_order_line_adds_the_option_prices_and_keeps_a_copy" },
    ],
  },
  "business_features.groups.found.card_line": {
    sha: "aea6e79e700a",
    claims: [
      { says: "on the map and in search: an approved business is public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
      { says: "search by city finds it", check: "pytest:tests/test_search.py::TestProducerSearch::test_matches_producer_city" },
      { says: "a filter like vegan finds a business with a vegan product", check: "pytest:tests/test_dietary_filter.py::test_vegan_filter_returns_producer_with_at_least_one_vegan_product" },
      { says: "Google: every approved business URL is in the sitemap", check: "vitest:__tests__/sitemap.test.js::walks past 100: 150 businesses → 150 Hebrew URLs, no /en twins" },
    ],
  },
  "business_features.groups.return.lead": {
    sha: "da2a6c4dc2be",
    claims: [
      { says: "a weekly order repeats by itself", check: "pytest:tests/test_meh3933_order_repeats.py::test_when_due_one_order_is_made_and_a_second_run_makes_none" },
      { says: "a waiting buyer is mailed when a product is back", check: "pytest:tests/test_meh4000_restock_requests.py::test_back_in_stock_sends_one_email_each_and_only_once" },
    ],
  },
  "business_features.items.discovery.label": {
    sha: "b94ad96216ad",
    claims: [
      { says: "on the map: an approved business is public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
      { says: "on the home page: the daily order brings every business near the top", check: "pytest:tests/test_producers_sort.py::TestDailyOrder::test_every_business_reaches_the_top_half" },
      { says: "search by city finds it", check: "pytest:tests/test_search.py::TestProducerSearch::test_matches_producer_city" },
      { says: "a filter like vegan finds a business with a vegan product", check: "pytest:tests/test_dietary_filter.py::test_vegan_filter_returns_producer_with_at_least_one_vegan_product" },
    ],
  },
  "business_features.items.discovery.tile_line": {
    sha: "b5daaed4008b",
    claims: [
      { says: "search by city finds it", check: "pytest:tests/test_search.py::TestProducerSearch::test_matches_producer_city" },
      { says: "a filter like vegan finds a business with a vegan product", check: "pytest:tests/test_dietary_filter.py::test_vegan_filter_returns_producer_with_at_least_one_vegan_product" },
    ],
  },
  "business_features.items.group_buys.tile_line": {
    sha: "600ca1f63d13",
    claims: [
      { says: "a customer joins on the site and the group is funded only at the number the business set", check: "pytest:tests/_test_group_buys_api__p01.py::TestFullLifecycle::test_create_join_fund_cancel_reopen" },
    ],
  },
  "business_features.items.hours.label": {
    sha: "2449807f45d0",
    claims: [
      { says: "opening hours say whether it is open now", check: "vitest:__tests__/hours.test.js::open: now is within today's window" },
      { says: "order hours are their own set, apart from visiting hours", check: "vitest:__tests__/ProducerHoursSection.test.jsx::orders-only, closed: one section, one «מקבלים הזמנות» set, no location section" },
      { says: "special hours for a date override the week", check: "vitest:__tests__/ExtraHours.test.jsx::a date marked closed in «שעות מיוחדות» hides a 24/7 service that day only" },
      { says: "a service like a self-service fridge has its own hours", check: "vitest:__tests__/ExtraHours.test.jsx::a 24/7 fridge: its name, «פתוח עכשיו» and the 24/7 line" },
    ],
  },
  "business_features.items.qr_code.tile_line": {
    sha: "fda573ba4e65",
    claims: [
      { says: "the code opens the business's own page", check: "vitest:__tests__/BusinessQr.test.js::points at /producer/{id}, not at the slug" },
      { says: "an approved business can download and print it", check: "vitest:__tests__/BusinessQr.test.js::renders the card for an approved, complete business" },
    ],
  },
  "business_features.items.rescue_bags.tile_line": {
    sha: "96e9daddc058",
    claims: [
      { says: "a business publishes a bag for today", check: "pytest:tests/test_rescue.py::TestPublish::test_approved_business_publishes_todays_bag" },
    ],
  },
  "business_features.groups.trust.card_line": {
    sha: "bde30aff1a3d",
    claims: [
      { says: "the badge drops when the licence is no longer valid", check: "pytest:tests/test_meh2520_verification_honesty.py::test_lapsed_licence_drops_the_verified_badge" },
      { says: "a review needs a contact click, an order, a sign-up or the business's link", check: "pytest:tests/test_reviews.py::test_post_review_requires_some_contact_click" },
      { says: "the owner can reply", check: "pytest:tests/test_reviews.py::test_owner_can_reply" },
    ],
  },
  "business_features.items.reviews_contacted.label": {
    sha: "a04c69b11026",
    claims: [
      { says: "a review needs a contact click, an order, a sign-up or the business's link", check: "pytest:tests/test_reviews.py::test_post_review_requires_some_contact_click" },
      { says: "someone who received an order placed on the site can", check: "pytest:tests/test_meh4127_review_ordered_here.py::test_one_review_by_a_buyer_who_received_an_order" },
      { says: "someone who signed up for an event or workshop that took place can", check: "pytest:tests/test_meh4467_review_after_signup.py::test_a_past_signup_opens_the_review" },
      { says: "someone with the business's review link can", check: "pytest:tests/test_reviews.py::TestMeh1428ReviewInviteLink::test_valid_token_passes_gate_and_stores_invite_link_source" },
      { says: "these four are the only ways", check: "pytest:tests/test_meh4821_true_texts.py::test_the_ways_to_prove_contact_are_the_ones_the_texts_name" },
      { says: "the owner can reply", check: "pytest:tests/test_reviews.py::test_owner_can_reply" },
    ],
  },
  "business_features.items.reviews_contacted.tile_title": {
    sha: "f50fa9bffc9e",
    claims: [
      { says: "a review needs a contact click, an order, a sign-up or the business's link", check: "pytest:tests/test_reviews.py::test_post_review_requires_some_contact_click" },
      { says: "someone who received an order placed on the site can", check: "pytest:tests/test_meh4127_review_ordered_here.py::test_one_review_by_a_buyer_who_received_an_order" },
      { says: "someone who signed up for an event or workshop that took place can", check: "pytest:tests/test_meh4467_review_after_signup.py::test_a_past_signup_opens_the_review" },
      { says: "someone with the business's review link can", check: "pytest:tests/test_reviews.py::TestMeh1428ReviewInviteLink::test_valid_token_passes_gate_and_stores_invite_link_source" },
      { says: "these four are the only ways", check: "pytest:tests/test_meh4821_true_texts.py::test_the_ways_to_prove_contact_are_the_ones_the_texts_name" },
    ],
  },
  "business_features.items.reviews_contacted.tile_line": {
    sha: "e1876491ce7e",
    claims: [
      { says: "the owner's reply to a review is saved and answered back", check: "pytest:tests/test_meh4127_review_ordered_here.py::test_owner_reply_answers_with_the_label" },
    ],
  },
  "business_features.items.wa_prefill.label": {
    sha: "22e8b2d03c74",
    claims: [
      { says: "the WhatsApp button's prefilled message says she came through Mehamakor", check: "vitest:__tests__/PrimaryContactButton.test.jsx::whatsapp variant — green button with WhatsApp icon" },
    ],
  },
  // The home page's link to the full list, once its own list is fully open.
  "home.producers.all_businesses": {
    sha: "7d72fee9358f",
    claims: [
      { says: "a filtered list gives no number, since the full page is not the filtered list", check: "vitest:__tests__/HomeFeedBudget.test.jsx::at the cap, filtered: no number, since /producers is not the filtered list" },
    ],
  },
  "home.producers.all_businesses_count": {
    sha: "d7c486be054e",
    claims: [
      { says: "the number is every business, and the link opens the full list", check: "vitest:__tests__/HomeFeedBudget.test.jsx::at the cap, unfiltered: the link names every business" },
    ],
  },
};
