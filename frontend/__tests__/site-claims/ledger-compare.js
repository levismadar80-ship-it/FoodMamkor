/**
 * Module:   site-claims ledger, the comparison page
 * Purpose:  The claims of `join.compare_page.*` (/join/compare) and of the
 *           block on /join and /join/tools that leads to it, in the shape
 *           ledger.js documents.
 * Touches:  nothing; spread into SITE_CLAIMS by ./ledger.js.
 * Does NOT: check what is said about the other side (social media, the
 *           business's own site): no code here can hold that. The page says
 *           when it was checked.
 * Related:  frontend/__tests__/site-claims/ledger.js (the shape, and why)
 * History:  MEH-4574 (creation, with the page).
 */
import { contactHref } from "@/lib/contact-method";
import { currentPriceList, latestPriceList, pricingCopyValues } from "@/lib/pricing";
import he from "@/messages/he.json";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { FRONTEND, REPO, SAMPLE, hasFeature } from "./helpers";
import { numberFormat } from "@/lib/intl-cache";

// The page prints the newest price list, not today's.
const VALUES = pricingCopyValues(latestPriceList());

export const COMPARE_CLAIMS = {
  "join.compare_page.h1": {
    sha: "2b0526f3ffa7",
    claims: [
      { says: "the search reads its products", check: "pytest:tests/test_search.py::TestProducerSearch::test_matches_product_name" },
    ],
  },
  "join.compare_page.hero.search_label": { sha: "cfef4f359a2c", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.hero.query": { sha: "3a22482f2b2c", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.hero.result_label": { sha: "712693a22d9b", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.hero.place": { sha: "67744e3d9981", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.gains.menu.scene": { sha: "1bf5ef4b04a5", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.gains.menu.second": { sha: "2e5483a7f8fd", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.gains.menu.second_price": { sha: "e809f9fb99ae", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.full_table": { sha: "79a72f9c538b", noClaim: "opens the table; its rows carry the claims" },
  "join.compare_page.hero.hint": {
    sha: "f4489d22068e",
    claims: [
      { says: "the shop is free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "the owner sees how many viewed the shop and how many got in touch", check: "pytest:tests/test_insights_previous_period.py::test_previous_windows_count_the_period_just_before" },
    ],
  },
  "join.compare_page.site.lines.found": {
    sha: "61afcb1feb6d",
    claims: [
      { says: "the search reads its products", check: "pytest:tests/test_search.py::TestProducerSearch::test_matches_product_name" },
      { says: "a city is searched", check: "pytest:tests/test_search.py::TestSearchMatchesDeliveryCity::test_matches_delivery_city_when_own_city_differs" },
    ],
  },
  "join.compare_page.site.lines.main": {
    sha: "ef7d5c94ff13",
    claims: [
      { says: "the main button opens the site, WhatsApp or the phone", check: () => ["website", "whatsapp", "phone"].every((k) => Boolean(contactHref(k, SAMPLE))) },
    ],
  },
  "join.compare_page.site.lines.stays": { sha: "249cedaa1c59", noClaim: "says what stays as it is on the owner's own site; nothing of ours is promised" },
  "join.compare_page.cost.early": {
    sha: "49bb105536d4",
    claims: [
      { says: "{earlyMonths} is the price list's number", check: () => VALUES.earlyMonths === String(latestPriceList().launchJoinerMonths) },
      { says: "the subscriber's lower commission", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_subscriber_fee_is_rounded_per_booking" },
    ],
  },
  "join.compare_page.cost.link": { sha: "bb5399c9487f", noClaim: "a link to the price list" },
  "join.compare_page.gains.found.title": {
    sha: "fd7e946e6745",
    claims: [
      { says: "the search reads its products", check: "pytest:tests/test_search.py::TestProducerSearch::test_matches_product_name" },
    ],
  },
  "join.compare_page.gains.found.text": {
    sha: "ecc0ea9296f8",
    claims: [
      { says: "the search reads its products", check: "pytest:tests/test_search.py::TestProducerSearch::test_matches_product_name" },
      { says: "a city is searched", check: "pytest:tests/test_search.py::TestSearchMatchesDeliveryCity::test_matches_delivery_city_when_own_city_differs" },
      { says: "the map draws the business", check: "vitest:__tests__/MapOnePinPerBusiness.test.jsx::draws one pin per business: the branch, or the first point of a pickup-only business" },
    ],
  },
  "join.compare_page.gains.link.title": { sha: "69b61661609d", noClaim: "a heading; the text under it carries the claims" },
  "join.compare_page.gains.link.text": {
    sha: "5bdd6d5ec3d6",
    claims: [
      { says: "products, delivery and hours sit in the shop", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
      { says: "each shop has a short link", check: () => hasFeature("vanity_link") },
      { says: "ordering works when the business switched it on", check: "pytest:tests/test_meh3216_order_cart.py::test_a_business_taking_orders_says_so_on_both_reads" },
      { says: "the orders are in one list in the dashboard", check: "vitest:__tests__/ManualOrder.test.jsx::opens the list that holds the order just added" },
    ],
  },
  "join.compare_page.gains.menu.title": {
    sha: "f8316da31424",
    claims: [
      { says: "a photo of the menu is read into product rows, nothing saved yet", check: "pytest:tests/test_meh3430_menu_import.py::test_read_returns_rows_and_saves_nothing" },
      { says: "the owner checks and edits the rows before they are published", check: "vitest:__tests__/MenuImport.test.jsx::publish sends the edited rows and reloads the list" },
    ],
  },
  "join.compare_page.gains.menu.text": {
    sha: "98c2bb947f48",
    claims: [
      { says: "a menu is read from a photo or a file, and nothing is saved before the owner looks", check: "pytest:tests/test_meh3430_menu_import.py::test_read_returns_rows_and_saves_nothing" },
      { says: "the owner publishes the list herself", check: "vitest:__tests__/MenuImport.test.jsx::publish sends the edited rows and reloads the list" },
      { says: "once approved it goes live", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
    ],
  },
  "join.compare_page.keep_title": { sha: "fd7b21e1bba9", noClaim: "a heading; the text under it carries the claims" },
  "join.compare_page.keep_text": { sha: "23814122ea8d", noClaim: "names where the business sells today; the table under it carries the claims" },
  "join.compare_page.faq_when.q": { sha: "74190cb9ed47", noClaim: "a question; its answer carries the claims" },
  "join.compare_page.faq_when.a": { sha: "666fd4458808", noClaim: "says who does not need a shop here; no feature is promised" },
  "join.compare_page.cost.fee": {
    sha: "d041cd926353",
    claims: [
      { says: "an order the business took itself (phone, WhatsApp) is not counted", check: "pytest:tests/test_meh4320_product_order_ledger.py::test_an_order_the_business_entered_itself_is_not_counted" },
      { says: "the price page says orders on WhatsApp, phone or another site are not counted", check: () => he.pricing.page.results_lead.includes("הזמנות בוואטסאפ, בטלפון או באתר אחר שלכם לא נספרות") },
      { says: "the shop without paid orders or sign-ups stays, free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
    ],
  },
  "join.compare_page.lead": {
    sha: "7bf47fc126d9",
    claims: [
      { says: "an approved business is public, so people searching for food reach it", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
      { says: "the search reads its products", check: "pytest:tests/test_search.py::TestProducerSearch::test_matches_product_name" },
      { says: "workshops are listed too", check: () => hasFeature("experiences") },
    ],
  },
  "join.compare_page.pick_label": { sha: "75f65a18013f", noClaim: "a choice about the reader's own business" },
  "join.compare_page.tab_social": { sha: "6906744950d3", noClaim: "a choice about the reader's own business" },
  "join.compare_page.tab_site": { sha: "a86889ee01dc", noClaim: "a choice about the reader's own business" },
  "join.compare_page.col_topic": { sha: "bc7b79834a59", noClaim: "a table heading" },
  "join.compare_page.col_site": { sha: "011f0d5fce5a", noClaim: "a table heading" },
  "join.compare_page.col_page": { sha: "cce7b46bbb07", noClaim: "a table heading" },
  "join.compare_page.stronger": { sha: "ef3178d2d19f", noClaim: "the mark on the stronger side of a row" },
  "join.compare_page.social.scene_other": { sha: "a10565af35dc", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.social.scene_ours": { sha: "3f3b7dd75cdb", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.social.ask": { sha: "25f1d130b5bb", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.social.reply": { sha: "9d0745c1ebe6", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.social.ask2": { sha: "01815672a95e", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.social.product": { sha: "fc684af1a0eb", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.social.price": { sha: "2ddc1993ea3c", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.social.delivery": { sha: "924f229e5514", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.social.order": { sha: "407e580633cc", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.social.table_title": { sha: "aa272e7183a8", noClaim: "a heading; the text under it carries the claims" },
  "join.compare_page.social.rows.audience.topic": { sha: "140009f422cd", noClaim: "a table heading" },
  "join.compare_page.social.rows.audience.other": { sha: "cdcca836780d", noClaim: "describes what the business has today, not what the site does" },
  "join.compare_page.social.rows.audience.ours": { sha: "cf25b8b262fc", noClaim: "names who comes to a food directory; no feature is promised" },
  "join.compare_page.social.rows.found.topic": { sha: "6ec492fea741", noClaim: "a table heading" },
  "join.compare_page.social.rows.found.other": { sha: "e557675f5d57", noClaim: "describes what the business has today, not what the site does" },
  "join.compare_page.social.rows.found.ours": {
    sha: "be0fab31b6f4",
    claims: [
      { says: "a product is searched", check: "pytest:tests/test_search.py::TestProducerSearch::test_matches_product_name" },
      { says: "a city is searched", check: "pytest:tests/test_search.py::TestSearchMatchesDeliveryCity::test_matches_delivery_city_when_own_city_differs" },
      { says: "the map draws the business", check: "vitest:__tests__/MapOnePinPerBusiness.test.jsx::draws one pin per business: the branch, or the first point of a pickup-only business" },
    ],
  },
  "join.compare_page.social.rows.prices.topic": { sha: "914c96e695be", noClaim: "a table heading" },
  "join.compare_page.social.rows.prices.other": { sha: "e6095cfb0212", noClaim: "describes what the business has today, not what the site does" },
  "join.compare_page.social.rows.prices.ours": {
    sha: "4c8a1280360b",
    claims: [
      { says: "the products are one section of the shop", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
    ],
  },
  "join.compare_page.social.rows.orders.topic": { sha: "3c35dcf7f55f", noClaim: "a table heading" },
  "join.compare_page.social.rows.orders.other": { sha: "eb8d473de34d", noClaim: "describes what the business has today, not what the site does" },
  "join.compare_page.social.rows.orders.ours": {
    sha: "53d73696ac23",
    claims: [
      { says: "ordering works when the business switched it on", check: "pytest:tests/test_meh3216_order_cart.py::test_a_business_taking_orders_says_so_on_both_reads" },
      { says: "and is off until then", check: "pytest:tests/test_meh3216_order_cart.py::test_ordering_switched_off_or_never_set_reads_false" },
    ],
  },
  "join.compare_page.social.rows.contact.topic": { sha: "784a42751505", noClaim: "a table heading" },
  "join.compare_page.social.rows.contact.other": { sha: "f6831851cfbe", noClaim: "describes what the business has today, not what the site does" },
  "join.compare_page.social.rows.contact.ours": { sha: "99588ab03716", noClaim: "says this side stays on social media" },
  "join.compare_page.social.steps_title": { sha: "641eb1ebb398", noClaim: "a heading; the text under it carries the claims" },
  "join.compare_page.social.note": { sha: "abbb93e4bf28", noClaim: "when the comparison was checked, and that we are not connected to those companies" },
  "join.compare_page.social.steps.open": {
    sha: "dcdc919567f8",
    claims: [
      { says: "at sign-up, rows read from the menu wait for her in the dashboard", check: "vitest:__tests__/SignupImportOpener.test.jsx::keeps rows for the dashboard review, and drops them after 14 days" },
      { says: "a photo of the menu is read into product rows, nothing saved yet", check: "pytest:tests/test_meh3430_menu_import.py::test_read_returns_rows_and_saves_nothing" },
      { says: "the owner checks and edits the rows before they are published", check: "vitest:__tests__/MenuImport.test.jsx::publish sends the edited rows and reloads the list" },
      { says: "until it is approved the shop is not public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "once approved it is", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
    ],
  },
  "join.compare_page.social.steps.link": {
    sha: "b72bd9000746",
    claims: [
      { says: "each shop has a short link", check: () => hasFeature("vanity_link") },
      { says: "and a QR code", check: () => hasFeature("qr_code") },
      { says: "the code leads to the shop", check: "vitest:__tests__/BusinessQr.test.js::points at /producer/{id}, not at the slug" },
    ],
  },
  "join.compare_page.social.steps.post": {
    sha: "f7804b5efcdf",
    claims: [
      { says: "the link to send", check: () => hasFeature("vanity_link") },
    ],
  },
  "join.compare_page.social.faq.market.q": { sha: "b85ba7e63330", noClaim: "a question; its answer carries the claims" },
  "join.compare_page.social.faq.market.a": {
    sha: "d3dd7cdcfedd",
    claims: [
      { says: "each place has its own hours", check: "pytest:tests/test_owner_mcp_hours.py::test_list_shows_each_place_with_its_hours" },
      { says: "a market stand shows with its own hours", check: "vitest:__tests__/BusinessTwinFacts.test.js::a market stand is a pickup point with its own hours" },
      { says: "the business is on the map, by its first point when it has no branch", check: "vitest:__tests__/MapOnePinPerBusiness.test.jsx::draws one pin per business: the branch, or the first point of a pickup-only business" },
      { says: "a stand is enough to join", check: "vitest:__tests__/SubmissionGateMarketStand.test.js::a market_stand row with a town satisfies it" },
      { says: "ordering can stay off", check: "pytest:tests/test_meh3216_order_cart.py::test_ordering_switched_off_or_never_set_reads_false" },
    ],
  },
  "join.compare_page.social.faq.phone.q": { sha: "31495dad3237", noClaim: "a question; its answer carries the claims" },
  "join.compare_page.social.faq.phone.a": {
    sha: "59ee69f953db",
    claims: [
      { says: "the owner adds an order taken by phone", check: "pytest:tests/test_meh4200_owner_order.py::test_an_owner_order_is_born_confirmed_with_no_code" },
      { says: "it is in the same list as the others", check: "vitest:__tests__/ManualOrder.test.jsx::opens the list that holds the order just added" },
    ],
  },
  "join.compare_page.social.faq.price.q": { sha: "12722671f681", noClaim: "a question; its answer carries the claims" },
  "join.compare_page.social.faq.price.a": {
    sha: "4b15a99a276e",
    claims: [
      { says: "a product with no price says \"מחיר בפנייה\"", check: "vitest:__tests__/ProductOptionalPrice.test.jsx::the sheet says «מחיר בפנייה» (MEH-3973; was «מחיר משתנה לפי עונה», MEH-2924)" },
      { says: "a product takes a number of days ahead", check: "pytest:tests/test_meh4344_products_bulk.py::test_sold_out_and_lead_days_in_one_call" },
    ],
  },
  "join.compare_page.social.faq.weekly.q": { sha: "9a40ece40faa", noClaim: "a question; its answer carries the claims" },
  "join.compare_page.social.faq.weekly.a": {
    sha: "40bf0da3288b",
    claims: [
      { says: "a product is marked sold out", check: "pytest:tests/test_meh4344_products_bulk.py::test_sold_out_and_lead_days_in_one_call" },
      { says: "one press reads the sheet again and applies its prices", check: "pytest:tests/test_catalog_sheet_door.py::test_running_again_applies_a_new_price" },
      { says: "the press is \"עדכון עכשיו\"", check: "vitest:__tests__/CatalogSync.test.jsx::1 sheet: when it was last updated, «update now» reads it again" },
    ],
  },
  "join.compare_page.social.faq.address.q": { sha: "d561537ca4e2", noClaim: "a question; its answer carries the claims" },
  "join.compare_page.social.faq.address.a": {
    sha: "2a44093baf58",
    claims: [
      { says: "an approximate location keeps its street and pin off the page", check: "pytest:tests/test_meh3610_group_buy_bag_parity.py::test_an_approximate_branch_keeps_its_street_and_pin_off_the_page" },
      { says: "a pin in the town itself stands for it", check: "pytest:tests/test_meh2480_city_centroid.py::TestRegistrationTownOnly::test_town_only_creates_an_approximate_primary_branch" },
      { says: "the choice is a live tool of the page", check: () => hasFeature("map_precision") },
    ],
  },
  "join.compare_page.social.faq.workshops.q": { sha: "e04456b1cdae", noClaim: "a question; its answer carries the claims" },
  "join.compare_page.social.faq.workshops.a": {
    sha: "1eb7b4c81a77",
    claims: [
      { says: "a workshop-only host passes approval with no products", check: "pytest:tests/test_meh4423_workshop_host_gate.py::test_submit_passes_for_a_workshop_only_host" },
      { says: "people sign up to a workshop on the site", check: "pytest:tests/test_meh3179_billing_ledger.py::TestRegistrations::test_experience_signup_is_counted_for_the_hosts_business" },
    ],
  },
  "join.compare_page.site.scene_title": { sha: "51ae435fe55c", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.site.scene_other": { sha: "ecf2bbf075cd", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.site.scene_ours": {
    sha: "08e0cbca98a6",
    claims: [
      { says: "a product and a town find the business", check: "pytest:tests/test_search.py::TestProducerSearch::test_matches_product_name" },
    ],
  },
  "join.compare_page.site.product": { sha: "fc684af1a0eb", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.site.place": { sha: "39ef0f92531e", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.site.external_order": { sha: "c02dba4b043a", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.site.address": { sha: "7c3bc7f877c1", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.site.cart": { sha: "a0c0c5bd5a39", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.site.checkout": { sha: "18bb99965723", noClaim: "words of the sample scene, marked \"עסק לדוגמה\"" },
  "join.compare_page.site.table_title": { sha: "fe5085405844", noClaim: "a heading; the text under it carries the claims" },
  "join.compare_page.site.rows.found.topic": { sha: "3188fce9c428", noClaim: "a table heading" },
  "join.compare_page.site.rows.found.other": { sha: "524e29cf6990", noClaim: "describes what the business has today, not what the site does" },
  "join.compare_page.site.rows.found.ours": {
    sha: "42dadb9eacfe",
    claims: [
      { says: "a product is searched", check: "pytest:tests/test_search.py::TestProducerSearch::test_matches_product_name" },
      { says: "a city is searched", check: "pytest:tests/test_search.py::TestSearchMatchesDeliveryCity::test_matches_delivery_city_when_own_city_differs" },
      { says: "the map draws the business", check: "vitest:__tests__/MapOnePinPerBusiness.test.jsx::draws one pin per business: the branch, or the first point of a pickup-only business" },
    ],
  },
  "join.compare_page.site.rows.orders.topic": { sha: "9768efca1d4a", noClaim: "a table heading" },
  "join.compare_page.site.rows.orders.other": { sha: "7e3232044103", noClaim: "describes what the business has today, not what the site does" },
  "join.compare_page.site.rows.orders.ours": {
    sha: "be084f57364e",
    claims: [
      { says: "a product marked sold out cannot be ordered", check: "pytest:tests/test_meh3216_order_quote.py::test_below_the_minimum_and_a_gone_product_answer_as_the_order_route_does" },
      { says: "with the setting on, no hour on Shabbat is offered", check: "pytest:tests/test_meh3262_order_windows.py::test_shabbat_hours_are_dropped_only_for_an_observant_business" },
      { says: "a holiday closes the same way", check: "pytest:tests/test_meh3296_order_notifications.py::test_rosh_hashana_into_shabbat_is_one_closed_stretch" },
      { says: "an order nobody answered brings the business a reminder", check: "pytest:tests/test_meh3296_order_notifications.py::test_a_new_order_owes_the_business_a_message_and_a_reminder_and_the_buyer_a_word" },
    ],
  },
  "join.compare_page.site.rows.payment.topic": { sha: "85184e631918", noClaim: "a table heading" },
  "join.compare_page.site.rows.payment.other": { sha: "f91d8ceba820", noClaim: "describes what the business has today, not what the site does" },
  "join.compare_page.site.rows.payment.ours": {
    sha: "e1b78edb88bf",
    claims: [
      { says: "the money goes straight to the business", check: () => he.pricing.page.money_body.startsWith("עובר ישירות אליכם") },
      { says: "the site has no \"paid\" step of its own", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
    ],
  },
  "join.compare_page.site.rows.design.topic": { sha: "ad2611f1dee4", noClaim: "a table heading" },
  "join.compare_page.site.rows.design.other": { sha: "a215e980ee0e", noClaim: "describes what the business has today, not what the site does" },
  "join.compare_page.site.rows.design.ours": {
    sha: "90a6d8556350",
    claims: [
      { says: "each shop's address is inside Mehamakor", check: "pytest:tests/test_indexnow.py::TestUrlShapesMatchSitemap::test_producer_with_slug" },
      { says: "one page draws every shop", check: () => existsSync(path.join(FRONTEND, "app/[locale]/producer/[id]/page.js")) },
    ],
  },
  "join.compare_page.site.rows.cost.topic": { sha: "981989e3b781", noClaim: "a table heading" },
  "join.compare_page.site.rows.cost.other": { sha: "7e3232044103", noClaim: "describes what the business has today, not what the site does" },
  "join.compare_page.site.rows.cost.ours": {
    sha: "5522adb275be",
    claims: [
      { says: "the shop is free, and stays free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "a commission counts on orders through the site", check: "pytest:tests/test_meh4320_product_order_ledger.py::test_a_handed_order_counts_once_on_its_confirmed_goods_total" },
      { says: "and on paid sign-ups", check: "pytest:tests/test_meh3179_billing_ledger.py::TestRegistrations::test_experience_signup_is_counted_for_the_hosts_business" },
    ],
  },
  "join.compare_page.site.steps_title": { sha: "5c4a67dd03f6", noClaim: "a heading; the text under it carries the claims" },
  "join.compare_page.site.steps.import": {
    sha: "65d1d87d3c2e",
    claims: [
      { says: "the sign-up reads the site's details", check: "pytest:tests/test_meh297_signup_import.py::test_scan_returns_the_details_and_rows_and_needs_no_account" },
      { says: "Shopify products and prices", check: "pytest:tests/test_meh297_signup_import.py::test_shopify_list_wins_over_the_one_marked_up_product" },
      { says: "WooCommerce products and prices", check: "pytest:tests/test_meh297_signup_import.py::test_woocommerce_prices_come_in_minor_units" },
      { says: "nothing is read before the owner confirms the site is hers", check: "pytest:tests/test_meh297_signup_import.py::test_scan_refuses_without_the_ownership_tick" },
      { says: "until it is approved the shop is not public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
    ],
  },
  "join.compare_page.site.steps.photos": {
    sha: "d3cb5e0e5d04",
    claims: [
      { says: "the reading of a site brings no photos", check: () => /"photos": \[\],/.test(readFileSync(path.join(REPO, "backend/app/services/site_scan.py"), "utf8")) },
    ],
  },
  "join.compare_page.site.steps.main_link": {
    sha: "1e19dbf77bd4",
    claims: [
      { says: "the main button opens the site, WhatsApp or the phone", check: () => ["website", "whatsapp", "phone"].every((k) => Boolean(contactHref(k, SAMPLE))) },
    ],
  },
  "join.compare_page.site.note": { sha: "0acf1c3b1a8c", noClaim: "when the comparison was checked, and that we are not connected to those companies" },
  "join.compare_page.site.faq.system.q": { sha: "8e339329185d", noClaim: "a question; its answer carries the claims" },
  "join.compare_page.site.faq.system.a": {
    sha: "4de62e63a704",
    claims: [
      { says: "a site with nothing to import says so", check: "vitest:__tests__/SignupImportOpener.test.jsx::says so when the site gave nothing to import" },
      { says: "a menu is read from a photo or a file", check: "pytest:tests/test_meh3430_menu_import.py::test_read_returns_rows_and_saves_nothing" },
      { says: "a Google sheet is connected", check: "pytest:tests/test_catalog_sheet_door.py::test_connecting_a_sheet_reads_it_and_makes_drafts" },
    ],
  },
  "join.compare_page.site.faq.google.q": { sha: "819282240a70", noClaim: "a question; its answer carries the claims" },
  "join.compare_page.site.faq.google.a": {
    sha: "50f4f6988182",
    claims: [
      { says: "shops are listed for search engines", check: "vitest:__tests__/sitemap.test.js::walks past 100: 150 businesses → 150 Hebrew URLs, no /en twins" },
      { says: "from the shop people go on to the business's site", check: () => contactHref("website", SAMPLE)?.startsWith(SAMPLE.website) },
    ],
  },
  "join.compare_page.site.faq.stock.q": { sha: "9a6e4f9290c0", noClaim: "a question; its answer carries the claims" },
  "join.compare_page.site.faq.stock.a": {
    sha: "5ca4c2fff748",
    claims: [
      { says: "stock is a switch the owner turns", check: "pytest:tests/test_meh4344_products_bulk.py::test_sold_out_and_lead_days_in_one_call" },
      { says: "one press reads the sheet again and applies its prices", check: "pytest:tests/test_catalog_sheet_door.py::test_running_again_applies_a_new_price" },
    ],
  },
  "join.compare_page.site.faq.shipping.q": { sha: "1d07ca9d5852", noClaim: "a question; its answer carries the claims" },
  "join.compare_page.site.faq.shipping.a": {
    sha: "91746ed478a9",
    claims: [
      { says: "a nationwide business comes up in a search for delivery to a city", check: "pytest:tests/test_delivery_exclusion.py::test_filter_returns_nationwide_producer_for_non_excluded_city" },
      { says: "the option carries these words", check: () => he.dashboard.producer.delivery.delivery_nationwide === "משלוחים לכל הארץ" },
    ],
  },
  "join.compare_page.faq_title": { sha: "ad3a1c4a8887", noClaim: "a heading; the text under it carries the claims" },
  "join.compare_page.cost.when": {
    sha: "f158f829e559",
    claims: [
      { says: "the commission is only on the part above the free amount", check: "pytest:tests/test_meh3180_monthly_statement.py::test_the_commission_is_only_on_the_part_above_the_threshold_and_has_no_cap" },
      { says: "{threshold} and {noticeDays} are the price list's numbers", check: () => VALUES.threshold === numberFormat("en-US").format(latestPriceList().thresholdPaidBookingsPerMonth) && VALUES.noticeDays === String(latestPriceList().noticeDays) && latestPriceList().noticeDays > 0 },
      { says: "billing cannot start before the written notice is built and recorded", check: "pytest:tests/test_meh3180_billing_state.py::test_the_switch_stays_off_while_a_known_hole_is_open" },
    ],
  },
  "join.compare_page.cost.now": {
    sha: "c3f7b44101ae",
    claims: [
      { says: "the shop is free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "in the launch period the tools are free", check: () => currentPriceList().phase === "launch" },
      { says: "nothing is charged", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "join.compare_page.cost.money": {
    sha: "958bc15c42dd",
    claims: [
      { says: "the money goes straight to the business", check: () => he.pricing.page.money_body.startsWith("עובר ישירות אליכם") },
      { says: "the price list promises the same summary before a charge", check: () => he.pricing.page.dispute_body.startsWith("לפני כל חיוב נשלח סיכום של ההזמנות") },
      { says: "no charge is sent today", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "join.compare_page.faq_leave.q": { sha: "ae51a150aeb9", noClaim: "a question; its answer carries the claims" },
  "join.compare_page.faq_leave.a": {
    sha: "fdd757b5cab2",
    claims: [
      { says: "we remove a business on request: the admin deletes it", check: "pytest:tests/test_admin_delete_producer.py::test_admin_delete_self_registered_producer_unlinks_fk" },
      { says: "the business keeps its customers in its own list", check: "pytest:tests/test_meh3561_order_customers.py::test_one_row_per_phone_latest_name_count_and_date" },
    ],
  },
  "join.compare.eyebrow": { sha: "42355a954963", noClaim: "a heading; the text under it carries the claims" },
  "join.compare.heading": { sha: "1ebb2c35ca73", noClaim: "a heading; the text under it carries the claims" },
  "join.compare.full_link": { sha: "2403e621e740", noClaim: "a link label" },
  "join.compare.col_social": { sha: "b56131f3aa15", noClaim: "a table heading" },
  "join.compare.rows.seen.social": { sha: "931b1b0d1e1a", noClaim: "describes what the business has today, not what the site does" },
  "join.compare.rows.prices.social": { sha: "697d00bac0bf", noClaim: "describes what the business has today, not what the site does" },
  "join.compare.rows.hours.social": { sha: "2e7088b61acd", noClaim: "describes what the business has today, not what the site does" },
  "join.compare.rows.orders.social": { sha: "3b8765846216", noClaim: "describes what the business has today, not what the site does" },
  "join.compare.rows.reviews.social": { sha: "21939c001c72", noClaim: "describes what the business has today, not what the site does" },
  "join.compare.note": {
    sha: "414b8bf1169e",
    claims: [
      { says: "each business has a short link to share next to its other channels", check: () => hasFeature("vanity_link") },
    ],
  },
};
