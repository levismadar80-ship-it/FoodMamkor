/**
 * Module:   site-claims ledger, the six product joining pages
 * Purpose:  Every sentence of /join/for/<type> for cakes, bakery, farm, dairy
 *           and eggs, pantry and cooked food, tied to the test that holds it.
 * Touches:  nothing; spread into SITE_CLAIMS by ./ledger.js.
 * Does NOT: hold the workshops page (./ledger-join-workshops.js).
 * Related:  frontend/__tests__/site-claims/ledger.js (the shape, and why)
 * History:  MEH-4406 (Sapir 25/12). Nine of these texts were wrong or said too
 *           much, and were rewritten before they were added here.
 */
// Claims that several pages make, written once.
const C1 = { says: "the shop lists products with prices", check: "pytest:tests/test_meh3262_order_windows.py::test_the_menu_lists_only_what_can_be_ordered_with_prices_in_agorot" };
const C2 = { says: "the owner sets the days and hours for orders", check: "pytest:tests/test_meh3262_order_windows.py::test_owner_saves_her_week_and_reads_it_back_in_order" };
const C3 = { says: "customers filter businesses by city", check: "pytest:tests/test_meh1176_like_escape.py::TestProducersListEscaping::test_city_filter_composability_unchanged" };
const C4 = { says: "the product shows its ingredients and allergens", check: "vitest:__tests__/ProductSheetAllergens.test.jsx::many allergens + ingredients: both blocks, one declaration line" };
const C5 = { says: "each size has its own price", check: "pytest:tests/test_meh3617_product_variants.py::test_many_variants_two_sizes_are_two_lines_each_at_its_price" };
const C6 = { says: "a deposit is taken first, and the balance marks the order paid", check: "pytest:tests/test_order_payments.py::test_a_deposit_then_the_balance_marks_it_paid" };
const C7 = { says: "the customer pays through the business's own link", check: "pytest:tests/test_meh4199_order_prepay_link.py::test_a_confirmed_unpaid_order_shows_the_link" };
const C8 = { says: "the contact button opens the channel the business chose, here a phone call", check: "vitest:__tests__/ProductSheet.test.jsx::phone primary → tel: link, same tab, no WhatsApp tracking" };
const C25 = { says: "or its own site", check: "vitest:__tests__/ProductSheet.test.jsx::website primary → 'לאתר של בית העסק' + UTM-tagged href in a new tab, rel keeps noopener and DROPS noreferrer" };
const C9 = { says: "the list shows only real businesses, and only when there are three", check: "vitest:__tests__/JoinTypePages.test.jsx::hides the list with two businesses, and when the API is down" };
const C10 = { says: "special holiday hours are saved and shown", check: "pytest:tests/test_meh2264_special_hours_b.py::test_owner_put_writes_special_hours_and_detail_read_carries_it" };
const C11 = { says: "the day sheet shows what to pack and who collects", check: "vitest:__tests__/OrderDaySheet.test.jsx::shows what to pack, the places, and a delivery with Waze and a call" };
const C12 = { says: "a weekly order starts one repeat", check: "pytest:tests/test_meh3933_order_repeats.py::test_an_order_with_every_week_starts_one_repeat" };
const C13 = { says: "and next week's order is made without the customer", check: "pytest:tests/test_meh3933_order_repeats.py::test_when_due_one_order_is_made_and_a_second_run_makes_none" };
const C14 = { says: "each place shows its own hours", check: "pytest:tests/test_meh4198_point_schedule.py::test_each_point_shows_its_own_hours_or_the_shared_week" };
const C15 = { says: "the button shows when the owner marks the product out", check: "vitest:__tests__/RestockControl.test.jsx::marked out by the owner: \"לעדכן אותי\" instead of \"הוספה\"" };
const C16 = { says: "each area has its days, minimum and cost", check: "pytest:tests/test_meh3484_delivery_zones.py::test_a_zone_gives_its_cities_its_days_minimum_fee_and_threshold" };
const C17 = { says: "the page shows them per city", check: "pytest:tests/test_meh3484_delivery_zones.py::test_the_public_page_shows_each_citys_days_zone_and_threshold" };
const C18 = { says: "a customer checks a town and gets day and minimum", check: "vitest:__tests__/DeliveryChecker.test.jsx::state 3 — yes with details: day + minimum on the secondary line" };
const C19 = { says: "a group that ends below its minimum is closed", check: "pytest:tests/test_meh3287_group_buy_expiry.py::test_open_group_past_deadline_is_cancelled_and_each_participant_mailed" };
const C20 = { says: "the owner writes the shops and the page shows them", check: "pytest:tests/test_meh3977_partner_stores_api.py::test_owner_put_writes_partner_stores_and_page_shows_them" };
const C21 = { says: "each unit has its own label", check: "vitest:__tests__/ProductPriceUnit.test.jsx::every unit has a Hebrew and an English label" };
const C26 = { says: "and the customer sees the price per unit", check: "vitest:__tests__/ProductPriceUnit.test.jsx::a range per kg keeps the range and adds \"לק״ג\"" };
const C22 = { says: "a photo of the price list is read into rows to check", check: "pytest:tests/test_meh3430_menu_import.py::test_read_returns_rows_and_saves_nothing" };
const C23 = { says: "and become products after the owner checks them", check: "pytest:tests/test_meh3430_menu_import.py::test_publish_creates_products_for_this_business_only" };
const C24 = { says: "a time sooner than the owner's notice is not offered", check: "pytest:tests/test_meh3262_order_windows.py::test_a_slot_closer_than_the_lead_time_is_not_offered" };
const C27 = { says: "the owner sets the group's minimum and end date", check: "pytest:tests/_test_group_buys_api__p01.py::TestCreate::test_create_happy" };
const C28 = { says: "and the date must be ahead", check: "pytest:tests/_test_group_buys_api__p01.py::TestCreate::test_deadline_must_be_future" };
const C29 = { says: "the customer picks a time out of the ones the business offers", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_slot_the_business_does_not_offer_is_refused" };
const C30 = { says: "a product shows its photo", check: "vitest:__tests__/OrderSheetLines.test.jsx::many lines: a photo line shows the photo, decorative; a failed photo falls back to the initial" };

export const JOIN_TYPES_CLAIMS = {
  "join_types.bakery.h1": {
    sha: "716d5c7fe5e5",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.bakery.intro": {
    sha: "ce8bba640eb7",
    claims: [C1, { says: "opening hours show on the page", check: "vitest:__tests__/ProducerHoursSection.test.jsx::store hours with no location: the \"שעות\" section renders and the location section does not" }, C2, C3],
  },
  "join_types.bakery.list_heading": {
    sha: "67403ea1f679",
    claims: [C9],
  },
  "join_types.bakery.nav_label": {
    sha: "34d9195d7861",
    noClaim: "a link name",
  },
  "join_types.bakery.p1_body": {
    sha: "c4b0164ea933",
    claims: [C29, C11],
  },
  "join_types.bakery.p1_title": {
    sha: "046232219521",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.bakery.p2_body": {
    sha: "b345ec3c9cf6",
    claims: [C12, C13],
  },
  "join_types.bakery.p2_title": {
    sha: "8357a131e530",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.bakery.p3_body": {
    sha: "7f6a4e21a8f6",
    claims: [C10, { says: "a break shows its return date", check: "vitest:__tests__/ProducerHeaderTrustStrip.test.jsx::renders the gold vacation status when on vacation" }],
  },
  "join_types.bakery.p3_title": {
    sha: "2a60830b4f5c",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.bakery.q1_a": {
    sha: "fdcc9a6be626",
    claims: [C14, { says: "and its opening hours", check: "vitest:__tests__/MiniMap.test.jsx::labels each point, and adds its opening hours when present" }, { says: "a shop can also have a stand, with its own place and hours", check: "pytest:tests/test_meh4423_market_stand_signup.py::test_a_shop_that_also_has_a_stand_keeps_its_branch" }],
  },
  "join_types.bakery.q1_q": {
    sha: "96a1da74eeb9",
    noClaim: "a question",
  },
  "join_types.bakery.q2_a": {
    sha: "b2c529504151",
    claims: [C15, { says: "a customer asks and gets one email when it is back", check: "pytest:tests/test_meh4000_restock_requests.py::test_back_in_stock_sends_one_email_each_and_only_once" }],
  },
  "join_types.bakery.q2_q": {
    sha: "b92b0f6b4f29",
    noClaim: "a question",
  },
  "join_types.bakery.screen_alt": {
    sha: "df41de5a6480",
    noClaim: "describes the sample picture, marked \"עסק לדוגמה\"",
  },
  "join_types.cakes.h1": {
    sha: "d8802e3049fe",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.cakes.intro": {
    sha: "16fd6ea3932e",
    claims: [C1, C30, C29, C3],
  },
  "join_types.cakes.list_heading": {
    sha: "8f613076d887",
    claims: [C9],
  },
  "join_types.cakes.nav_label": {
    sha: "87bf170dd622",
    noClaim: "a link name",
  },
  "join_types.cakes.p1_body": {
    sha: "39352061b52b",
    claims: [{ says: "a product can ask for more days", check: "pytest:tests/test_meh3932_product_lead_days.py::test_a_slot_sooner_than_the_lead_is_refused_with_the_name" }, C2, { says: "the business is told of a new order", check: "pytest:tests/test_meh3296_order_notifications.py::test_the_business_gets_the_approved_new_order_text_by_email" }, { says: "the owner confirms it", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_confirming_sets_the_final_total_and_a_pickup_code" }, { says: "a confirmed order goes on to pickup", check: "pytest:tests/test_meh4180_slot_places.py::test_a_confirmed_order_is_picked_up_at_its_point_not_the_primary" }, { says: "the owner proposes a change and the customer accepts it", check: "pytest:tests/_test_meh3263_order_route__p02.py::test_a_proposed_change_becomes_the_order_when_the_buyer_accepts" }],
  },
  "join_types.cakes.p1_title": {
    sha: "38b8a8f8e1a2",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.cakes.p2_body": {
    sha: "f8d6815423cb",
    claims: [C4, C5],
  },
  "join_types.cakes.p2_title": {
    sha: "2e97a75452b8",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.cakes.p3_body": {
    sha: "500966e37338",
    claims: [C6, C7],
  },
  "join_types.cakes.p3_title": {
    sha: "b46fff1f733f",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.cakes.q1_a": {
    sha: "40ef60f99e42",
    claims: [{ says: "custom requests open with a switch", check: "pytest:tests/test_meh4390_custom_requests.py::test_the_owner_switches_custom_requests_on_and_an_older_form_keeps_it" }, { says: "the business answers with a price the customer accepts", check: "pytest:tests/test_meh4390_custom_requests.py::test_the_price_comes_only_from_a_proposal_the_buyer_accepts" }, C8, C25],
  },
  "join_types.cakes.q1_q": {
    sha: "fdfe0aca116d",
    noClaim: "a question",
  },
  "join_types.cakes.q2_a": {
    sha: "c4972246e304",
    claims: [{ says: "on a date the owner closed, nothing can be ordered", check: "pytest:tests/test_meh3262_order_windows.py::test_the_menu_offers_nothing_on_a_date_the_owner_closed_or_on_vacation" }, { says: "and the business stays on the list", check: "pytest:tests/test_meh3219_b5_vacation_expiry.py::test_a_date_the_owner_closed_keeps_the_business_listed" }, { says: "a business on a break is off the list until it returns", check: "pytest:tests/test_meh3219_b5_vacation_expiry.py::test_return_day_itself_still_hidden" }],
  },
  "join_types.cakes.q2_q": {
    sha: "b03217acfec3",
    noClaim: "a question",
  },
  "join_types.cakes.screen_alt": {
    sha: "774081a66eb3",
    noClaim: "describes the sample picture, marked \"עסק לדוגמה\"",
  },
  "join_types.cooked.h1": {
    sha: "f04ac15ffd84",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.cooked.intro": {
    sha: "74c8ff497de2",
    claims: [C1, C2, C16, C3],
  },
  "join_types.cooked.list_heading": {
    sha: "98997c04b94e",
    claims: [C9],
  },
  "join_types.cooked.nav_label": {
    sha: "9310844990e6",
    noClaim: "a link name",
  },
  "join_types.cooked.p1_body": {
    sha: "3a2ac32950d7",
    claims: [C24, C1],
  },
  "join_types.cooked.p1_title": {
    sha: "5beca3c8f5af",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.cooked.p2_body": {
    sha: "e8c2b6a9cac2",
    claims: [{ says: "the day's list counts each item, waiting apart from confirmed", check: "pytest:tests/test_daily_stock.py::test_prep_list_many_lines_by_variant" }, C11, { says: "and groups the orders by place", check: "vitest:__tests__/OrderDaySheet.test.jsx::many places: a group each, deliveries in driving order" }],
  },
  "join_types.cooked.p2_title": {
    sha: "88a2d6061643",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.cooked.p3_body": {
    sha: "ebf519a551e6",
    claims: [C4],
  },
  "join_types.cooked.p3_title": {
    sha: "12594fe10ce4",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.cooked.q1_a": {
    sha: "a68c4c5d051f",
    claims: [C8, C25],
  },
  "join_types.cooked.q1_q": {
    sha: "07d04445ef7f",
    noClaim: "a question",
  },
  "join_types.cooked.q2_a": {
    sha: "316e8cc9f1de",
    claims: [C22, C23],
  },
  "join_types.cooked.q2_q": {
    sha: "632ac33f282c",
    noClaim: "a question",
  },
  "join_types.cooked.screen_alt": {
    sha: "2af7facb9ef1",
    noClaim: "describes the sample picture, marked \"עסק לדוגמה\"",
  },
  "join_types.cooked.screen_note": {
    sha: "46f7dfff2778",
    noClaim: "a caption: names the screen in the picture",
  },
  "join_types.dairy_eggs.h1": {
    sha: "03b2db0e7259",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.dairy_eggs.intro": {
    sha: "ec6bb0724236",
    claims: [C1, C14, C3],
  },
  "join_types.dairy_eggs.list_heading": {
    sha: "af3bb332e4ff",
    claims: [C9],
  },
  "join_types.dairy_eggs.nav_label": {
    sha: "79459ab57053",
    noClaim: "a link name",
  },
  "join_types.dairy_eggs.p1_body": {
    sha: "c23e14f03719",
    claims: [C21, C26],
  },
  "join_types.dairy_eggs.p1_title": {
    sha: "4a6fa88a44ca",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.dairy_eggs.p2_body": {
    sha: "08c512fd3c32",
    claims: [C12, C13],
  },
  "join_types.dairy_eggs.p2_title": {
    sha: "a773e8ea2064",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.dairy_eggs.p3_body": {
    sha: "8c863534a974",
    claims: [C16, C17, C18],
  },
  "join_types.dairy_eggs.p3_title": {
    sha: "fc3178b50c3e",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.dairy_eggs.q1_a": {
    sha: "28ddb4b9e50c",
    claims: [{ says: "a checked licence gives the verified badge", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_stamps_verified_at_and_doc_type" }, { says: "only a checked, unexpired certificate counts as kosher", check: "pytest:tests/test_meh986_kosher_verified.py::test_kosher_filter_excludes_free_text_only_producer" }, { says: "and an expired one does not", check: "pytest:tests/test_meh986_kosher_verified.py::test_kosher_filter_excludes_expired_cert" }, { says: "the verified badge shows on the card", check: "vitest:__tests__/ProducerCard.test.jsx::renders the verified badge via BadgeRow when verification_tier='verified'" }, { says: "the kosher badge shows on the business page", check: "vitest:__tests__/ProducerHeaderMetaLines.test.jsx::with kashrut badges: ONE outlined kosher chip in the tags row, above the status line (Sapir 28/12)" }],
  },
  "join_types.dairy_eggs.q1_q": {
    sha: "f04be6479cc0",
    noClaim: "a question",
  },
  "join_types.dairy_eggs.q2_a": {
    sha: "fcd02815366b",
    claims: [C15],
  },
  "join_types.dairy_eggs.q2_q": {
    sha: "daf1b780819b",
    noClaim: "a question",
  },
  "join_types.dairy_eggs.screen_alt": {
    sha: "19273d953eae",
    noClaim: "describes the sample picture, marked \"עסק לדוגמה\"",
  },
  "join_types.farm.h1": {
    sha: "f3b559bdaad9",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.farm.intro": {
    sha: "830f79fcfc61",
    claims: [C1, C14, C16, C3],
  },
  "join_types.farm.list_heading": {
    sha: "40760008d8a0",
    claims: [C9],
  },
  "join_types.farm.nav_label": {
    sha: "b831b39de2e1",
    noClaim: "a link name",
  },
  "join_types.farm.p1_body": {
    sha: "20ed684efcf7",
    claims: [C16, C17, C18],
  },
  "join_types.farm.p1_title": {
    sha: "291e1bdb65db",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.farm.p2_body": {
    sha: "302e599dc478",
    claims: [C1, C12, C13],
  },
  "join_types.farm.p2_title": {
    sha: "e3a262133236",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.farm.p3_body": {
    sha: "737252266b14",
    claims: [C27, C28, C19],
  },
  "join_types.farm.p3_title": {
    sha: "20ce4a892c96",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.farm.q1_a": {
    sha: "a4ef890770ec",
    claims: [{ says: "a workshop takes sign-ups on the site", check: "pytest:tests/test_meh2763_registrations.py::TestExperienceSignup::test_signup_counts_with_the_hosts_own_tally" }, { says: "an event takes sign-ups on the site", check: "pytest:tests/test_meh2763_registrations.py::TestEventSignup::test_signup_is_stored_and_both_emails_queued" }],
  },
  "join_types.farm.q1_q": {
    sha: "febd8ef0cfb4",
    noClaim: "a question",
  },
  "join_types.farm.q2_a": {
    sha: "f3aeb2dcbd5a",
    claims: [C20],
  },
  "join_types.farm.q2_q": {
    sha: "24aa1e950d34",
    noClaim: "a question",
  },
  "join_types.farm.screen_alt": {
    sha: "1754bfe47abc",
    noClaim: "describes the sample picture, marked \"עסק לדוגמה\"",
  },
  "join_types.pantry.h1": {
    sha: "8aa9ea55b774",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.pantry.intro": {
    sha: "b377dbd4c50e",
    claims: [C1, C3],
  },
  "join_types.pantry.list_heading": {
    sha: "2701c2427aed",
    claims: [C9],
  },
  "join_types.pantry.nav_label": {
    sha: "4c0e8246c6c9",
    noClaim: "a link name",
  },
  "join_types.pantry.p1_body": {
    sha: "967d88bedf52",
    claims: [C5],
  },
  "join_types.pantry.p1_title": {
    sha: "79b5d72b21b3",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.pantry.p2_body": {
    sha: "0ba3bb2a828f",
    claims: [C20],
  },
  "join_types.pantry.p2_title": {
    sha: "a148a50e8ec4",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.pantry.p3_body": {
    sha: "f517b6784584",
    claims: [C27, C28, C19],
  },
  "join_types.pantry.p3_title": {
    sha: "441d42ea639c",
    noClaim: "a heading: the text under it carries the claims",
  },
  "join_types.pantry.q1_a": {
    sha: "c7ab23e82378",
    claims: [{ says: "products are read from a Google sheet", check: "pytest:tests/test_catalog_sheet_door.py::test_connecting_a_sheet_reads_it_and_makes_drafts" }, C22, C23],
  },
  "join_types.pantry.q1_q": {
    sha: "503cad37d233",
    noClaim: "a question",
  },
  "join_types.pantry.q2_a": {
    sha: "f26a339c046b",
    claims: [{ says: "payment ahead is asked for through the business's own link", check: "pytest:tests/test_meh3897_prepay_emails.py::test_the_buyer_email_carries_the_link_when_paying_ahead" }, C6, C7],
  },
  "join_types.pantry.q2_q": {
    sha: "7d5c8e09587a",
    noClaim: "a question",
  },
  "join_types.pantry.screen_alt": {
    sha: "d4a7d9ce00de",
    noClaim: "describes the sample picture, marked \"עסק לדוגמה\"",
  },
  "join_types.shared.by_type_heading": {
    sha: "a3e6b3642ee4",
    noClaim: "a heading or a link name",
  },
  "join_types.shared.faq_heading": {
    sha: "d4ca4b673c9a",
    noClaim: "a heading or a link name",
  },
  "join_types.shared.more_link": {
    sha: "7ddf25073e52",
    noClaim: "a heading or a link name",
  },
  "join_types.shared.other_types_heading": {
    sha: "2934994e13aa",
    noClaim: "a heading or a link name",
  },
  "join_types.shared.points_heading": {
    sha: "17ea253a8a1b",
    noClaim: "a heading or a link name",
  },
  "seo.join_types.bakery.description": {
    sha: "cf0d6c8bc9d9",
    claims: [C2, C12, C13, C10, C3],
  },
  "seo.join_types.bakery.title": {
    sha: "1732afe97fa6",
    noClaim: "a page title",
  },
  "seo.join_types.cakes.description": {
    sha: "98df13202e52",
    claims: [C1, C2, C6, C7, C3],
  },
  "seo.join_types.cakes.title": {
    sha: "d8802e3049fe",
    noClaim: "a page title",
  },
  "seo.join_types.cooked.description": {
    sha: "4000a183d0ad",
    claims: [C1, C4, C24, C11, C16],
  },
  "seo.join_types.cooked.title": {
    sha: "4cdbe73f0ca5",
    noClaim: "a page title",
  },
  "seo.join_types.dairy_eggs.description": {
    sha: "e8f02c32fcb5",
    claims: [C21, C26, C12, C13, C16],
  },
  "seo.join_types.dairy_eggs.title": {
    sha: "03b2db0e7259",
    noClaim: "a page title",
  },
  "seo.join_types.farm.description": {
    sha: "1a493b995793",
    claims: [C16, C14, C12, C13, C19, C3],
  },
  "seo.join_types.farm.title": {
    sha: "2d7575f154e9",
    noClaim: "a page title",
  },
  "seo.join_types.pantry.description": {
    sha: "8d9736f85c2b",
    claims: [C5, C20, C19],
  },
  "seo.join_types.pantry.title": {
    sha: "003df87c1ae3",
    noClaim: "a page title",
  },
};
