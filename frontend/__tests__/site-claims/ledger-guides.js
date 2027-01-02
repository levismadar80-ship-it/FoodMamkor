/**
 * Module:   site-claims ledger, the owner guides and /about/for-businesses
 * Purpose:  The claims of `guides.*`, `orders_guide.*`, `rescue_guide.*`,
 *           `group_buys_guide.*` and `about_business.*`, and a few entries
 *           ledger.js has no room for, in the shape ledger.js
 *           documents. ledger.js spreads them into SITE_CLAIMS.
 * Touches:  nothing; read by ./ledger.js.
 * Does NOT: cover the other namespaces (ledger.js), but for those few.
 * Related:  frontend/__tests__/site-claims/ledger.js
 * History:  MEH-4407 (split out of ledger.js when it passed 1,500 lines).
 */
import { fulfilmentsOffered } from "@/lib/order-sheet";
import { ORDER_STYLES, ORDER_STYLE_IDS } from "@/lib/order-style";
import { currentPriceList, PRICING_PATH } from "@/lib/pricing";
import { ORDERS_GUIDE_NUMBERS } from "@/lib/orders-guide";
import { sortValuesFor } from "@/lib/producers-sort";
import SHARED from "@/lib/server-constants.json";
import he from "@/messages/he.json";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { contactHref } from "@/lib/contact-method";
import { FRONTEND, REPO, SAMPLE, hasFeature, slot } from "./helpers";

/** The payment answers quote the settings question, its two timings and the customer's button. */
const prepayNames = (/** @type {string} */ quoted) => {
  const info = he.dashboard.producer.payment_info;
  return [info.heading, info.timings.advance, info.timings.deposit, he.prepay.cta].every((name) => quoted.includes(`"${name}"`));
};

export const GUIDE_CLAIMS = {
  "long_wait.reading_site": { sha: "98352a2d2c56", noClaim: "a button's own state while it works" },
  "long_wait.minute": { sha: "9aa180128f95", claims: [{ says: "a reading is cut by a minute", check: "vitest:__tests__/LongWaitNote.test.jsx::every read behind the line is cut by 60 s" }] },
  "long_wait.each_part": { sha: "6f146aec48b9", claims: [{ says: "each part's reading is cut by a minute", check: "vitest:__tests__/LongWaitNote.test.jsx::every read behind the line is cut by 60 s" }] },
  "long_wait.reading_part": { sha: "cc325cd16a30", claims: [{ says: "the number is the request being read, out of all of them", check: "vitest:__tests__/LongWaitNote.test.jsx::menu, three requests: counts the parts, and the minute is for each part" }] },
  "orders_guide.faq_shabbat_a": {
    sha: "10a9d960456d",
    claims: [
      { says: "with the setting on, no day on Shabbat is offered", check: "pytest:tests/test_meh3262_order_windows.py::test_shabbat_hours_are_dropped_only_for_an_observant_business" },
      { says: "with the setting on, no message goes out on Shabbat", check: "pytest:tests/test_meh3296_order_notifications.py::test_an_observant_business_sends_nothing_during_shabbat" },
      { says: "the time to answer stops on Shabbat for everyone", check: "pytest:tests/test_meh3296_order_notifications.py::test_the_answer_clock_stops_for_shabbat" },
    ],
  },
  "about_business.faq.who_can_join.q": { sha: "1186b7cfb449", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.who_can_join.a": {
    sha: "7f5826a1bf63",
    claims: [
      { says: "each kind named here has its own joining page", check: () => ["farm", "bakery", "cakes", "dairy_eggs", "pantry", "cooked", "workshops"].every((kind) => he.join_types[kind]?.h1) },
      { says: "joining is free: a business whose paid tools are closed keeps its page", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
    ],
  },
  "about_business.faq.license.q": { sha: "11a460298baf", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.license.a": {
    sha: "89544267b394",
    claims: [
      { says: "a business without a licence is approved and appears as usual", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
      { says: "a licence or an exemption, once checked, grants \"מאומת\"", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
    ],
  },
  "about_business.faq.price.q": { sha: "a93d5b5cfbaa", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.price.a": {
    sha: "095269a4bfa3",
    claims: [
      { says: "the price is the one the business wrote: an order never takes a price from the customer", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_the_request_cannot_carry_a_price" },
      { says: "the owner sets and changes her prices", check: "pytest:tests/test_owner_mcp_page_writes.py::test_price_and_allergen_change_previews_then_saves" },
    ],
  },
  "about_business.faq.updates.q": { sha: "615c2dc093ff", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.updates.a": {
    sha: "6dc30ff3c68c",
    claims: [
      { says: "\"אזל כרגע\" is one switch on the product", check: "vitest:__tests__/ProductOrderGaps.test.jsx::«אזל כרגע» on sends in_stock false" },
      { says: "the label is the dashboard's own", check: () => he.dashboard.producer.orders.products.sold_out === "אזל כרגע" },
      { says: "only for a business that takes orders on the site: a product off an open menu takes no restock request", check: "pytest:tests/test_meh4000_restock_requests.py::test_not_on_an_open_menu_is_404" },
      { says: "customers who asked get an email when it is back, once", check: "pytest:tests/test_meh4000_restock_requests.py::test_back_in_stock_sends_one_email_each_and_only_once" },
    ],
  },
  "about_business.faq.home.q": { sha: "33377091f0e3", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.home.a": {
    sha: "95643f1d38d7",
    claims: [
      { says: "the business page shows the town, never the street", check: "pytest:tests/test_meh1509_pickup_serialization.py::test_by_slug_never_leaks_pickup_street_address" },
      { says: "\"רק אחרי אישור הזמנה\" is an answer to \"מי רואה את הכתובת?\"", check: () => {
        const f = he.settings.locations.form;
        return hasFeature("map_precision") && f.precision_label === "מי רואה את הכתובת?" && f.precision_confirmed === "רק אחרי אישור הזמנה";
      } },
      { says: "an approximate point keeps its street and its exact pin off the page", check: "pytest:tests/test_meh3610_group_buy_bag_parity.py::test_an_approximate_branch_keeps_its_street_and_pin_off_the_page" },
      { says: "a buyer whose pickup was confirmed gets the full address", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_confirmed_pickup_names_the_public_address" },
      { says: "or only the town when the point is approximate", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_an_approximate_location_gives_the_city_only" },
      { says: "and no address before confirmation", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_no_address_before_confirmation_or_for_a_delivery" },
      { says: "first of three exceptions: a surprise bag's page shows its address to everyone", check: "pytest:tests/test_meh3586_rescue_offer_detail.py::test_an_available_bag_answers_with_the_page_fields" },
      { says: "second: an event page shows the address written in it", check: "vitest:__tests__/EventDetailRedesign.test.jsx::no map point → Waze + Google built from place and city" },
      { says: "third: a group buy page shows an exact pickup point's address", check: "pytest:tests/test_meh3610_group_buy_bag_parity.py::test_create_with_allergens_and_own_branch_shows_both" },
      { says: "\"פרטי המוכר\" shows the address typed for it in the order settings, never a saved home address", check: "pytest:tests/test_meh4467_seller_details.py::test_a_saved_home_address_is_never_the_sellers_address" },
      { says: "a confirmed buyer of an area point gets the address the owner chose to send", check: "pytest:tests/test_meh4467_private_pickup_address.py::test_a_buyer_the_business_confirmed_gets_the_address" },
    ],
  },
  "about_business.faq.branches.q": { sha: "7a38a86706f6", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.branches.a": {
    sha: "f0c167c5d3b6",
    claims: [
      { says: "one page holds every branch, pickup point and market stand", check: () => hasFeature("multi_locations") },
      { says: "the owner adds them from her dashboard", check: "pytest:tests/test_producer_locations_crud.py::test_create_first_location_is_forced_primary" },
      { says: "the public page shows each point", check: "pytest:tests/test_admin_locations.py::test_admin_adds_a_pickup_point_and_the_public_page_shows_it" },
      { says: "the map shows all of a business's points", check: "vitest:__tests__/MapOnePinPerBusiness.test.jsx::many: adds all of its points, and only its" },
    ],
  },
  "about_business.faq.analytics.a": {
    sha: "9d513ed66cca",
    claims: [
      { says: "the dashboard counts this week's page views and contact clicks", check: "pytest:tests/test_insights_previous_period.py::test_previous_windows_count_the_period_just_before" },
      { says: "a visitor's city comes from a signed-in account", check: "pytest:tests/test_analytics.py::TestProducerViewTracking::test_view_beacon_records_city_from_logged_in_user" },
      { says: "the dashboard lists the cities of the visitors", check: "pytest:tests/test_analytics.py::TestProducerAnalytics::test_analytics_top_cities_aggregation" },
      { says: "the dashboard counts the accounts that saved the business", check: "pytest:tests/test_analytics.py::TestProducerAnalytics::test_analytics_follower_counts" },
    ],
  },
  // How Google and Gemini read the web is theirs; no code here holds it (reported).
  "about_business.faq.chatgpt_how": {
    sha: "56a2473a2b97",
    claims: [
      { says: "the site is open to search engines and AI answers", check: "vitest:__tests__/AgentReadyFiles.test.js::robots.txt: every group that allows crawling says search yes, AI answers yes, training no (MEH-2109)" },
      { says: "an order quote from the chat uses the same live prices as the site", check: "pytest:tests/test_meh2109_mcp_orders.py::test_quote_equals_the_sites_quote_route" },
      { says: "the chat hands out the business's own cart link", check: "pytest:tests/test_meh2109_mcp_orders.py::test_quote_hands_out_the_cart_link_of_the_business_page" },
    ],
  },
  "about_business.faq.views_drop.q": { sha: "03ace2919e61", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.views_drop.a": {
    sha: "cf9fbc251fb1",
    claims: [
      { says: "an owner can compare a month with the month before it", check: "pytest:tests/test_insights_previous_period.py::test_previous_windows_count_the_period_just_before" },
    ],
  },
  "about_business.faq.reviews.a": {
    sha: "a013a241f6b2",
    claims: [
      { says: "a review needs a signed-in account", check: "pytest:tests/test_reviews.py::test_post_review_requires_auth" },
      { says: "a review needs a contact click, an order, a sign-up or the business's link", check: "pytest:tests/test_reviews.py::test_post_review_requires_some_contact_click" },
      { says: "someone who received an order placed on the site can", check: "pytest:tests/test_meh4127_review_ordered_here.py::test_one_review_by_a_buyer_who_received_an_order" },
      { says: "someone who signed up for an event or workshop that took place can", check: "pytest:tests/test_meh4467_review_after_signup.py::test_a_past_signup_opens_the_review" },
      { says: "someone with the business's review link can", check: "pytest:tests/test_reviews.py::TestMeh1428ReviewInviteLink::test_valid_token_passes_gate_and_stores_invite_link_source" },
      { says: "these four are the only ways", check: "pytest:tests/test_meh4821_true_texts.py::test_the_ways_to_prove_contact_are_the_ones_the_texts_name" },
      { says: "the owner can reply", check: "pytest:tests/test_reviews.py::test_owner_can_reply" },
      { says: "the team can take a review off the page", check: "pytest:tests/test_reviews.py::test_admin_hide_review" },
      {
        says: "the reasons for removal are the ones the report window offers",
        check: () => ["reason_fake", "reason_abusive", "reason_personal", "reason_irrelevant"].every((r) => Boolean(he.reviews.report[r])),
      },
    ],
  },
  "about_business.faq.similar.q": { sha: "69009793316b", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.similar.a": {
    sha: "b11df2cb4d82",
    claims: [
      { says: "the row is by category, then same town, for every business alike", check: "vitest:__tests__/OtherBusinesses.test.jsx::similar and nearby: ONE row, similar cards first, filled from the area up to 6" },
      {
        says: "nobody pays to appear: no sort the API accepts knows about money",
        check: () => ["daily", "newest", "rating", "distance"].join() === sortValuesFor(true, true).join(),
      },
    ],
  },
  "about_business.faq.visibility.a": {
    sha: "5a8ca7547d6d",
    claims: [
      { says: "the order of the list changes every day and every business is sometimes near the top", check: "pytest:tests/test_producers_sort.py::TestDailyOrder::test_every_business_reaches_the_top_half" },
      {
        says: "nobody pays for a place: no sort the API accepts knows about money",
        check: () => ["daily", "newest", "rating", "distance"].join() === sortValuesFor(true, true).join(),
      },
      { says: "there is a story example and a tool that helps write the story", check: () => hasFeature("gallery_story") },
      { says: "the page is open to Google: it is in the sitemap", check: "vitest:__tests__/sitemap.test.js::asks for pages with limit+offset, and stops on a short page" },
    ],
  },
  "about_business.faq.cost.a": {
    sha: "44ea1c8d08e4",
    claims: [
      { says: "the page is free: a business whose paid tools are closed keeps it", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "a paid sign-up through the site is counted toward the commission", check: "pytest:tests/test_meh3179_billing_ledger.py::TestRegistrations::test_paid_event_signup_is_counted_with_five_percent" },
      { says: "free sign-ups never count toward the fee", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_free_sign_ups_never_reach_the_threshold" },
      { says: "the commission is only on the part above the free amount", check: "pytest:tests/test_meh3180_monthly_statement.py::test_the_commission_is_only_on_the_part_above_the_threshold_and_has_no_cap" },
      { says: "the threshold and the notice are the price list's numbers", check: () => currentPriceList().thresholdPaidBookingsPerMonth > 0 && currentPriceList().noticeDays > 0 },
      { says: "billing cannot start before the written notice is built and recorded", check: "pytest:tests/test_meh3180_billing_state.py::test_the_switch_stays_off_while_a_known_hole_is_open" },
      { says: "the amounts are on the price list page", check: () => PRICING_PATH === "/join/pricing" && existsSync(path.join(FRONTEND, "app/[locale]/join/pricing/page.js")) },
    ],
  },
  // «מספרות על כל עסק חדש ברשתות שלנו» is our practice; no code holds it (reported).
  "about_business.faq.revenue_model.a": {
    sha: "3ab9c883fff7",
    claims: [
      {
        says: "nobody pays for a place: no sort the API accepts knows about money",
        check: () => ["daily", "newest", "rating", "distance"].join() === sortValuesFor(true, true).join(),
      },
      { says: "the commission is on orders placed through the site", check: "pytest:tests/test_meh4320_product_order_ledger.py::test_a_handed_order_counts_once_on_its_confirmed_goods_total" },
      { says: "and on paid sign-ups", check: "pytest:tests/test_meh3179_billing_ledger.py::TestRegistrations::test_experience_signup_is_counted_for_the_hosts_business" },
      { says: "an order the business typed in itself is not charged", check: "pytest:tests/test_meh4320_product_order_ledger.py::test_an_order_the_business_entered_itself_is_not_counted" },
      { says: "nothing is charged today", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "about_business.faq.new_site.a": {
    sha: "a3ba8a412890",
    claims: [
      { says: "the page has the story, photos, products and prices", check: () => hasFeature("gallery_story", "product_details") },
      { says: "one link to send: the business page has an address of its own", check: () => existsSync(path.join(FRONTEND, "app/[locale]/producer/[id]/page.js")) },
      { says: "the page is open to search engines and AI answers", check: "vitest:__tests__/AgentReadyFiles.test.js::robots.txt: every group that allows crawling says search yes, AI answers yes, training no (MEH-2109)" },
      { says: "the dashboard shows views and contact clicks", check: "pytest:tests/test_insights_previous_period.py::test_previous_windows_count_the_period_just_before" },
      { says: "we post about a business on Instagram and Facebook only with its consent", check: "pytest:tests/test_meh3326_social_consent.py::test_registration_stores_consent_only_when_ticked" },
    ],
  },
  // Reported 15/12: «ההרשמה לוקחת כ־3 דקות» is an estimate no code holds.
  "about_business.faq.time.a": {
    sha: "8ee2169bde52",
    claims: [
      { says: "the review promise is counted from the submission, in business days", check: "pytest:tests/test_admin_queue_sla_aging.py::test_weekend_contributes_nothing" },
      { says: "the admin queue turns red at 3 business days waiting", check: "vitest:__tests__/QueueSlaSummary.test.jsx::3 and above are red" },
      { says: "the page answers \"יש משלוח אליי?\" and \"איך מזמינים?\" by itself", check: "vitest:__tests__/ResolvedQuestionsParity.test.jsx::marks the data-driven rows answered and the chips by channel" },
      { says: "there is a vacation mode", check: "vitest:__tests__/ProducerCardOrderWindow.test.jsx::says the business is on vacation, with the return date when there is one" },
    ],
  },

  // /about (shoppers)
  // Reported 15/12: «מקום הכנה נקי, אחסון נכון, ועמידה ברגולציה» is what we
  // ask of a business; no code checks a kitchen.
  "guides.delivery_days.body.s25.i1": {
    sha: "c4c66796d450",
    claims: [
      { says: "the field is named as on the screen, in \"הזמנות באתר\" under \"הגדרות מתקדמות\"", check: () => {
        const s = he.dashboard.producer.orders.settings;
        return s.title === "הזמנות באתר" && s.advanced_cta === "הגדרות מתקדמות" && s.slot_cap.startsWith("כמה הזמנות לכל היותר בכל מועד");
      } },
      { says: "the cap counts per pickup point and per delivery zone", check: "pytest:tests/test_meh4196_cap_per_point.py::test_slot_load_rules" },
      { says: "an order at one point leaves the same hour open at another", check: "pytest:tests/test_meh4196_cap_per_point.py::test_an_order_at_one_point_leaves_the_same_hour_open_at_the_other" },
      { says: "the cap holds for orders approved by hand too", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_the_slot_cap_holds_for_orders_confirmed_by_hand_too" },
    ],
  },

  // /join/orders
  "orders_guide.setup_1_body": {
    sha: "359adc622fcf",
    claims: [
      { says: "in an order the number opens under \"פרטי המוכר\"", check: "vitest:__tests__/SellerDetails.test.jsx::closed: «not a party» and the link are in view, the number is not" },
      { says: "also in a bag, a group buy and a paid sign-up, only once opened", check: "vitest:__tests__/SellerDetails.test.jsx::asks for nothing until it is opened, once, and then shows the seller and the law" },
      { says: "a group buy", check: "pytest:tests/test_meh4467_seller_details.py::test_a_group_buy_names_its_seller_while_it_is_on_sale" },
      { says: "a surprise bag", check: "pytest:tests/test_meh4467_seller_details.py::test_a_bag_names_its_seller_while_it_can_be_reserved" },
      { says: "a paid sign-up", check: "pytest:tests/test_meh4467_seller_details.py::test_a_paid_event_names_its_seller_only_when_asked" },
    ],
  },
  "orders_guide.owner_seen": {
    sha: "063d461ef85b",
    claims: [
      { says: "the customer's order page has that exact line", check: () => he.orders_guide.owner_seen.includes(`"${he.order_status.progress.seen}"`) },
      { says: "a waiting order on the business's screen is reported, one already accepted is not", check: "vitest:__tests__/OrderSeen.test.jsx::sends the pending cards in one request, and an accepted one not at all" },
      { says: "a closed row in \"מחכות לטיפול\" is on the screen too", check: "vitest:__tests__/OrderSeen.test.jsx::counts the closed rows of «מחכות לטיפול» too, not only the open card" },
      { says: "one off the screen is not reported", check: "vitest:__tests__/OrderSeen.test.jsx::sends nothing while the card is off screen" },
      { says: "the customer is told it was seen, and not when", check: "pytest:tests/test_meh4858_order_seen.py::test_one_pending_order_is_stamped_and_the_buyer_is_told" },
    ],
  },
  "orders_guide.styles_title": {
    sha: "70453b76779f",
    claims: [{ says: "there are three ways", check: () => ORDER_STYLE_IDS.length === 3 }],
  },
  "orders_guide.styles_lead": {
    sha: "fa0f4763b0a8",
    claims: [
      { says: "the settings tab carries the name the sentence quotes, and the question is in it", check: () => he.orders_guide.styles_lead.includes(`"${he.dashboard.producer.orders.title}", בלשונית "${he.account.menu.settings}"`) },
      { says: "the dashboard asks \"איך מזמינים אצלכם?\"", check: () => he.dashboard.producer.orders.style.title === "איך מזמינים אצלכם?" },
      { says: "one answer fills the settings", check: "vitest:__tests__/OrderStyleQuestion.test.jsx::a tap fills the settings and every window (many windows); nothing is saved" },
      { says: "each value can still be changed", check: "vitest:__tests__/OrderStyleQuestion.test.jsx::a second tap on the same answer puts back a value she changed" },
    ],
  },
  "orders_guide.owner_auto": {
    sha: "abb6c3a4bff1",
    claims: [
      { says: "at fixed hours the order is approved by itself", check: () => ORDER_STYLES.hours.auto_confirm === true },
      { says: "up to the slot cap", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_auto_confirm_fills_a_slot_up_to_the_cap_and_no_further" },
      { says: "and the business gets a message that there is something to prepare", check: "pytest:tests/test_meh3296_order_notifications.py::test_an_auto_confirmed_order_is_not_announced_as_waiting" },
      { says: "by arrangement it waits for approval", check: () => ORDER_STYLES.coordinated.auto_confirm === false },
      { says: "for delivery the answer leaves auto-approval to the settings", check: () => !("auto_confirm" in ORDER_STYLES.delivery) },
    ],
  },
  "guides.delivery_days.body.s18.i2": {
    sha: "39b2523a129f",
    claims: [
      { says: "a confirmed pickup names the point's address", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_confirmed_pickup_names_the_public_address" },
      { says: "a reminder is set for the day before", check: "pytest:tests/test_meh3296_order_notifications.py::test_confirming_owes_the_buyer_a_message_and_a_day_before_reminder" },
      { says: "not when the order was confirmed too close to its time", check: "pytest:tests/test_meh3296_order_notifications.py::test_an_order_confirmed_close_to_its_slot_gets_no_separate_reminder" },
      { says: "too close is under 26 hours", check: () => readFileSync(path.join(REPO, "backend/app/services/product_order_outbox.py"), "utf8").includes("DAY_BEFORE_MIN_NOTICE = timedelta(hours=26)") },
    ],
  },
  "rescue_guide.customer_2_body": {
    sha: "ed013b973e62",
    claims: [
      { says: "a buyer needs an account", check: () => /^def create_order\([\s\S]*?\n\)/m.exec(readFileSync(path.join(REPO, "backend/app/routers/rescue.py"), "utf8"))?.[0].includes("Depends(require_verified_email)") === true },
      { says: "two bags at most of one offer", check: "pytest:tests/test_rescue.py::TestReserve::test_a_buyer_cannot_hold_more_than_two_bags_of_one_offer" },
    ],
  },
  "orders_guide.faq_no_show_a": {
    sha: "d2e47c00b5af",
    claims: [
      { says: "marking \"הלקוח לא הגיע\" closes the order", check: "pytest:tests/_test_meh3263_order_route__p02.py::test_a_no_show_can_only_be_reported_after_the_slot" },
      { says: "two within the window stop orders from that phone, on the whole site", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_two_recent_no_shows_close_ordering_to_that_phone" },
      { says: "only for a while: an order older than the window does not count", check: () => readFileSync(path.join(REPO, "backend/app/services/product_order_no_show.py"), "utf8").includes("_order_end() >= now - NO_SHOW_WINDOW") },
      { says: "a mark by the staff closes the order and is not counted", check: "pytest:tests/test_undo_no_show.py::test_staff_marks_close_the_order_but_never_block_the_phone" },
    ],
  },
  "orders_guide.owner_wa": {
    sha: "830698c9d285",
    claims: [
      { says: "a waiting order is sent to the owner in these words", check: () => readFileSync(path.join(REPO, "backend/app/services/whatsapp_template_bodies.py"), "utf8").includes("שלום, התקבלה הזמנה חדשה דרך האתר מהמקור.") },
    ],
  },
  "orders_guide.after_wa": {
    sha: "0ac3c0cf2197",
    claims: [
      { says: "the approved order is sent in these words", check: () => readFileSync(path.join(REPO, "backend/app/services/whatsapp_template_bodies.py"), "utf8").includes("שלום, ההזמנה שלכם מבית העסק {{1}} אושרה.") },
    ],
  },
  "orders_guide.customer_3_alt": { sha: "65777876548b", noClaim: "describes the picture beside it" },
  "orders_guide.faq_mcp_q": { sha: "c38c843f0106", noClaim: "a question; its answer carries the claims" },
  "orders_guide.faq_mcp_a": {
    sha: "467355983e62",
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
  "orders_guide.after_steps.day_before.body": {
    sha: "0a360abe8437",
    claims: [
      { says: "approved early enough: a WhatsApp reminder the day before", check: "pytest:tests/test_meh3296_order_notifications.py::test_confirming_owes_the_buyer_a_message_and_a_day_before_reminder" },
      { says: "approved too close to the slot: no separate reminder", check: "pytest:tests/test_meh3296_order_notifications.py::test_an_order_confirmed_close_to_its_slot_gets_no_separate_reminder" },
      { says: "{dayBeforeHours} is the backend's constant", check: () => ORDERS_GUIDE_NUMBERS.dayBeforeHours > 0 },
    ],
  },
  "orders_guide.chip_approve": {
    sha: "e8f36db0d3c6",
    claims: [
      { says: "approval is automatic or by hand, as the business chooses", check: () => ORDER_STYLES.hours.auto_confirm === true && ORDER_STYLES.coordinated.auto_confirm === false },
      { says: "automatic approval needs a cap the business sets", check: "pytest:tests/test_meh3218_product_orders.py::test_auto_confirm_without_a_slot_cap_is_refused_in_hebrew" },
    ],
  },
  "orders_guide.customer_title": { sha: "e9bb669c58ff", noClaim: "a heading over the customer's steps" },
  "orders_guide.customer_1": {
    sha: "cb27c90b5fc0",
    claims: [{ says: "the customer adds products from the business's page", check: "vitest:__tests__/OrderCartRows.test.jsx::offers «הוספה» only on products the menu has, and «אזל כרגע» on a sold-out one" }],
  },
  "orders_guide.customer_2": {
    sha: "3ba447235561",
    claims: [{ says: "the bar shows the total and reads \"להזמנה\"", check: () => he.producer.detail.order_cart.bar.startsWith("להזמנה") && he.producer.detail.order_cart.bar.includes("{total}") }],
  },
  "orders_guide.customer_3": {
    sha: "eafb482c3f70",
    claims: [
      { says: "only a time the business opened is accepted", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_slot_the_business_does_not_offer_is_refused" },
      { says: "pickup or delivery, as the business offers", check: () => JSON.stringify(fulfilmentsOffered({ slots: [slot("delivery"), slot("pickup")] }, false)) === '["pickup","delivery"]' },
    ],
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
  "orders_guide.after_steps.approved.body": {
    sha: "2f0be8195b59",
    claims: [
      { says: "the customer gets it on WhatsApp, and by email with an account", check: "pytest:tests/test_order_message_matrix.py::test_a_guest_is_asked_how_it_was_by_whatsapp" },
      { says: "whoever asked to stop messages gets none", check: "pytest:tests/test_meh3640_optout_all_messages.py::test_after_hasser_a_business_message_is_not_sent" },
    ],
  },
  "orders_guide.after_steps.review.body_review_whatsapp": {
    sha: "b63c99961215",
    claims: [
      { says: "a customer with an account is asked by email, one without by WhatsApp", check: "pytest:tests/test_order_message_matrix.py::test_a_guest_is_asked_how_it_was_by_whatsapp" },
      { says: "a parcel is asked about only after it should have arrived", check: "pytest:tests/test_order_after_hand_over.py::test_a_parcel_is_asked_about_after_the_days_the_business_gave" },
    ],
  },
  "orders_guide.faq_missed_a": {
    sha: "a026f97ba425",
    claims: [
      { says: "every new order is a message to the business, and a reminder is queued", check: "pytest:tests/test_meh3296_order_notifications.py::test_a_new_order_owes_the_business_a_message_and_a_reminder_and_the_buyer_a_word" },
      { says: "an auto-approved order gets no \"waiting\" reminder", check: "pytest:tests/test_meh3296_order_notifications.py::test_an_auto_confirmed_order_is_not_announced_as_waiting" },
      { says: "an unanswered order expires and the customer is told", check: "pytest:tests/test_meh3296_order_notifications.py::test_an_unanswered_request_expires_and_the_buyer_is_told" },
      { says: "unless the customer asked to stop messages", check: "pytest:tests/test_meh3640_optout_all_messages.py::test_after_hasser_a_business_message_is_not_sent" },
      { says: "a custom request has {customAnswerHours} active hours", check: "pytest:tests/test_meh4390_custom_requests.py::test_the_business_has_48_active_hours_to_answer" },
      { says: "the hours are the backend's", check: "vitest:__tests__/OrdersGuidePage.test.jsx::states each number where the copy says, and leaves no placeholder" },
    ],
  },
  "orders_guide.late_body": {
    sha: "fa178f0cb86b",
    claims: [
      { says: "a waiting order gets a reminder after {remindHours}", check: "pytest:tests/test_meh3296_order_notifications.py::test_a_new_order_owes_the_business_a_message_and_a_reminder_and_the_buyer_a_word" },
      { says: "after {answerHours} it expires and the customer is told", check: "pytest:tests/test_meh3296_order_notifications.py::test_an_unanswered_request_expires_and_the_buyer_is_told" },
      { says: "unless the customer asked to stop messages", check: "pytest:tests/test_meh3640_optout_all_messages.py::test_after_hasser_a_business_message_is_not_sent" },
      { says: "a custom request has {customAnswerHours} active hours", check: "pytest:tests/test_meh4390_custom_requests.py::test_the_business_has_48_active_hours_to_answer" },
      { says: "the hours are the backend's", check: "vitest:__tests__/OrdersGuidePage.test.jsx::states each number where the copy says, and leaves no placeholder" },
    ],
  },
  "orders_guide.faq_problem_q": { sha: "f8fbe9aec6d2", noClaim: "a question; the answer under it carries the claims" },
  "orders_guide.faq_problem_a": {
    sha: "2c59d125347d",
    claims: [
      { says: "the order page has a button that writes to the business", check: "vitest:__tests__/OrderProblemHelp.test.jsx::WhatsApp: the button is there at once, with the order in the message" },
      { says: "and under it a link to us, for when it did not answer", check: "vitest:__tests__/OrderProblemHelp.test.jsx::us: the contact form, on the order topic and with the business" },
    ],
  },
  "orders_guide.faq_cancel_a": {
    sha: "2fbe6e41531b",
    claims: [
      { says: "the business can cancel, with or without a short explanation", check: "pytest:tests/_test_meh3263_order_route__p02.py::test_decline_and_cancel_carry_the_business_note_into_the_log" },
      { says: "the order page shows the customer the cancellation and the explanation", check: "vitest:__tests__/OrderCloseReason.test.jsx::cancelled with a note" },
      { says: "the customer gets a message", check: "pytest:tests/test_order_message_matrix.py::test_a_guest_is_asked_how_it_was_by_whatsapp" },
      { says: "unless the customer asked to stop messages", check: "pytest:tests/test_meh3640_optout_all_messages.py::test_after_hasser_a_business_message_is_not_sent" },
    ],
  },
  // «אין שליחים שלנו» states an absence; nothing to run (reported).
  "orders_guide.faq_wolt_a": {
    sha: "e2d152d3bb8d",
    claims: [
      { says: "the price is the business's: an order never takes one from the customer", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_the_request_cannot_carry_a_price" },
      { says: "the customer pays the business directly", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
      { says: "the business chooses pickup, delivery or both", check: () => JSON.stringify(fulfilmentsOffered({ slots: [slot("pickup")] }, false)) === '["pickup"]' },
      { says: "free in the launch period", check: () => currentPriceList().phase === "launch" },
      { says: "the price list is public", check: () => existsSync(path.join(FRONTEND, "app/[locale]/join/pricing/page.js")) },
    ],
  },
  "orders_guide.lead": {
    sha: "d68d92fb637c",
    claims: [
      { says: "the customer orders from the page and picks a time the business opened", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_slot_the_business_does_not_offer_is_refused" },
      { says: "the business picks how: fixed hours, by arrangement, or delivery", check: () => ORDER_STYLE_IDS.join() === "hours,coordinated,delivery" },
      { says: "the customer pays the business directly", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
    ],
  },
  "orders_guide.more_copy_title": {
    sha: "47f6eca67d00",
    claims: [
      { says: "a copy goes out by WhatsApp or email", check: "pytest:tests/test_meh4424_order_destinations.py::test_a_new_order_is_owed_to_each_live_destination_and_the_backup_waits" },
    ],
  },
  "orders_guide.more_copy_body": {
    sha: "86ea7cdcf890",
    claims: [
      { says: "one confirmation, and orders start after it", check: "pytest:tests/test_meh4432_order_destination_verify.py::test_the_email_link_confirms_once" },
      { says: "before it confirms, no order is sent", check: "pytest:tests/test_meh4432_order_destination_verify.py::test_an_owner_add_waits_and_owes_no_order" },
      { says: "every new order reaches it", check: "pytest:tests/test_meh4424_order_destinations.py::test_a_new_order_is_owed_to_each_live_destination_and_the_backup_waits" },
      { says: "or only one pickup point's", check: "pytest:tests/test_meh4424_order_destinations.py::test_a_pickup_point_destination_hears_only_that_points_orders" },
      { says: "or only the deliveries", check: "pytest:tests/test_meh4467_order_scope.py::test_a_courier_address_gets_deliveries_only" },
      { says: "the owner makes the choice on that card", check: "vitest:__tests__/OrderDestinationsCard.test.jsx::2 pickup points: a branch can be added for its own orders" },
      { says: "or only orders that wait after {remindHours} hours", check: "pytest:tests/test_meh4424_order_destinations.py::test_a_new_order_is_owed_to_each_live_destination_and_the_backup_waits" },
      { says: "an answered order is not sent there", check: "pytest:tests/test_meh4424_order_destinations.py::test_the_backup_is_not_sent_once_the_order_was_answered" },
      { says: "a copy gives no access to the site", check: () => {
        const says = (/** @type {string} */ text) => /order_?destination/i.test(text);
        const read = (/** @type {string} */ f) => readFileSync(path.join(REPO, "backend/app", f), "utf8");
        if (["auth.py", "services/order_access.py"].some((f) => says(read(f)))) return false;
        // staff_membership.py may only END the copies, when a business changes
        // hands (MEH-4900): in that one function, and never by adding a row.
        const staff = read("services/staff_membership.py").replace(/^"""[\s\S]*?"""/, "").replace(/^from app\.models\.order_destinations import .*$/m, "");
        const ends = staff.match(/^def end_business_access\([\s\S]*?(?=^def |(?![\s\S]))/m)?.[0] ?? "";
        return says(ends) && !/\bdb\.add|ProducerOrderDestination\(|"active",/.test(ends) && !says(staff.replace(ends, ""));
      } },
    ],
  },
  "orders_guide.after_steps.ready.body": {
    sha: "46419d2ab40b",
    claims: [
      { says: "marking ready sends a WhatsApp", check: "pytest:tests/test_meh4113_ready_email.py::test_marking_ready_owes_an_account_buyer_the_whatsapp_and_no_email" },
      { says: "an email instead, only when WhatsApp cannot reach a buyer with an account", check: "pytest:tests/test_meh4345_whatsapp_only_ready_closed.py::test_a_whatsapp_that_cannot_reach_her_falls_back_to_the_email" },
      { says: "without an account there is no email", check: "pytest:tests/test_meh4345_whatsapp_only_ready_closed.py::test_a_guest_has_no_email_to_fall_back_to" },
      { says: "a delivery has no such step", check: "pytest:tests/test_meh4034_delivery_no_ready.py::test_a_delivery_cannot_be_marked_ready" },
    ],
  },
  "recommend.success_wants_update": {
    sha: "a54482febd64",
    claims: [
      { says: "the update is an email, sent once the business has joined", check: "pytest:tests/test_business_suggestions.py::TestThankSuggester::test_happy_path_sends_and_stamps" },
      { says: "and not before", check: "pytest:tests/test_business_suggestions.py::TestThankSuggester::test_409_when_the_business_is_not_registered_yet" },
    ],
  },
  // «חיבור אוטומטי … עוד לא קיים» states an absence; nothing to run.
  "orders_guide.more_courier_body": {
    sha: "77425f3b4ef4",
    claims: [
      { says: "the buyer's address and phone are in the email copy, and not in the WhatsApp one", check: "pytest:tests/test_meh4424_order_destinations.py::test_a_delivery_copy_shows_the_address_and_phone_by_mail_only" },
      { says: "\"רק משלוחים\" sends every delivery and no pickup", check: "pytest:tests/test_meh4467_order_scope.py::test_a_courier_address_gets_deliveries_only" },
      { says: "the owner can choose it", check: "vitest:__tests__/OrderDestinationsCard.test.jsx::pickup at her address plus deliveries: a courier row changes to deliveries only" },
      { says: "nothing before the courier confirms", check: "pytest:tests/test_meh4432_order_destination_verify.py::test_an_owner_add_waits_and_owes_no_order" },
    ],
  },
  "orders_guide.more_staff_body": {
    sha: "4477e0fecc8b",
    claims: [
      { says: "the owner chooses which orders and pickup codes each one sees", check: "pytest:tests/test_meh4467_order_scope.py::test_staff_see_only_their_orders" },
      { says: "the codes too", check: "pytest:tests/test_meh4467_order_scope.py::test_todays_bag_codes_follow_the_branch" },
      { says: "up to {maxStaff} people, and the number is the backend's", check: "vitest:__tests__/OrdersGuidePage.test.jsx::names three ways to share the orders, at #more" },
      { says: "a member joins with an account of her own", check: "pytest:tests/test_producer_staff.py::test_accept_makes_the_person_staff_and_me_says_so" },
      { says: "she sees the orders and moves them", check: "pytest:tests/test_producer_staff.py::test_staff_sees_and_moves_their_business_orders" },
      { says: "she marks an order paid", check: "pytest:tests/test_meh3962_order_paid.py::test_active_staff_may_mark_and_a_stale_closed_order_is_404" },
      { says: "she cannot change the business's settings", check: "pytest:tests/test_producer_staff.py::test_staff_is_refused_everything_but_the_orders" },
      { says: "for bags and group buys she sees today's codes, with \"נמסר\" only", check: "vitest:__tests__/StaffOrdersPageCodes.test.jsx::«היום» shows the group buy's and the bag's codes, open, with «נמסר» only" },
      { says: "she cannot mark a bag no-show or paid", check: "pytest:tests/test_meh4461_staff_hand_over.py::TestSurpriseBag::test_staff_cannot_mark_paid" },
      { says: "she cannot mark a group-buy no-show", check: "pytest:tests/test_meh4461_staff_hand_over.py::TestGroupBuy::test_staff_cannot_mark_a_no_show" },
    ],
  },
  "orders_guide.owner_wa_label": {
    sha: "6f54b1d98663",
    claims: [{ says: "a waiting order is a WhatsApp message and an email", check: "pytest:tests/test_meh3296_order_notifications.py::test_a_new_order_owes_the_business_a_message_and_a_reminder_and_the_buyer_a_word" }],
  },

  // the presence check
  "rescue_guide.customer_after": {
    sha: "e746fea015db",
    claims: [
      { says: "a bag for today alerts the people who saved the business", check: "pytest:tests/test_meh3117_rescue_alert.py::TestTrigger::test_a_bag_for_today_fires_once_with_the_approved_copy" },
      { says: "a single item does too, by name", check: "pytest:tests/test_meh3117_rescue_alert.py::TestTrigger::test_a_single_item_is_named_in_the_alert" },
      { says: "at most one a week", check: "pytest:tests/test_tov_shenishar_alert_week_cap.py::test_a_rescue_alert_three_days_ago_blocks_the_next_one" },
      {
        // Source text on purpose: vitest does not run the Python, and no test
        // holds this one; the routine's job must never reach the alert.
        says: "a bag the weekly routine publishes sends no alert",
        check: () => !/rescue_alert|fire_alerts/.test(readFileSync(path.join(REPO, "backend/app/services/rescue_schedule.py"), "utf8")),
      },
      { says: "the alert reaches only those who switched it on", check: "pytest:tests/test_alerts.py::TestFireAlerts::test_only_optedin_rows_for_alert_type_receive" },
      { says: "saving alone switches nothing on", check: "pytest:tests/test_alerts.py::TestGetAlertPrefs::test_no_row_returns_all_false" },
    ],
  },

  // ── MEH-4406 follow-up: the strings the staging merge of 15/12 (evening) added or changed ──

  // the business-features list
  "about_business.faq.difference.a": {
    sha: "02a8d5c5da04",
    claims: [
      { says: "each business has a page of its own with its story and photos", check: () => hasFeature("gallery_story") && existsSync(path.join(FRONTEND, "app/[locale]/producer/[id]/page.js")) },
      { says: "no algorithm picks who is seen: the default order changes every day and every business reaches the top", check: "pytest:tests/test_producers_sort.py::TestDailyOrder::test_every_business_reaches_the_top_half" },
      { says: "we remove a business on request: the admin deletes it", check: "pytest:tests/test_admin_delete_producer.py::test_admin_delete_self_registered_producer_unlinks_fk" },
    ],
  },
  "about_business.faq.new_site.q": { sha: "3c78cd87e68e", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.revenue_model.q": { sha: "6edb0d77776a", noClaim: "a question; its answer carries the claims" },
  "guides.seasonal_calendar.body.s4.i0": {
    sha: "cd9089924930",
    claims: [
      { says: "the dashboard reminder starts 28 days before a holiday", check: "vitest:__tests__/holidays.test.js::the owner's hint reaches Purim 28 days ahead, a week before the shelf" },
      { says: "the dashboard draws that reminder", check: () => /getUpcomingHoliday\(\)/.test(readFileSync(path.join(FRONTEND, "app/[locale]/producer/dashboard/page.js"), "utf8")) },
    ],
  },
  // Sukkot's shelf opens later than three weeks: Rosh Hashana holds the slot until it ends (reported).
  "guides.seasonal_calendar.body.s4.i1": {
    sha: "dfcb19b4da6a",
    claims: [
      { says: "the home shelf opens 21 days before a holiday", check: "vitest:__tests__/holidays.test.js::announces Tu BiShvat (23/01/27) on 02/01/27, 21 days ahead, and not on 01/01/27" },
      { says: "each holiday lists its own category: oil on Chanuka, dairy on Shavuot", check: "vitest:__tests__/holidays.test.js::maps each holiday to its category, and pesach to none" },
      { says: "a business outside the category gets in when its text names the holiday product", check: "vitest:__tests__/HomeHolidayShelf.test.jsx::2 in the category + the free text → fills with the business that names «שמן זית», never the one with the words apart" },
    ],
  },
  "orders_guide.faq_staff_a": {
    sha: "92b3aca39357",
    claims: [
      { says: "{maxStaff} is the server's cap", check: () => ORDERS_GUIDE_NUMBERS.maxStaff === Number(/^MAX_STAFF = (\d+)/m.exec(readFileSync(path.join(REPO, "backend/app/limits.py"), "utf8"))?.[1]) },
      { says: "an invite past the cap is refused", check: "pytest:tests/test_producer_staff.py::test_a_sixth_live_invite_is_refused" },
      { says: "they are invited by email and accept", check: "pytest:tests/test_producer_staff.py::test_accept_makes_the_person_staff_and_me_says_so" },
      { says: "they handle the orders", check: "pytest:tests/test_producer_staff.py::test_staff_sees_and_moves_their_business_orders" },
      { says: "and the hand-overs", check: "pytest:tests/test_meh4461_staff_hand_over.py::TestSurpriseBag::test_staff_hand_a_bag_over" },
      { says: "they are refused everything else, settings included", check: "pytest:tests/test_producer_staff.py::test_staff_is_refused_everything_but_the_orders" },
    ],
  },
  "about_business.faq.google_how": {
    sha: "3b045461a7d2",
    claims: [
      { says: "the business page links its category page when the category clears the threshold", check: "vitest:__tests__/ProducerDetailCategoryLinks.test.jsx::MEH-4605: the category page when the server's count clears the gate — crumb and header alike" },
      { says: "every approved business is listed in the sitemap", check: "vitest:__tests__/sitemap.test.js::walks past 100: 150 businesses → 150 Hebrew URLs, no /en twins" },
      { says: "robots.txt hands the sitemap to Google", check: () => /^Sitemap: https:\/\/mehamakor\.co\.il\/sitemap\.xml$/m.test(readFileSync(path.join(FRONTEND, "public/robots.txt"), "utf8")) },
      { says: "the sitemap is rebuilt on an hourly cache", check: () => /cacheLife\("hours"\)/.test(readFileSync(path.join(FRONTEND, "app/sitemap.js"), "utf8")) },
      { says: "an area page of a type exists and lists it once there are enough businesses", check: () => /counts\.cell\(category\.id, key\) >= REGION_PAGE_MIN\)\.map\(\(key\) => regionPagePath\(category\.slug, key\)\)/.test(readFileSync(path.join(FRONTEND, "app/sitemap.js"), "utf8")) },
    ],
  },
  "guides.product_photography.subtitle": {
    sha: "bea287c5e1d0",
    claims: [
      { says: "the business photos (gallery) lead the business's page, above the sections", check: () => { const s = readFileSync(path.join(FRONTEND, "app/[locale]/producer/[id]/ProducerDetail.jsx"), "utf8"); const g = s.indexOf("<ImageGallery"); return g > -1 && g < s.indexOf("<ProducerSections"); } },
    ],
  },
  "guides.product_photography.body.s3": {
    sha: "5305572f9313",
    claims: [
      { says: "the business photos (gallery) lead the business's page, above the sections", check: () => { const s = readFileSync(path.join(FRONTEND, "app/[locale]/producer/[id]/ProducerDetail.jsx"), "utf8"); const g = s.indexOf("<ImageGallery"); return g > -1 && g < s.indexOf("<ProducerSections"); } },
    ],
  },
  "guides.product_photography.body.s4": {
    sha: "ad8ba48ae873",
    claims: [
      { says: "a product's photo shows in the page's product list", check: "vitest:__tests__/ProducerSectionsProducts.test.jsx::card WITH image renders the photo, no placeholder, name in body" },
      { says: "and in the order form", check: "vitest:__tests__/OrderSheetLines.test.jsx::many lines: a photo line shows the photo, decorative; a failed photo falls back to the initial" },
      { says: "the business photos (gallery) lead the business's page, above the sections", check: () => { const s = readFileSync(path.join(FRONTEND, "app/[locale]/producer/[id]/ProducerDetail.jsx"), "utf8"); const g = s.indexOf("<ImageGallery"); return g > -1 && g < s.indexOf("<ProducerSections"); } },
    ],
  },
  "guides.product_pricing.body.s0.i4": {
    sha: "f1ecc2775023",
    claims: [
      { says: "the page prints the unit a price is for", check: "vitest:__tests__/ProductPriceUnit.test.jsx::per pack (MEH-3474) adds «למארז»" },
      { says: "the page shows the delivery fee and the free-delivery threshold", check: "vitest:__tests__/DeliveryBlock.test.jsx::MEH-1577 (1/6) both values → one combined line" },
      { says: "the page shows the delivery minimum", check: "vitest:__tests__/DeliveryTermsMeh3511.test.jsx::Cardinal: «עד 5 ימי עסקים», the minimum, and the express zone on its own terms" },
    ],
  },
  "guides.product_pricing.body.s4": {
    sha: "6ee1fed9caf2",
    noClaim: "advice on how to answer a price objection; says nothing about what the site does",
  },
  "guides.getting_found.subtitle": {
    sha: "fd193c3b0134",
    noClaim: "a lead-in that promises advice; says nothing about what the site does",
  },
  "guides.getting_found.body.s0.i1": {
    sha: "f951e79de872",
    claims: [
      { says: "each business has a short link", check: () => hasFeature("vanity_link") },
      { says: "\"כלים\" has the \"שיתוף\" tile", check: "vitest:__tests__/DashboardSharePlacement.test.jsx::approved: «כלים» has the «שיתוף» tile and no QR card or share kit of its own" },
      { says: "the labels are \"כלים\" and \"שיתוף\"", check: () => he.dashboard.producer.nav.tools === "כלים" && he.share.quiet_label === "שיתוף" },
      { says: "the share page holds the link and the QR", check: "vitest:__tests__/DashboardSharePlacement.test.jsx::three tabs, «קישור ו־QR» selected; the link, the QR and «הלינק בכל מקום» are in its panel" },
    ],
  },
  "guides.getting_found.body.s0.i3": {
    sha: "fbcb7c4236c8",
    claims: [
      { says: "\"תובנות\" and \"7 ימים\" are the screen's labels", check: () => he.dashboard.producer.nav.insights === "תובנות" && he.dashboard.producer.insights_period.last_7d === "7 ימים" },
      { says: "a period choice compares with the period before it", check: "vitest:__tests__/InsightsPeriodSwitcher.test.jsx::each card reads its own metric's previous window for the chosen period" },
      { says: "the previous window is the period just before", check: "pytest:tests/test_insights_previous_period.py::test_previous_windows_count_the_period_just_before" },
    ],
  },
  "guides.getting_found.body.s0.i4": {
    sha: "315b9d3204ef",
    claims: [
      { says: "photos, story, products, workshops and reviews each have a short guide", check: () => ["product_photography", "business_story", "product_pricing", "events_workshops", "asking_for_reviews"].every((g) => Boolean(he.guides[g]?.title)) },
      { says: "the page has products, story and reviews", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
    ],
  },
  "guides.seasonal_calendar.subtitle": {
    sha: "273763030377",
    noClaim: "advice about when shoppers look and when to be ready; says nothing about what the site does",
  },
  "guides.seasonal_calendar.body.s0.i2": {
    sha: "c3f5f086112f",
    claims: [
      { says: "\"כלים\" has the \"שיתוף\" tile", check: "vitest:__tests__/DashboardSharePlacement.test.jsx::approved: «כלים» has the «שיתוף» tile and no QR card or share kit of its own" },
      { says: "the labels are \"כלים\" and \"שיתוף\"", check: () => he.dashboard.producer.nav.tools === "כלים" && he.share.quiet_label === "שיתוף" },
      { says: "the share page holds the QR card", check: "vitest:__tests__/DashboardSharePlacement.test.jsx::approved: the share page holds the QR card and the share kit" },
      { says: "the share page holds the link and the QR", check: "vitest:__tests__/DashboardSharePlacement.test.jsx::three tabs, «קישור ו־QR» selected; the link, the QR and «הלינק בכל מקום» are in its panel" },
    ],
  },
  "guides.delivery_days.subtitle": {
    sha: "18a7d0b88363",
    claims: [
      { says: "each pickup point has its own row on the page", check: "vitest:__tests__/DeliveryBlock.test.jsx::MEH-1512: renders a row per pickup location — label, city subline, hours, Waze nav" },
      { says: "a point shows its days, order cutoff and next pickup", check: "vitest:__tests__/PickupSchedule.test.jsx::one day: own cutoff and next pickup tomorrow, the day said once" },
      { says: "delivery areas show under their days", check: "vitest:__tests__/DeliveryBlock.test.jsx::MEH-1305 A: 2+ distinct days group under day headers" },
    ],
  },
  "guides.delivery_days.body.s4": {
    sha: "e4923edb2c0c",
    noClaim: "a section heading; the paragraph under it carries the claims",
  },
  "guides.business_story.body.s0.i4": {
    sha: "576eb5e9cadb",
    claims: [
      { says: "the description holds the number of letters the guide names", check: () => he.guides.business_story.body.s0.i4.includes(`${SHARED.business_description_max} תווים`) },
    ],
  },
  "guides.delivery_days.body.s5": {
    sha: "dd56d50add54",
    claims: [
      { says: "the public page payload carries no street address", check: "pytest:tests/test_meh1509_pickup_serialization.py::test_by_slug_never_leaks_pickup_street_address" },
      { says: "the question and its two answers carry the names the step quotes", check: () => ["precision_label", "precision_exact", "precision_confirmed"].every((k) => he.guides.delivery_days.body.s5.includes(`"${he.settings.locations.form[k]}"`)) },
      { says: "an approximate location keeps its street and pin off the page", check: "pytest:tests/test_meh3610_group_buy_bag_parity.py::test_an_approximate_branch_keeps_its_street_and_pin_off_the_page" },
      { says: "no address before the order is confirmed", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_no_address_before_confirmation_or_for_a_delivery" },
      { says: "after confirmation the customer sees the address", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_the_status_page_carries_the_address_once_confirmed" },
      { says: "with \"רק אחרי אישור הזמנה\" a confirmed buyer gets the address", check: "pytest:tests/test_meh4467_private_pickup_address.py::test_a_buyer_the_business_confirmed_gets_the_address" },
      { says: "an automatic confirmation does not send it", check: "pytest:tests/test_meh4467_private_pickup_address.py::test_an_order_confirmed_automatically_does_not_get_it" },
    ],
  },
  "guides.delivery_days.body.s14": {
    sha: "ea28e84810b5",
    claims: [
      { says: "a city outside every zone keeps the shared settings", check: "pytest:tests/test_meh4207_zone_days.py::test_a_city_outside_the_zone_keeps_the_shared_hours" },
      { says: "area days show on the page", check: "vitest:__tests__/DeliveryBlock.test.jsx::MEH-1305 A: 2+ distinct days group under day headers" },
      { says: "the order form shows only the hours that reach the customer's city", check: "vitest:__tests__/OrderSheetZoneDays.test.jsx::then shows only the hours that reach that city" },
      { says: "on the city's delivery days only", check: "pytest:tests/test_meh4207_zone_days.py::test_a_city_with_delivery_days_takes_shared_hours_on_those_days_only" },
      { says: "a zone with hours of its own takes only those", check: "pytest:tests/test_meh4207_zone_days.py::test_a_zone_with_its_own_hours_takes_only_those" },
      { says: "the quoted names are the screen's labels", check: () => { const w = he.dashboard.producer.orders.windows; return w.title === "מתי מוסרים הזמנות" && w.delivery === "משלוח" && w.zones_title === "שעות לפי אזור משלוח" && w.zone_own_hours === "שעות אחרות לאזור הזה"; } },
    ],
  },
  "guides.delivery_days.body.s18.i0": {
    sha: "5ba4f8a2a8f0",
    claims: [
      { says: "each pickup point has its own row on the page", check: "vitest:__tests__/DeliveryBlock.test.jsx::MEH-1512: renders a row per pickup location — label, city subline, hours, Waze nav" },
      { says: "a point shows its days, order cutoff and next pickup", check: "vitest:__tests__/PickupSchedule.test.jsx::one day: own cutoff and next pickup tomorrow, the day said once" },
    ],
  },
  "guides.delivery_days.body.s21.i1": {
    sha: "384e02ed5b3e",
    claims: [
      { says: "a point shows its days, order cutoff and next pickup", check: "vitest:__tests__/PickupSchedule.test.jsx::one day: own cutoff and next pickup tomorrow, the day said once" },
      { says: "with several points the customer picks one, with its date, before WhatsApp", check: "vitest:__tests__/HandoverChooser.test.jsx::open: one row per option, soonest first, each with its date" },
      { says: "the WhatsApp message names the point and date", check: "vitest:__tests__/HandoverChooser.test.jsx::a row opens WhatsApp naming that point and date" },
      { says: "the example is the message the site writes", check: () => he.handover_choice.wa_pickup_dated.startsWith("אשמח להזמין לאיסוף ב״{place}״ ב{date}") },
    ],
  },
  "guides.whatsapp_replies.body.s0.i4": {
    sha: "40f01754b910",
    claims: [
      { says: "each business has a short link", check: () => hasFeature("vanity_link") },
      { says: "\"כלים\" has the \"שיתוף\" tile", check: "vitest:__tests__/DashboardSharePlacement.test.jsx::approved: «כלים» has the «שיתוף» tile and no QR card or share kit of its own" },
      { says: "the labels are \"כלים\" and \"שיתוף\"", check: () => he.dashboard.producer.nav.tools === "כלים" && he.share.quiet_label === "שיתוף" },
      { says: "the share page holds the link and the QR", check: "vitest:__tests__/DashboardSharePlacement.test.jsx::three tabs, «קישור ו־QR» selected; the link, the QR and «הלינק בכל מקום» are in its panel" },
    ],
  },
  "guides.whatsapp_replies.body.s2": {
    sha: "8dea73b2df65",
    claims: [
      { says: "a product's photo shows in the page's product list", check: "vitest:__tests__/ProducerSectionsProducts.test.jsx::card WITH image renders the photo, no placeholder, name in body" },
      { says: "products show their price on the page", check: "vitest:__tests__/ProductPriceUnit.test.jsx::per unit shows the price alone, as before" },
      { says: "a workshop is listed on the page of its business", check: "vitest:__tests__/ProducerActivities.test.jsx::events and experiences render as ONE list, sorted by date, without the business name" },
    ],
  },
  "guides.whatsapp_replies.body.s4": {
    sha: "598400ba1068",
    claims: [
      { says: "a product's photo shows in the page's product list", check: "vitest:__tests__/ProducerSectionsProducts.test.jsx::card WITH image renders the photo, no placeholder, name in body" },
      { says: "products show their price on the page", check: "vitest:__tests__/ProductPriceUnit.test.jsx::per unit shows the price alone, as before" },
      { says: "a workshop is listed on the page of its business", check: "vitest:__tests__/ProducerActivities.test.jsx::events and experiences render as ONE list, sorted by date, without the business name" },
    ],
  },
  "guides.whatsapp_replies.body.s6.i0": {
    sha: "2dd29acd89ae",
    claims: [
      { says: "a product's photo shows in the page's product list", check: "vitest:__tests__/ProducerSectionsProducts.test.jsx::card WITH image renders the photo, no placeholder, name in body" },
      { says: "products show their price on the page", check: "vitest:__tests__/ProductPriceUnit.test.jsx::per unit shows the price alone, as before" },
    ],
  },
  "guides.whatsapp_replies.body.s6.i4": {
    sha: "78e9c1e80c5a",
    claims: [
      { says: "a customer who contacted the business can leave a review", check: "pytest:tests/test_reviews.py::test_post_review_success" },
      { says: "reviews show on the page", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
    ],
  },
  "guides.events_workshops.body.s0.i4": {
    sha: "389ff337a3af",
    claims: [
      { says: "an experience the check approved goes live at once", check: "pytest:tests/test_meh4150_auto_publish.py::TestExperienceCreate::test_real_approved_publishes_with_no_admin_line" },
      { says: "anything short of a real approval waits for the team", check: "pytest:tests/test_meh4150_auto_publish.py::TestExperienceCreate::test_short_of_real_approved_waits_for_admin" },
      { says: "an experience of a business not approved yet is not on the site", check: "pytest:tests/_test_experiences__p01.py::TestPublicVisibilityRequiresApprovedBusiness::test_pending_business_experience_absent_from_listing" },
      { says: "nor is its event", check: "pytest:tests/test_meh1161_event_producer_gate.py::TestListEventsProducerGate::test_pending_producer_event_hidden_from_anon" },
    ],
  },
  "guides.events_workshops.body.s7": { sha: "57c1d1e93a6b", noClaim: "a heading" },
  "guides.events_workshops.body.s9": { sha: "1dc432f0078e", noClaim: "a heading" },
  "guides.events_workshops.body.s8.i0": {
    sha: "edb7348f4155",
    claims: [
      { says: "a running event's row leads to its customer view", check: "vitest:__tests__/ManageEventsPage.test.jsx::each running event leads to its customer view; a cancelled or past one does not" },
      { says: "and a workshop's row", check: "vitest:__tests__/OwnerListsActiveFirst.test.jsx::a running workshop leads to its customer view; a cancelled or past one does not" },
      { says: "the owner cannot sign up from it", check: "vitest:__tests__/ItemPreview.test.jsx::the owner sees the strip and cannot sign up" },
    ],
  },
  "guides.events_workshops.body.s8.i1": {
    sha: "439898def940",
    claims: [
      { says: "name, phone and email are enough: a visitor with no account signs up", check: "pytest:tests/test_meh2763_registrations.py::TestEventSignup::test_signup_is_stored_and_both_emails_queued" },
      { says: "a sign-up is for one to ten people", check: "pytest:tests/test_meh3315_party_size_attendance.py::test_party_size_is_one_to_ten" },
    ],
  },
  "guides.events_workshops.body.s8.i2": {
    sha: "a14c5c10050b",
    claims: [
      { says: "the visitor gets a confirmation email", check: "pytest:tests/test_meh2763_registrations.py::TestEventSignup::test_signup_is_stored_and_both_emails_queued" },
      { says: "a reminder goes out the day before", check: "pytest:tests/test_meh3312_registration_reminder.py::test_tomorrows_event_reminds_each_registrant_once" },
      { says: "also for each date of a workshop with dates", check: "pytest:tests/test_meh3441_session_signups.py::test_the_evening_before_a_date_its_sign_ups_are_reminded" },
      { says: "the visitor can cancel by the link", check: "pytest:tests/test_meh2763_registrations.py::TestCancel::test_cancel_frees_the_spot_and_tells_the_owner_once" },
    ],
  },
  "guides.events_workshops.body.s8.i3": {
    sha: "d41b8f2fb1b9",
    claims: [
      { says: "the sign-up form takes no payment", check: () => !Object.keys(he.registration.signup).some((k) => /^(pay|card)/.test(k)) },
    ],
  },
  "guides.events_workshops.body.s8.i4": {
    sha: "bebd64359872",
    claims: [
      { says: "a full event takes people onto its waitlist", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_a_full_event_puts_the_signup_on_the_waitlist" },
      { says: "a freed place is offered to the first in line", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_a_cancel_offers_the_spot_to_the_first_waiting_once" },
      { says: "the offer email says the place is not held", check: "pytest:tests/test_meh3314_registration_waitlist.py::test_waitlist_emails_copy" },
    ],
  },
  "guides.events_workshops.body.s8.i5": {
    sha: "9d00470bf520",
    claims: [
      { says: "with another sign-up method the site takes no sign-ups, so it has no one to mail or list", check: "pytest:tests/test_meh2763_registrations.py::TestEventSignup::test_other_methods_take_no_site_signups" },
    ],
  },
  "guides.events_workshops.body.s10.i0": {
    sha: "6d13163de3a4",
    claims: [
      { says: "each sign-up mails the owner", check: "pytest:tests/test_meh2763_registrations.py::TestEventSignup::test_signup_is_stored_and_both_emails_queued" },
      { says: "the mail says how many people", check: "pytest:tests/test_meh3315_party_size_attendance.py::test_the_owner_email_says_how_many_people" },
      { says: "a cancellation tells the owner", check: "pytest:tests/test_meh2763_registrations.py::TestCancel::test_cancel_frees_the_spot_and_tells_the_owner_once" },
    ],
  },
  "guides.events_workshops.body.s10.i1": {
    sha: "f381e20dd1f9",
    claims: [{ says: "new sign-ups are one of the things the overview lists as waiting", check: "vitest:__tests__/OwnerAttentionCard.test.jsx::3 items: fixed order, plurals, the top sign-up item only, each to its tool" }],
  },
  "guides.events_workshops.body.s10.i2": {
    sha: "f46af4103f5d",
    claims: [
      { says: "the row opens the list of sign-ups", check: "vitest:__tests__/RegistrationsList.test.jsx::open \u00d7 many: every row, a cancelled one marked \u00ab\u05d1\u05d5\u05d8\u05dc\u05d4\u00bb" },
      { says: "the list downloads as a file", check: "vitest:__tests__/RegistrationsExport.test.jsx::open \u00d7 1: a Hebrew file Excel can read, named after the event" },
      { says: "details go 30 days after the date", check: "pytest:tests/test_meh2763_registrations.py::TestPurge::test_signups_go_30_days_after_the_date" },
    ],
  },
  "guides.events_workshops.body.s10.i3": {
    sha: "f1e4bbcb3384",
    claims: [
      { says: "outside sign-ups take places on an event", check: "pytest:tests/test_meh4800_event_outside_signups.py::test_places_left_per_outside_count" },
      { says: "and on one date of a workshop", check: "pytest:tests/test_meh3441_session_signups.py::TestSignupPerDate::test_the_owner_tally_of_one_date_fills_only_that_date" },
    ],
  },
  "group_buys_guide.owner_codes_alt": {
    sha: "2181ddf9be12",
    claims: [{ says: "after the goal the card lists a code and a quantity per participant", check: "vitest:__tests__/GroupBuyPickupList.test.jsx::open with many: one row per code with its quantity, and a pair of buttons on each" }],
  },
  "guides.events_workshops.subtitle": {
    sha: "cf4d1766a6ee",
    claims: [
      { says: "a workshop-only host passes approval with no products", check: "pytest:tests/test_meh4423_workshop_host_gate.py::test_submit_passes_for_a_workshop_only_host" },
    ],
  },
  "guides.getting_paid.body.s4": {
    sha: "483528415a93",
    claims: [
      { says: "the owner saves the payment note", check: "pytest:tests/test_meh3035_payment_info.py::test_owner_put_writes_payment_info" },
      { says: "the note shows in the page's questions", check: "vitest:__tests__/QuestionChipsPayment.test.jsx::note only" },
    ],
  },
  "guides.getting_paid.body.s6": {
    sha: "9b1b7550c4de",
    claims: [
      { says: "the business's page is free: closed paid tools keep it", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "there is a pricing page", check: () => PRICING_PATH === "/join/pricing" && existsSync(path.join(FRONTEND, "app/[locale]/join/pricing/page.js")) },
    ],
  },
  "guides.self_check.body.b5": {
    sha: "0eb97a8f99fe",
    claims: [
      { says: "the quoted guide exists and tells how to connect the Google profile", check: () => he.guides.getting_found.title === "איך לקוחות מוצאים אתכם" && he.guides.getting_found.body.s0.i0.includes("בגוגל") },
    ],
  },
  "guides.self_check.body.b9": {
    sha: "fe964e51c24a",
    noClaim: "advice on a self-test in outside AI tools; says nothing about what the site does",
  },
  "guides.self_check.body.b11": { sha: "cafd0358bec0", noClaim: "advice about how Google weighs mentions and links; says nothing about what the site does" },
  "guides.self_check.body.b16.i0": {
    sha: "01d8115dd941",
    claims: [
      { says: "the food-type page is linked when enough businesses share the type", check: "vitest:__tests__/ProducerDetailCategoryLinks.test.jsx::MEH-4605: the category page when the server's count clears the gate — crumb and header alike" },
      { says: "an area page of a type exists and lists it once there are enough businesses", check: () => /counts\.cell\(category\.id, key\) >= REGION_PAGE_MIN\)\.map\(\(key\) => regionPagePath\(category\.slug, key\)\)/.test(readFileSync(path.join(FRONTEND, "app/sitemap.js"), "utf8")) },
    ],
  },
  "guides.self_check.body.b16.i1": {
    sha: "4c104945a11c",
    claims: [
      { says: "every approved business is listed in the sitemap", check: "vitest:__tests__/sitemap.test.js::walks past 100: 150 businesses → 150 Hebrew URLs, no /en twins" },
      { says: "robots.txt hands the sitemap to Google", check: () => /^Sitemap: https:\/\/mehamakor\.co\.il\/sitemap\.xml$/m.test(readFileSync(path.join(FRONTEND, "public/robots.txt"), "utf8")) },
      { says: "the sitemap is rebuilt on an hourly cache", check: () => /cacheLife\("hours"\)/.test(readFileSync(path.join(FRONTEND, "app/sitemap.js"), "utf8")) },
    ],
  },
  "guides.self_check.body.b16.i2": {
    sha: "47c9a7a6cca6",
    claims: [
      { says: "saving the profile of a live business pings IndexNow (Bing)", check: "pytest:tests/test_indexnow.py::TestProducerWritePoints::test_owner_profile_update_pings" },
    ],
  },
  "guides.self_check.body.b16.i3": {
    sha: "6f6b2d837bfc",
    claims: [
      { says: "structured data carries name and city", check: "vitest:__tests__/seo.test.js::uses @type=FoodEstablishment with required fields" },
      { says: "and opening hours", check: "vitest:__tests__/seo.test.js::emits openingHoursSpecification parsed from opening_hours" },
      { says: "and products", check: "vitest:__tests__/seo.test.js::is an OfferCatalog of Offers wrapping Products; a product with no price is a bare Product (MEH-3973)" },
    ],
  },
  "orders_guide.fit": {
    sha: "bf59115edfe1",
    claims: [
      { says: "order settings belong to a business account with a page", check: "pytest:tests/test_meh3218_product_orders.py::test_settings_need_a_logged_in_business_owner" },
      { says: "the guide links to sign-up", check: "vitest:__tests__/OrdersGuidePage.test.jsx::links to the price list, signup, the orders tab and contact" },
    ],
  },
  "orders_guide.customer_1_alt": {
    sha: "929922d7a812",
    claims: [
      { says: "the business page has \"הוספה\" by each orderable product", check: "vitest:__tests__/OrderCartRows.test.jsx::offers «הוספה» only on products the menu has, and «אזל כרגע» on a sold-out one" },
      { says: "the screenshot file exists and carries this alt", check: "vitest:__tests__/OrdersGuidePage.test.jsx::shows every screenshot from a file that exists, each with alt text" },
    ],
  },
  "orders_guide.setup_3_see": {
    sha: "bf2652a22b34",
    claims: [
      { says: "the button by the product reads \"הוספה\"", check: () => he.producer.detail.order_cart.add === "הוספה" },
      { says: "it appears on products opened for ordering", check: "vitest:__tests__/OrderCartRows.test.jsx::offers «הוספה» only on products the menu has, and «אזל כרגע» on a sold-out one" },
    ],
  },
  "orders_guide.setup_4_see": {
    sha: "0e06969be8a9",
    claims: [
      { says: "the dashboard shows this exact line when setup is done", check: () => `"${he.dashboard.producer.orders.checklist.done}"` === he.orders_guide.setup_4_see },
    ],
  },
  "orders_guide.share_repeat": {
    sha: "ca07aa8fc5a2",
    claims: [
      { says: "the box in the order form reads \"להזמין את זה שוב כל שבוע\"", check: () => he.order_repeat.sheet_label === "להזמין את זה שוב כל שבוע" },
      { says: "only a signed-in customer gets it", check: "pytest:tests/test_meh3933_order_repeats.py::test_a_guest_cannot_start_one" },
      { says: "the next order is for the same day a week later", check: "pytest:tests/test_meh3933_order_repeats.py::test_the_next_week_keeps_the_israel_hour_across_the_clock_change" },
      { says: "a product sold until a date cannot repeat", check: "pytest:tests/test_meh3933_order_repeats.py::test_a_product_with_a_last_day_is_not_repeated" },
    ],
  },
  "orders_guide.share_body": {
    sha: "06ba7c74823f",
    claims: [
      { says: "the ready message is headed \"מה יש השבוע\"", check: () => he.dashboard.producer.orders.share.message.title.startsWith("מה יש השבוע") },
      { says: "it names products, days and the link", check: "vitest:__tests__/WeeklyMenuShare.test.jsx::names the business, each product with its price, the days and the link" },
      { says: "with a WhatsApp link that carries it", check: "vitest:__tests__/WeeklyMenuShare.test.jsx::shows the message and a WhatsApp link that carries it" },
      { says: "the button reads \"שליחה בוואטסאפ\"", check: () => he.dashboard.producer.share_message.send === "שליחה בוואטסאפ" },
    ],
  },
  "orders_guide.faq_delivery_a": {
    sha: "e3380c7bb154",
    claims: [
      { says: "delivery is picked in the handover windows", check: () => he.dashboard.producer.orders.windows.delivery === "משלוח" },
      { says: "only served cities can order delivery", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_delivery_the_business_does_not_make_is_refused" },
      { says: "the business's delivery fee is charged", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_the_delivery_fee" },
      { says: "and its minimum holds", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_an_order_below_the_business_minimum_is_refused" },
    ],
  },
  "rescue_guide.setup_3_body": {
    sha: "9181a7b8a3d5",
    claims: [
      { says: "up to 20 bags: the number is the backend's", check: () => he.rescue_guide.setup_3_body.includes(`עד ${SHARED.rescue_max_qty_per_offer})`) },
      { says: "customers see the worth beside the price, in words", check: "vitest:__tests__/RescueWorthNotStruck.test.jsx::a bag: the worth in words, nothing struck, the sentence read once" },
    ],
  },
  "rescue_guide.chip_2": {
    sha: "4ed7fe092cb1",
    claims: [
      { says: "nothing is billed in the launch period", check: () => currentPriceList().phase === "launch" },
    ],
  },
  "group_buys_guide.chip_3": {
    sha: "4ed7fe092cb1",
    claims: [
      { says: "nothing is billed in the launch period", check: () => currentPriceList().phase === "launch" },
    ],
  },
  "rescue_guide.setup_title": { sha: "4592dd322141", noClaim: "a heading" },
  "rescue_guide.setup_option": { sha: "d798add0afc1", noClaim: "a question that heads the optional step" },
  "rescue_guide.setup_1_body": {
    sha: "9973259d6b4b",
    claims: [
      { says: "the button and the field carry the names the step quotes", check: () => [he.rescue.dashboard.needs_address_cta, he.settings.locations.form.precision_label, he.settings.locations.form.precision_exact].every((label) => he.rescue_guide.setup_1_body.includes(`"${label}"`)) },
      { says: "a shop with no exact address is told so, with the link", check: "vitest:__tests__/RescueSchedule.test.jsx::no points: says an exact address is needed, with the link" },
    ],
  },
  "rescue_guide.setup_option_body": {
    sha: "92fd43b144c0",
    claims: [
      { says: "the chosen days go up by themselves, the day before", check: "pytest:tests/test_meh3703_rescue_schedule.py::TestPublish::test_only_the_routine_days_publish" },
    ],
  },
  "rescue_guide.answer_nothing_left_a": {
    sha: "672cbf9adc7a",
    claims: [
      { says: "both buttons carry the names the answer quotes", check: () => [he.rescue.schedule.skip_tomorrow, he.rescue.dashboard.cancel_offer].every((label) => he.rescue_guide.answer_nothing_left_a.includes(`"${label}"`)) },
      { says: "whoever reserved gets an email", check: "pytest:tests/test_meh3702_rescue_tomorrow.py::TestTomorrowEmails::test_a_buyer_hears_the_business_cancelled_tomorrows_bag" },
    ],
  },
  "group_buys_guide.setup_3": { sha: "9bae5fac8375", noClaim: "a step heading" },
  "group_buys_guide.setup_3_body": {
    sha: "5399b6ef3723",
    claims: [
      { says: "the goal counts customers, not units", check: "pytest:tests/_test_group_buys_api__p01.py::TestCommitLifecycle::test_the_goal_counts_customers_not_units" },
      { says: "a maximum can be set", check: "pytest:tests/test_meh3592_group_buy_capacity.py::test_units_cap_refuses_a_join_past_it_and_names_what_is_left" },
    ],
  },
  "orders_guide.setup_2_body": {
    sha: "f8a6b7935840",
    claims: [
      { says: "the setting carries the name the step quotes", check: () => he.orders_guide.setup_2_body.includes(`"${he.dashboard.producer.orders.settings.lead_time}"`) },
      { says: "the notice is counted back from the day", check: "pytest:tests/test_cart_order_by.py::test_notice_in_hours_counts_back_from_the_last_hour_of_the_day" },
    ],
  },
  "orders_guide.faq_wolt_q": { sha: "5e37931e4b50", noClaim: "a question; its answer carries the claims" },
  "rescue_guide.fit": {
    sha: "5f091b995f01",
    claims: [
      { says: "with the pilot list open (*), any town publishes", check: "pytest:tests/test_rescue_all_towns.py::test_star_lets_any_town_publish_list_and_open" },
      { says: "an unapproved business sees the gate", check: "vitest:__tests__/RescuePendingGate.test.jsx::pending: banner up front, no publish form" },
    ],
  },
  "rescue_guide.customer_1": {
    sha: "c4ffe57fb589",
    claims: [
      { says: "the bag shows on the business page", check: "vitest:__tests__/RescueSectionItems.test.jsx::shows the bag first, then each item named, with its reason" },
      { says: "in the public surprise-bag list", check: "pytest:tests/test_rescue.py::TestFlagGate::test_the_list_is_public_once_the_flag_is_on" },
      { says: "and on the map", check: "vitest:__tests__/MapRescueOnMap.test.jsx::the row says «סל הפתעה», today's window in Israel time and the price, and links to the bag" },
    ],
  },
  "group_buys_guide.customer_1": {
    sha: "2a2989d38f7c",
    claims: [
      { says: "the group shows on the business page", check: "vitest:__tests__/ProducerActivities.test.jsx::1 group buy: a compact card with no photo and no business name" },
      { says: "and in the group-buy list", check: "pytest:tests/_test_group_buys_api__p01.py::TestListAndGet::test_list_returns_open_by_default" },
    ],
  },
  "group_buys_guide.answer_no_goal_a": {
    sha: "401c141df091",
    claims: [
      { says: "the group closes by itself and those who joined get an email", check: "pytest:tests/test_meh3287_group_buy_expiry.py::test_open_group_past_deadline_is_cancelled_and_each_participant_mailed" },
      { says: "the business gets an email too", check: "pytest:tests/test_meh3287_group_buy_expiry.py::test_the_business_hears_that_its_group_closed" },
      { says: "nobody pays: a group that closed short of its goal is cancelled, not funded", check: "pytest:tests/test_meh3287_group_buy_expiry.py::test_open_group_past_deadline_is_cancelled_and_each_participant_mailed" },
    ],
  },
  "group_buys_guide.owner_email_body": {
    sha: "cfe8df786e35",
    claims: [
      { says: "an email about whoever joins after the goal", check: "pytest:tests/test_meh3592_group_buy_capacity.py::test_a_join_after_the_goal_tells_the_business_count_and_units" },
      { says: "and when the group drops below its goal", check: "pytest:tests/test_meh3311_group_buy_below_goal.py::test_the_business_hears_the_count_and_the_goal" },
    ],
  },
  "group_buys_guide.setup_2_body": {
    sha: "de47eac699eb",
    claims: [
      { says: "the group price must be below the regular price", check: "pytest:tests/_test_group_buys_api__p01.py::TestCreate::test_group_price_must_be_below_regular" },
      { says: "an existing product is picked in \"מילוי ממוצר קיים\"", check: () => he.group_buys.dashboard.form.prefill_label === "מילוי ממוצר קיים" },
    ],
  },
  "group_buys_guide.setup_5_body": {
    sha: "61f1a479778a",
    claims: [
      { says: "a created group is open in the list", check: "pytest:tests/_test_group_buys_api__p01.py::TestCreate::test_create_happy" },
      { says: "it can be joined", check: "pytest:tests/_test_group_buys_api__p01.py::TestFullLifecycle::test_create_join_fund_cancel_reopen" },
      { says: "and shows on the business page", check: "vitest:__tests__/ProducerActivities.test.jsx::1 group buy: a compact card with no photo and no business name" },
    ],
  },
  "guides.index.card_previews.business_story": {
    sha: "ecaacd62bb98",
    noClaim: "it names what the guide teaches; it says nothing the site does",
  },
  "guides.business_story.preview": {
    sha: "ecaacd62bb98",
    noClaim: "it names what the guide teaches; it says nothing the site does",
  },
  "guides.getting_found.preview": {
    sha: "713d8779433e",
    noClaim: "the guide's contents in one line; the guide's own steps are checked where they are written",
  },
  "guides.self_check.body.b16.i4": {
    sha: "d309ebf2460d",
    claims: [
      { says: "the search tools of ChatGPT, Claude and Perplexity may read the pages", check: "vitest:__tests__/AgentReadyFiles.test.js::robots.txt: every group that allows crawling says search yes, AI answers yes, training no (MEH-2109)" },
    ],
  },
  "guides.self_check.body.b16.i5": {
    sha: "3cfe57931fa5",
    claims: [
      { says: "llms.txt lists the businesses with a link to each", check: "vitest:__tests__/LlmsTxtBusinesses.test.js::many → one line each; no slug falls back to /producer/<id>; no name is skipped" },
    ],
  },
  "guides.asking_for_reviews.body.s0.i0": {
    sha: "baea2c972a93",
    claims: [
      {
        says: "the card and its button carry the names the guide quotes",
        check: () => {
          const quoted = he.guides.asking_for_reviews.body.s0.i0;
          const card = he.dashboard.producer.request_review;
          return quoted.includes(`"${card.title}"`) && quoted.includes(`"${card.cta}"`);
        },
      },
      { says: "\"ביקורות\" is a row of the tools tab", check: "vitest:__tests__/ToolsGroups.test.jsx::«להביא לקוחות» holds reviews, the share tile and recipes (many)" },
      { says: "the card is on the reviews page", check: "vitest:__tests__/DashboardReviewsRequestCard.test.jsx::approved, 0 reviews: the card sits above the empty state" },
    ],
  },
  "orders_guide.setup_5_body": {
    sha: "ac7ecfda48d3",
    claims: [
      { says: "the button carries the name the guide quotes", check: () => he.orders_guide.setup_5_body.includes(`"${he.dashboard.producer.orders.preview_link}"`) },
      { says: "the form asks for no WhatsApp code", check: "vitest:__tests__/OrderMenuPreview.test.jsx::sends no WhatsApp code, even with a valid phone" },
      { says: "a practice order from there is kept nowhere and sends nothing", check: "pytest:tests/test_meh4882_practice_order.py::test_the_whole_walk_leaves_no_row_in_any_table" },
    ],
  },
  "guides.delivery_days.body.s16": {
    sha: "78a2d40cf63c",
    claims: [
      { says: "the link is under \"הגדרות\" of the orders tab", check: "vitest:__tests__/OrdersPageTabs.test.jsx::«צפייה בטופס ההזמנה» and «איך זה עובד?» open the settings tab" },
      { says: "nothing is sent from the preview", check: "vitest:__tests__/OrderMenuPreview.test.jsx::a submit of the form (Enter in a field) posts no order" },
    ],
  },
  // moved here for room: the tool list and the shared favorites list
  "business_features.total_line": {
    sha: "9e9ba78721a0",
    claims: [
      { says: "the number is the tools a business sees", check: "vitest:__tests__/JoinFeatures.test.jsx::shows the derived count once, under the heading — never per panel" },
      { says: "a tap on a card shows its tools", check: "vitest:__tests__/JoinFeatures.test.jsx::a tap centres the tapped card in the shelf, then brings the panel into view" },
      { says: "the selected card says its tools are below", check: "vitest:__tests__/JoinFeatures.test.jsx::the selected card says the tools are below; the others count their tools" },
      { says: "free in the launch period", check: () => currentPriceList().phase === "launch" },
      { says: "billing stays off in the code", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "about.consumer.can_do.items.share_list": {
    sha: "fc237b960ddd",
    claims: [
      { says: "a link opens the list of saved businesses to whoever holds it", check: "pytest:tests/test_meh4783_favorites_share.py::test_a_guest_with_the_link_sees_the_list_newest_first_and_it_stays_live" },
      { says: "sharing can be stopped, and the link stops working", check: "pytest:tests/test_meh4783_favorites_share.py::test_a_stopped_link_is_dead_for_good" },
    ],
  },

  // small wording pass (MEH-4467)
  "about.consumer.contact.success_toast": {
    sha: "06aabbc14f70",
    claims: [
      { says: "the toast promises the same time as the contact page", check: () => he.contact.success_message === "נחזור אליכם תוך 3 ימי עסקים." && he.about.consumer.contact.success_toast.endsWith(he.contact.success_message.slice(0, -1)) },
    ],
  },
  "guides.article.eyebrow": {
    sha: "e3c5b8c49131",
    claims: [
      { says: "the minutes come from the length of the guide", check: "vitest:__tests__/GuideArticleCopy.test.jsx::he: neutral eyebrow with the minutes, byline and back link from messages" },
    ],
  },
  "guides.pricing_calculator.empty": {
    sha: "8a313872b201",
    claims: [
      { says: "an empty batch yield shows this line instead of a price", check: "vitest:__tests__/PricingCalculator.test.jsx::an empty batch yield shows the hint instead of a price" },
    ],
  },
  "guides.pricing_calculator.empty_event": {
    sha: "26b205cdfd64",
    claims: [
      { says: "an event order needs a quantity as well", check: "vitest:__tests__/PricingCalculator.test.jsx::no price without a batch yield, or without a quantity in an event order; empty and negative costs count as 0" },
    ],
  },
  "process.badge.absence_h3": { sha: "f7e28a2c4498", noClaim: "a question; its answer carries the claims" },
  "process.matrix.intro": {
    sha: "c48c94f799f5",
    claims: [
      { says: "the document that grants \"מאומת\" is a licence, an exemption or a cosmetics document", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
    ],
  },
  "process.matrix.groupA_title": { sha: "3a4724386279", noClaim: "a heading; the text under it carries the claims" },
  "process.matrix.groupA_desc": {
    sha: "52257295e792",
    claims: [
      { says: "a valid licence that we checked grants \"מאומת\"", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
      { says: "the badge drops when the licence is no longer valid", check: "pytest:tests/test_meh2520_verification_honesty.py::test_lapsed_licence_drops_the_verified_badge" },
      { says: "a business that showed none appears without the badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
    ],
  },
  "process.matrix.groupB_title": { sha: "0b603c73a72d", noClaim: "a heading" },
  "process.matrix.groupB_desc": {
    sha: "f7e9ede53db3",
    claims: [
      { says: "a licence, an exemption or a registration that we checked grants \"מאומת\"", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
      { says: "a business that showed none is approved without the badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
      { says: "every owner declares responsibility for the licences: a page cannot be taken over without it", check: "pytest:tests/test_producer_claim.py::TestClaim::test_missing_declaration_is_422_and_links_nothing" },
    ],
  },
  "badges.kosher.tooltip": {
    sha: "80bf7c8c64d5",
    claims: [
      { says: "the badge goes on only through a certificate an admin approved", check: "pytest:tests/test_meh3081_admin_kashrut_grant.py::test_admin_grant_turns_the_badge_on_with_the_printed_date" },
    ],
  },
  "badges.kosher.tooltip_dated": {
    sha: "924eb636efde",
    claims: [
      { says: "the date is the day our team checked the certificate", check: "vitest:__tests__/TransparencySources.test.jsx::shows the check date when the admin stamped one" },
    ],
  },
  "presence_check.result.fill.reviews": {
    sha: "1c005427ea77",
    claims: [
      { says: "reviews are a section of the business page", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
      { says: "the owner copies a review-request link", check: "vitest:__tests__/RequestReviewCard.test.jsx::copies exactly the URL the server minted, then confirms" },
      { says: "the link lets the customer write", check: "vitest:__tests__/ReviewsSection.test.jsx::?rt= on the page unlocks the form with no WhatsApp click, and the submit forwards it" },
    ],
  },
  "business_features.items.map_precision.tip": {
    sha: "42fc2ab762d0",
    claims: [
      { says: "an approximate location shows the area, not the address", check: "pytest:tests/test_meh3610_group_buy_bag_parity.py::test_an_approximate_branch_keeps_its_street_and_pin_off_the_page" },
    ],
  },
  "rescue_guide.faq_prepay_a": {
    sha: "3c4e43ea46e3",
    claims: [
      { says: "the question, both timings and the button carry the names the answer quotes", check: () => prepayNames(he.rescue_guide.faq_prepay_a) },
      { says: "after reserving, the button opens the business's own link", check: "vitest:__tests__/Prepay.test.jsx::advance: the price says «מראש» and the button opens the link in a new tab" },
    ],
  },
  "group_buys_guide.faq_prepay_a": {
    sha: "beb7afd10214",
    claims: [
      { says: "the question, both timings and the button carry the names the answer quotes", check: () => prepayNames(he.group_buys_guide.faq_prepay_a) },
      { says: "the button shows only once the group reached its goal", check: "vitest:__tests__/Prepay.test.jsx::group buy: the button only once the group is funded" },
    ],
  },
  "guides.delivery_days.body.s27": {
    sha: "91e977bfc866",
    claims: [
      {
        says: "both buttons carry the names the guide quotes",
        check: () => {
          const day = he.dashboard.producer.orders.day;
          const quoted = he.guides.delivery_days.body.s27;
          return day.only_group.startsWith("להציג רק ") && quoted.includes("\"להציג רק\"") && quoted.includes(`"${day.handover.make}"`);
        },
      },
      { says: "a pickup host sees a first name, the code and the items", check: "pytest:tests/test_meh4232_handover_link.py::test_a_pickup_host_sees_first_name_code_and_items_only" },
      { says: "a driver also sees the phone and address, and no code", check: "pytest:tests/test_meh4232_handover_link.py::test_a_driver_sees_name_phone_and_address_but_no_notes" },
      { says: "the list says how much to collect", check: "pytest:tests/test_meh4232_handover_link.py::test_a_paid_order_asks_for_nothing_and_a_deposit_is_taken_off" },
      { says: "it closes 24 hours after the last handover", check: "pytest:tests/test_meh4232_handover_link.py::test_the_link_dies_24_hours_after_the_last_handover" },
    ],
  },

  // MEH-4467: lines reworded, or added, to fit a business that only hosts workshops.
  "guides.whatsapp_replies.body.s6.i7": {
    sha: "dee8d05f0d23",
    claims: [
      { says: "a workshop is listed on the page of its business", check: "vitest:__tests__/ProducerActivities.test.jsx::events and experiences render as ONE list, sorted by date, without the business name" },
      { says: "people sign up for a workshop date on the site", check: "vitest:__tests__/ExperienceByArrangementVisitor.test.jsx::a date open → the normal «הרשמה לסדנה», no interest note" },
    ],
  },
  "guides.asking_for_reviews.body.s2": { sha: "f9f01e7ac130", noClaim: "a sample message to a customer; says nothing about what the site does" },
  "guides.getting_found.body.s2": { sha: "4220e7a36e07", noClaim: "advice to look back at a good week; says nothing about what the site does" },
  "guides.seasonal_calendar.body.s0.i1": {
    sha: "5fd0ac533e6f",
    claims: [{ says: "the dashboard has a tool for products and one for workshops", check: () => hasFeature("product_details", "experiences") }],
  },
  "guides.seasonal_calendar.body.s0.i3": { sha: "071dfe9ad7c0", noClaim: "advice for after the holiday; says nothing about what the site does" },
  "guides.events_workshops.preview": {
    sha: "0e13d512cf87",
    claims: [
      { says: "the guide says what to fill in, how dates are set and what happens after a sign-up", check: () => { const { s0, s4, s9 } = he.guides.events_workshops.body; return s0.i1.startsWith("כתבו") && s0.i3.includes("מועדים") && Boolean(s4.i0) && s9.includes("נרשם"); } },
    ],
  },
  "guides.events_workshops.body.s0.i0": {
    sha: "af260dc6fc5e",
    claims: [
      {
        says: "the tab, the group and the two tools carry these names",
        check: () => {
          const { nav, quick_links: links } = he.dashboard.producer;
          return [nav.tools, he.nav.events, links.manage_events.title, links.manage_experiences.title].every((name) => he.guides.events_workshops.body.s0.i0.includes(`"${name}"`));
        },
      },
      { says: "both tools sit inside \"אירועים\"", check: "vitest:__tests__/ToolsGroups.test.jsx::opening «אירועים» shows exactly events and experiences (many × open)" },
    ],
  },
  "guides.events_workshops.body.s3": { sha: "73af9d21fac4", noClaim: "a heading" },
  "guides.events_workshops.body.s4.i2": {
    sha: "254dc1872747",
    claims: [
      { says: "without a date, a visitor leaves details and holds no place", check: "pytest:tests/test_meh4019_by_arrangement.py::TestInterest::test_it_is_stored_as_interested_and_holds_no_place" },
      { says: "a new date mails everyone who asked", check: "pytest:tests/test_meh4019_by_arrangement.py::TestDateOpened::test_every_interested_visitor_is_mailed_once" },
    ],
  },
  "guides.events_workshops.body.s6.i0": {
    sha: "59b0e051cf0a",
    claims: [
      { says: "a stranger does not get the full address of a home workshop", check: "pytest:tests/_test_experiences__p02.py::TestExperiencePinPrivacy::test_stranger_home_experience_hides_coords_and_address" },
      { says: "whoever signed up gets it", check: "pytest:tests/test_meh2763_registrations.py::TestExperienceSignup::test_registered_visitor_gets_the_home_address" },
    ],
  },
  "guides.events_workshops.body.s6.i2": {
    sha: "90d96b21679e",
    claims: [
      { says: "removing a date cancels its sign-ups and mails them", check: "pytest:tests/test_meh3441_session_signups.py::TestOwnerSavesDates::test_removing_a_date_cancels_its_sign_ups_and_mails_them" },
      { says: "an event is cancelled from its ⋮ menu", check: "vitest:__tests__/ManageEventsPage.test.jsx::cancel toggle PUTs is_active:false for an active event" },
    ],
  },
  "guides.events_workshops.body.s1": { sha: "aa1f7b67d9ab", noClaim: "a heading" },
  "guides.events_workshops.body.s2.i1": {
    sha: "11230f4978b6",
    claims: [
      { says: "a workshop can repeat, and a course can run over several meetings", check: "vitest:__tests__/OwnerListsActiveFirst.test.jsx::a recurring workshop and a course under way still run, though their first date passed" },
      { says: "people sign up in advance", check: "vitest:__tests__/ExperienceByArrangementVisitor.test.jsx::a date open → the normal «הרשמה לסדנה», no interest note" },
    ],
  },
  "orders_guide.faq_whatsapp_q": { sha: "62a6b5ffa0a4", noClaim: "a question; its answer carries the claims" },
  "guides.self_check.body.b17": { sha: "43beffef0f12", noClaim: "advice about how Google picks businesses; says nothing about what the site does" },
  "group_buys_guide.lead": {
    sha: "857428348c34",
    claims: [
      { says: "a customer joins on the site and the group is funded only at the number the business set", check: "pytest:tests/_test_group_buys_api__p01.py::TestFullLifecycle::test_create_join_fund_cancel_reopen" },
      { says: "at the goal the business and every participant are told, with a link to the business", check: "pytest:tests/_test_group_buys_api__p02.py::TestFundedNotificationDispatch::test_funded_notifies_both_sides_with_matching_count" },
    ],
  },
  "about_badges.groups.admin-verified.intro": {
    sha: "b689babef51c",
    claims: [
      { says: "\"מאומת\" is granted by an admin, on a licence, exemption or cosmetics document", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
    ],
  },
  "group_buys_guide.answer_too_many_a": {
    sha: "71109ee88187",
    claims: [
      { says: "a full group takes names for a waiting list, and only then", check: "pytest:tests/test_meh3592_group_buy_capacity.py::test_waitlist_only_when_full_and_a_leave_offers_the_first_in_line" },
    ],
  },
  "mcp_docs.sections.business.limits": {
    sha: "59761e0a456f",
    claims: [
      { says: "every page field is decided, writable or not, for the assistant", check: "pytest:tests/test_meh2109_owner_mcp_write_parity.py::test_every_page_field_the_dashboard_saves_is_decided_for_the_assistant" },
      { says: "the connection can be ended from the account", check: "pytest:tests/test_meh2109_connected_apps.py::test_disconnect_ends_the_token" },
    ],
  },
  "orders_guide.setup_4_body": {
    sha: "c4a7f770ba82",
    claims: [
      { says: "ordering is on once the switch is saved", check: "pytest:tests/test_owner_mcp_order_settings.py::test_ordering_switches_on_only_after_the_confirm" },
    ],
  },
  "diet_pages.pages.gluten_free.faq.1.answer": {
    sha: "a0475a412ece",
    claims: [
      { says: "the filter is called \"משלוח\"", check: () => he.home.location.fulfillment_delivery === "משלוח" },
    ],
  },
  "diet_pages.pages.lactose_free.faq.1.answer": {
    sha: "a0475a412ece",
    claims: [
      { says: "the filter is called \"משלוח\"", check: () => he.home.location.fulfillment_delivery === "משלוח" },
    ],
  },
  "diet_pages.pages.no_added_sugar.faq.1.answer": {
    sha: "a0475a412ece",
    claims: [
      { says: "the filter is called \"משלוח\"", check: () => he.home.location.fulfillment_delivery === "משלוח" },
    ],
  },
  "diet_pages.pages.vegan.faq.1.answer": {
    sha: "a0475a412ece",
    claims: [
      { says: "the filter is called \"משלוח\"", check: () => he.home.location.fulfillment_delivery === "משלוח" },
    ],
  },
  "diet_pages.pages.vegetarian.faq.1.answer": {
    sha: "a0475a412ece",
    claims: [
      { says: "the filter is called \"משלוח\"", check: () => he.home.location.fulfillment_delivery === "משלוח" },
    ],
  },
  "guides.business_story.body.s6.i2": { sha: "d18b7be54130", noClaim: "writing advice; it says nothing about the site" },
  "guides.product_pricing.body.s0.i2": { sha: "5a5f0024e846", noClaim: "arithmetic for the owner's own price (hourly wage / 60 x minutes); it says nothing about the site" },
  "help.cancel.after_receiving_title": { sha: "07fe7456737d", noClaim: "a heading; the body under it is the law's return terms, held by test_meh4008_seller_details" },
  "about_business.footer_questions_prefix": { sha: "b992a0b8a1cd", noClaim: "a question; the link after it is components/ContactUsLink.jsx" },
  "help.empty_body": { sha: "da86497105d5", claims: [{ says: "the contact link is there when nothing matches", check: "vitest:__tests__/HelpPage.test.jsx::zero matches: says so and offers the contact form" }] },
  "mcp_docs.sections.contact.body": { sha: "9a3d52baf082", noClaim: "a question and the contact link" },
  "seo.contact.title": { sha: "903d1dfafa5d", noClaim: "the name of the page" },
  "seo.contact.og_title": { sha: "0d32213f2f7b", noClaim: "the name of the page" },
  "seo.contact.description": {
    sha: "6eb925b3bf87",
    claims: [
      { says: "an answer within as many days as the page itself says", check: () => he.seo.contact.description.match(/(?<!\d)\d+ ימי עסקים/)?.[0] === he.contact.response_sla.match(/(?<!\d)\d+ ימי עסקים/)?.[0] },
    ],
  },
  "help.cancel.other_body": { sha: "8247fa266fd9", noClaim: "what to write and to whom; a person here passes the request on, no code does" },
  "kashrut.badges.mehadrin.tooltip": { sha: "979813bed4dc", noClaim: "what the word means; it says nothing about the site" },
  "guides.product_pricing.body.s5": { sha: "ac8d70e075ad", noClaim: "a heading" },
  "guides.product_pricing.body.s6": {
    sha: "6616ed7154e3",
    claims: [
      { says: "the owner changes the order of the products", check: "vitest:__tests__/ProductOrganizer.test.jsx::an arrow moves a product and saves the whole order" },
    ],
  },
  "guides.product_pricing.body.s7": { sha: "c2f69e55ebbd", noClaim: "a heading" },
  "guides.product_pricing.body.s8": {
    sha: "e2a0d8a1de3c",
    claims: [
      { says: "a product offers three kinds of discount", check: "vitest:__tests__/ProductDiscountField.test.jsx::open: three choices, no form until one is picked; «ביטול» closes" },
      { says: "with a cost, the profit after the discount is shown", check: "vitest:__tests__/ProductDiscountField.test.jsx::a sale: per unit, next to what is left today" },
    ],
  },
  "directory.seller.failed": { sha: "43d06d5f49b4", noClaim: "an error line; the button beside it reads again" },
  "about_why_local.taste_body": { sha: "06a778546d67", noClaim: "about tomatoes and shops in general, not about what the site does" },
  "group_buys.faq.items.no_show.a": {
    sha: "c9c7ea5ba2c4",
    claims: [
      { says: "each no-show is mailed, and the second blocks joining a new group", check: "pytest:tests/test_meh3735_group_buy_no_show.py::TestMailAndBlock::test_first_warns_second_blocks_and_joining_is_refused" },
      { says: "only within thirty days", check: "pytest:tests/test_meh3735_group_buy_no_show.py::TestMailAndBlock::test_no_shows_older_than_thirty_days_do_not_count" },
      { says: "a participant can cancel while the group is open", check: "pytest:tests/_test_group_buys_api__p01.py::TestCommitLifecycle::test_cancel_commit_happy" },
      { says: "and not once it closed", check: "pytest:tests/_test_group_buys_api__p02.py::TestOwnerStatusChange::test_participant_cannot_leave_a_closed_group_buy" },
    ],
  },
  "about_business.faq.customer_ownership.a": {
    sha: "06edd645b6d5",
    claims: [
      { says: "every channel a business can choose opens straight to the business", check: () => ["whatsapp", "phone", "instagram"].every((c) => Boolean(contactHref(c, SAMPLE))) },
      { says: "the site never takes the payment", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
    ],
  },
  // That ChatGPT asks for a business account is OpenAI's rule (its help page, 29/12/2026):
  // nothing here can check it. The /mcp page says the same (PR 8297).
  "guides.self_check.body.b16.i6": {
    sha: "5f83a3e6d81e",
    claims: [{ says: "an assistant sends the customer's order to a business that takes orders", check: "pytest:tests/test_meh2109_customer_order_tools.py::test_preview_sends_nothing_and_confirm_sends_one_order" }],
  },
  "guides.self_check.term_tips.mcp": {
    sha: "362089776602",
    claims: [
      { says: "an assistant sees the products", check: "pytest:tests/test_meh2109_mcp_orders.py::test_menu_of_a_business_that_takes_orders" },
      { says: "the order is sent only after the customer confirms", check: "pytest:tests/test_meh2109_customer_order_tools.py::test_preview_sends_nothing_and_confirm_sends_one_order" },
    ],
  },
};
