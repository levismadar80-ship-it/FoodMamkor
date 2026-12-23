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
 * Related:  frontend/__tests__/SiteClaimsEnforced.test.js ·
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
import { LOW_STOCK_AT } from "@/lib/daily-stock";
import { BUSINESS_FEATURES } from "@/lib/business-features";
import { ORDER_STYLES, ORDER_STYLE_IDS } from "@/lib/order-style";
import { currentPriceList, pricingCopyValues, PRICING_PATH } from "@/lib/pricing";
import { ORDERS_GUIDE_NUMBERS } from "@/lib/orders-guide";
import { numberFormat } from "@/lib/intl-cache";
import { QUESTIONS as PRESENCE_QUESTIONS, CATEGORY_MAX as PRESENCE_CATEGORY_MAX } from "@/lib/presence-check";
import serverConstants from "@/lib/server-constants.json";
import he from "@/messages/he.json";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const FRONTEND = path.resolve(__dirname, "..", "..");
const REPO = path.resolve(FRONTEND, "..");
/** Every id is an entry of the business-features registry (each held by its codeRef guard). */
const hasFeature = (...ids) => ids.every((id) => BUSINESS_FEATURES.some((f) => f.id === id));

const SAMPLE = {
  phone: "0521234567",
  contact_email: "a@example.com",
  instagram: "somefarm",
  facebook: "https://facebook.com/somefarm",
  website: "https://somefarm.example",
};
const slot = (fulfilment) => ({ fulfilment, start: "2026-12-20T09:00:00+02:00", alcohol_ok: true });

export const SITE_CLAIMS = {
  "shopper_faq.items.how.a": {
    sha: "c78eb5ac3d8a",
    claims: [
      { says: "«קרוב אליי» is a search control", check: () => he.home.location.near_me === "קרוב אליי" },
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
    sha: "a900b7a69d64",
    claims: [
      { says: "an order is never marked paid on the site", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
      { says: "Bit, PayBox, bank transfer and cash are payment methods a business can list", check: () => ["bit", "paybox", "bank_transfer", "cash"].every((m) => PAYMENT_METHODS.includes(m)) },
      {
        says: "the page shows how to pay only when the business wrote it",
        check: () => paymentAnswer({}) === null && paymentAnswer({ methods: ["bit"] })?.methods?.[0] === "bit",
      },
    ],
  },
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
    sha: "50bf1a28c4ab",
    claims: [
      { says: "a business is public only after approval", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "the «מאומת» badge drops when the recorded licence expiry has passed", check: "pytest:tests/test_meh2520_verification_honesty.py::test_lapsed_licence_drops_the_verified_badge" },
    ],
  },
  "guides.asking_for_reviews.body.s0.i0": {
    sha: "ae49130cd701",
    claims: [
      {
        says: "the card and its button carry the names the guide quotes",
        check: () => {
          const quoted = he.guides.asking_for_reviews.body.s0.i0;
          const card = he.dashboard.producer.request_review;
          return quoted.includes(`«${card.title}»`) && quoted.includes(`«${card.cta}»`);
        },
      },
      { says: "the card is on the tools tab", check: "vitest:__tests__/RequestReviewCard.test.jsx::approved business → the card is on the tools tab" },
    ],
  },
  "shopper_faq.items.sold_out.a": {
    sha: "deaf5e1a9193",
    claims: [
      { says: "«נשארו» shows only when few are left", check: () => LOW_STOCK_AT >= 1 && LOW_STOCK_AT <= 5 },
      { says: "many left: no line", check: "vitest:__tests__/DailyStock.test.jsx::many left: no line yet" },
      { says: "«לעדכן אותי» needs a signed-in account", check: "pytest:tests/test_meh4000_restock_requests.py::test_signed_out_is_401" },
      { says: "an email goes out when it is back", check: "pytest:tests/test_meh4000_restock_requests.py::test_back_in_stock_sends_one_email_each_and_only_once" },
    ],
  },
  "shopper_faq.items.my_area.a": {
    sha: "0a3eeacb465d",
    claims: [
      { says: "a city you want delivery to is a filter", check: () => he.home.location.city === "בחירת עיר" && he.home.location.fulfillment_delivery === "משלוח" },
      { says: "with none near you, the map shows the nearest ones", check: "vitest:__tests__/MapBottomSheetEmptyStates.test.jsx::near-me-empty renders a persistent notice above the rows" },
      { says: "some businesses deliver, and the page says where", check: "vitest:__tests__/DeliveryBlock.test.jsx::MEH-1305 A: 2+ distinct days group under day headers" },
      { says: "«המליצו על בית עסק» is in the footer of /about", check: "vitest:__tests__/FooterNavGroups.test.jsx::groups the links: 'גלו' (what to find) · 'עלינו' (who we are) · 'לבתי עסק'" },
    ],
  },
  "shopper_faq.items.how.q": { sha: "c1b265dd9443", noClaim: "a question; its answer carries the claims" },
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

  "home.producers.clear_category_cta": { sha: "6e5d117c662f", noClaim: "a button; HomeProducersGrid tests run what it clears" },
  "home.seasonal.all_link": {
    sha: "5b95a948f2d0",
    claims: [
      { says: "«מה בעונה עכשיו» is a page of its own", check: () => he.season_page.heading === "מה בעונה עכשיו" && existsSync(path.join(FRONTEND, "app/[locale]/producers/season/page.js")) },
      { says: "the page lists the businesses in season", check: "vitest:__tests__/SeasonHubPage.test.jsx::draws one card per business in season, and says how many are left out" },
    ],
  },

  // /join, the hero's second link (MEH-4590, Sapir 22/12)
  "join.import_link": {
    sha: "5aab8ff53ebe",
    claims: [
      { says: "the link opens the signup screen of ways in", check: "vitest:__tests__/RegisterProducerClient-02.test.jsx::?import=1 opens «כבר יש לכם אתר או תפריט?» with its four ways" },
      { says: "a Wolt store is one of those ways, read from the owner's screenshots", check: "vitest:__tests__/SignupImportOpener.test.jsx::reads 7 screenshots in two reads marked as Wolt, keeps a product seen twice once, and hands source wolt on" },
      { says: "a website and a menu are the other two", check: "vitest:__tests__/SignupImportOpener.test.jsx::is the fourth way, after the menu and before the draft request" },
    ],
  },

  // /join, the questions
  "join.compare.more_rows": { sha: "4504a00ad2c1", noClaim: "a button; its number is counted from the rows it opens" },
  "business_features.more_tools": { sha: "34b67e077d40", noClaim: "a button; its number is counted from the rows it opens" },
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
    sha: "5dc08419655a",
    claims: [
      { says: "orders, delivery areas and reviews are tools of the business dashboard", check: () => hasFeature("product_orders", "delivery_areas", "review_request") },
      { says: "the owner answers reviews from her account", check: "pytest:tests/test_reviews.py::test_owner_can_reply" },
      { says: "delivery areas are saved by the owner", check: "pytest:tests/test_meh1772_delivery_area_fee.py::test_owner_put_rows_persist_per_area_fee" },
      { says: "in the launch period everything is free: nothing is billed", check: () => currentPriceList().phase === "launch" },
      { says: "billing stays off in the code", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "join.closing.question": { sha: "e13fde6fc887", noClaim: "a heading that invites a question" },
  "business_features.groups.page.card_title": {
    sha: "16dad2367dd7",
    claims: [
      { says: "each business has its own address on Mehamakor", check: "pytest:tests/test_indexnow.py::TestUrlShapesMatchSitemap::test_producer_with_slug" },
    ],
  },
  "business_features.groups.page.label": {
    sha: "7c3bc7f877c1",
    noClaim: "a group label",
  },
  "join.compare.col_page": {
    sha: "5ea911f0da00",
    noClaim: "a column heading",
  },
  "join.compare.heading": {
    sha: "4b5cc596f352",
    noClaim: "a heading; the rows under it carry the claims",
  },
  "join.compare.note": {
    sha: "6eb915f3c4d2",
    claims: [
      { says: "each business has a short link to put in a bio", check: () => hasFeature("vanity_link") },
    ],
  },
  "join.features.heading": {
    sha: "3f95b8afba69",
    noClaim: "a heading; the groups under it carry the claims",
  },
  "join.how.step2_title": {
    sha: "305fc5a054b1",
    noClaim: "a step title; its text says what happens",
  },
  "join.video.aria": {
    sha: "e3fe2bbdf095",
    noClaim: "names the video for a screen reader",
  },
  "join.video.heading": {
    sha: "1ef2ab14832f",
    noClaim: "a heading over the video",
  },
  "presence_check.result.cta": {
    sha: "71a35a7808a3",
    claims: [
      { says: "the site on Mehamakor is free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
    ],
  },
  "presence_check.result.fill.mentions": {
    sha: "ab3e74030b91",
    claims: [
      { says: "there is a short link to share", check: () => hasFeature("vanity_link") },
    ],
  },
  "presence_check.result.fill.page": {
    sha: "cbad60adf7ae",
    claims: [
      { says: "products, story and reviews sit on the business's own page", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
      { says: "each business has its own address", check: "pytest:tests/test_indexnow.py::TestUrlShapesMatchSitemap::test_producer_with_slug" },
      { says: "there is a short link to share", check: () => hasFeature("vanity_link") },
    ],
  },
  "presence_check.result.no_gaps": {
    sha: "fafc616a133e",
    claims: [
      { says: "a business has its own page people can open", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
    ],
  },
  "join.benefits.found_text": {
    sha: "058bbc55facb",
    claims: [
      { says: "an approved business is public, so the map and the search can list it", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
    ],
  },
  "join.compare.rows.hours.page": {
    sha: "5eb305cda9e4",
    claims: [
      { says: "location and delivery areas sit on the business's own page", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
    ],
  },
  "join.compare.rows.open.page": {
    sha: "2d15977c5386",
    claims: [
      { says: "anyone opens an approved business with no account", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
    ],
  },
  "join.compare.rows.reviews.page": {
    sha: "e78813b8ed88",
    claims: [
      { says: "reviews sit together on the business's own page", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
    ],
  },
  "presence_check.result.fill.ai": {
    sha: "d3a7baed846b",
    claims: [
      { says: "the site is open to search engines and AI answers", check: "vitest:__tests__/AgentReadyFiles.test.js::robots.txt: every group that allows crawling says search yes, AI answers yes, training no (MEH-2109)" },
    ],
  },
  "presence_check.result.fill.maps": {
    sha: "39757820060b",
    claims: [
      { says: "the Google profile tool is in the dashboard", check: () => hasFeature("google_profile") },
      { says: "it compares the profile with the page", check: "pytest:tests/test_meh3641_owner_google_profile.py::test_check_gives_a_verdict_per_row_and_hours_side_by_side" },
    ],
  },
  "presence_check.result.fill.photos": {
    sha: "3452a0a9e03c",
    claims: [
      { says: "the page has photos of the business and of its products", check: () => hasFeature("gallery_story", "product_details") },
    ],
  },
  "join.draft.title": {
    sha: "80a3b292bfba",
    claims: [
      { says: "we build the page with its products for the business", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
      { says: "each business has its own address on Mehamakor", check: "pytest:tests/test_indexnow.py::TestUrlShapesMatchSitemap::test_producer_with_slug" },
    ],
  },
  "join.draft.body": {
    sha: "0553e90d033e",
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
  "join.how.step3_title": {
    sha: "2d11a9aab3a1",
    claims: [
      { says: "a page waiting for review is not on the site", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "an admin approves it, and then it is public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
    ],
  },
  "join.how.step4_text": {
    sha: "e2301874c945",
    claims: [
      { says: "the contact button opens WhatsApp, a call, or the channel the business chose", check: () => contactHref("whatsapp", SAMPLE)?.includes("wa.me") && contactHref("phone", SAMPLE)?.startsWith("tel:") && Boolean(contactHref("instagram", SAMPLE)) },
      { says: "payment is between the business and the customer: the site never takes it", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
    ],
  },
  "join.meta_line": {
    sha: "1d8540cecb62",
    claims: [
      // «כ־3 דקות» and «בדרך כלל» are estimates; no code holds them (reported).
      { says: "the page itself is free: it is never a paid tool", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "the 3 business days are counted from the submission for review", check: "pytest:tests/test_submission_confirmation_email.py::test_body_carries_every_approved_line_and_both_interpolations" },
      { says: "the admin queue turns red at 3 business days waiting", check: "vitest:__tests__/QueueSlaSummary.test.jsx::3 and above are red" },
    ],
  },
  "join.prepare.item_license": {
    sha: "69be874f1a8f",
    claims: [
      { says: "without a licence the page goes up, without «מאומת»", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
      { says: "with one it is checked and the badge is granted", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_stamps_verified_at_and_doc_type" },
      { says: "the dashboard sends a business with no licence to add it later", check: "vitest:__tests__/LicenseRecommendedChipAndLink.test.jsx::licence missing → the licence section" },
    ],
  },

  // /about for businesses, the questions
  "about_business.faq.license.q": { sha: "11a460298baf", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.license.a": {
    sha: "e04ec339bb35",
    claims: [
      { says: "a business without a licence is approved and appears as usual", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
      { says: "a licence or an exemption, once checked, grants «מאומת»", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
    ],
  },
  "about_business.faq.price.q": { sha: "a93d5b5cfbaa", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.price.a": {
    sha: "64bcb775b461",
    claims: [
      { says: "the price is the one the business wrote: an order never takes a price from the customer", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_the_request_cannot_carry_a_price" },
      { says: "the owner sets and changes her prices", check: "pytest:tests/test_owner_mcp_page_writes.py::test_price_and_allergen_change_previews_then_saves" },
    ],
  },
  "about_business.faq.updates.q": { sha: "615c2dc093ff", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.updates.a": {
    sha: "227c9e3bcb30",
    claims: [
      { says: "«אזל כרגע» is one switch on the product", check: "vitest:__tests__/ProductOrderGaps.test.jsx::«אזל כרגע» on sends in_stock false" },
      { says: "the label is the dashboard's own", check: () => he.dashboard.producer.orders.products.sold_out === "אזל כרגע" },
      { says: "only for a business that takes orders on the site: a product off an open menu takes no restock request", check: "pytest:tests/test_meh4000_restock_requests.py::test_not_on_an_open_menu_is_404" },
      { says: "customers who asked get an email when it is back, once", check: "pytest:tests/test_meh4000_restock_requests.py::test_back_in_stock_sends_one_email_each_and_only_once" },
    ],
  },
  "about_business.faq.home.q": { sha: "33377091f0e3", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.home.a": {
    sha: "a578c4e82c2b",
    claims: [
      { says: "the business page shows the town, never the street", check: "pytest:tests/test_meh1509_pickup_serialization.py::test_by_slug_never_leaks_pickup_street_address" },
      { says: "«משוער» is a choice in the location's «דיוק» field", check: () => {
        const f = he.settings.locations.form;
        return hasFeature("map_precision") && f.precision_label === "דיוק" && f.precision_approximate === "משוער";
      } },
      { says: "an approximate point keeps its street and its exact pin off the page", check: "pytest:tests/test_meh3610_group_buy_bag_parity.py::test_an_approximate_branch_keeps_its_street_and_pin_off_the_page" },
      { says: "a buyer whose pickup was confirmed gets the full address", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_confirmed_pickup_names_the_public_address" },
      { says: "or only the town when the point is approximate", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_an_approximate_location_gives_the_city_only" },
      { says: "and no address before confirmation", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_no_address_before_confirmation_or_for_a_delivery" },
      { says: "first of three exceptions: a surprise bag's page shows its address to everyone", check: "pytest:tests/test_meh3586_rescue_offer_detail.py::test_an_available_bag_answers_with_the_page_fields" },
      { says: "second: an event page shows the address written in it", check: "vitest:__tests__/EventDetailRedesign.test.jsx::no map point → Waze + Google built from place and city" },
      { says: "third: a group buy page shows an exact pickup point's address", check: "pytest:tests/test_meh3610_group_buy_bag_parity.py::test_create_with_allergens_and_own_branch_shows_both" },
    ],
  },
  "about_business.faq.branches.q": { sha: "c5b400b76411", noClaim: "a question; its answer carries the claims" },
  "about_business.faq.branches.a": {
    sha: "138bf36a3743",
    claims: [
      { says: "one page holds every branch, pickup point and market stand", check: () => hasFeature("multi_locations") },
      { says: "the owner adds them from her dashboard", check: "pytest:tests/test_producer_locations_crud.py::test_create_first_location_is_forced_primary" },
      { says: "the public page shows each point", check: "pytest:tests/test_admin_locations.py::test_admin_adds_a_pickup_point_and_the_public_page_shows_it" },
      { says: "the map shows all of a business's points", check: "vitest:__tests__/MapOnePinPerBusiness.test.jsx::many: adds all of its points, and only its" },
    ],
  },
  "about_business.faq.cost.a": {
    sha: "0060f23475fc",
    claims: [
      { says: "the page is free: a business whose paid tools are closed keeps it", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "free sign-ups never count toward the fee", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_free_sign_ups_never_reach_the_threshold" },
      { says: "a month is billed only when its paid bookings reach the threshold", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_threshold_is_an_amount_reached_at_exactly_its_value" },
      { says: "the threshold and the notice are the price list's numbers", check: () => currentPriceList().thresholdPaidBookingsPerMonth > 0 && currentPriceList().noticeDays > 0 },
      { says: "billing cannot start before the written notice is built and recorded", check: "pytest:tests/test_meh3180_billing_state.py::test_the_switch_stays_off_while_a_known_hole_is_open" },
      { says: "«page only» is a billing state of its own, and it keeps the page", check: "pytest:tests/test_meh3180_billing_state.py::test_every_state_has_an_answer_and_closed_states_are_real_states" },
      { says: "the amounts are on the price list page", check: () => PRICING_PATH === "/join/pricing" && existsSync(path.join(FRONTEND, "app/[locale]/join/pricing/page.js")) },
    ],
  },
  // «מספרות על כל עסק חדש ברשתות שלנו» is our practice; no code holds it (reported).
  "about_business.faq.new_site.a": {
    sha: "fdfd5f8f313e",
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
    sha: "b3f9fbcefb9a",
    claims: [
      { says: "the review promise is counted from the submission, in business days", check: "pytest:tests/test_admin_queue_sla_aging.py::test_weekend_contributes_nothing" },
      { says: "the admin queue turns red at 3 business days waiting", check: "vitest:__tests__/QueueSlaSummary.test.jsx::3 and above are red" },
      { says: "the page answers «יש משלוח אליי?» and «איך מזמינים?» by itself", check: "vitest:__tests__/ResolvedQuestionsParity.test.jsx::marks the data-driven rows answered and the chips by channel" },
      { says: "a tool writes the business description", check: "vitest:__tests__/EditTabDescriptionCard.test.jsx::success fills the hero field, fires the toast, and closes the assist" },
      { says: "there is a vacation mode", check: "vitest:__tests__/ProducerCardOrderWindow.test.jsx::says the business is on vacation, with the return date when there is one" },
    ],
  },

  // /about (shoppers)
  // Reported 15/12: «מקום הכנה נקי, אחסון נכון, ועמידה ברגולציה» is what we
  // ask of a business; no code checks a kitchen.
  "about.consumer.values.safety.body": { sha: "414b21346212", noClaim: "what we look for in a business; the badge rule is values.licence" },
  "about.consumer.values.licence": {
    sha: "5a5e3a9b4944",
    claims: [
      { says: "some categories need a production licence", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_with_license_succeeds" },
      { says: "a licence or an exemption, once checked, grants «מאומת»", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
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

  // the business-features list
  "business_features.groups.page.lead": {
    sha: "545c932a73f0",
    claims: [
      { says: "the page reads as an article: products, delivery, place, about, owner, reviews", check: "vitest:__tests__/ProducerSectionsOrder.test.jsx::renders products → delivery → location → about → owner → reviews → fine print" },
      { says: "we help build it: an admin fills a draft for the business", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
    ],
  },
  "business_features.groups.page.card_line": {
    sha: "985fa8eb54d4",
    claims: [
      { says: "we build the page with its products for the business", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
    ],
  },
  "business_features.items.draft_claim.label": {
    sha: "dc41ebddc3a1",
    claims: [
      { says: "we build the page with its products for the business", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
      { says: "the business approves it: nothing is public before", check: "pytest:tests/test_producer_draft_preview.py::test_the_draft_stays_404_on_the_public_route" },
    ],
  },
  "business_features.items.draft_claim.tile_title": {
    sha: "32eb174ee217",
    claims: [
      { says: "we build the page with its products for the business", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
      { says: "the business approves it: nothing is public before", check: "pytest:tests/test_producer_draft_preview.py::test_the_draft_stays_404_on_the_public_route" },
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
  "business_features.items.draft_claim.tile_line": {
    sha: "32f442f3be41",
    claims: [
      { says: "we write the draft", check: "pytest:tests/test_admin_draft_products.py::TestCreate::test_admin_adds_a_product_to_an_ownerless_draft" },
      { says: "the business approves it: nothing is public before", check: "pytest:tests/test_producer_draft_preview.py::test_the_draft_stays_404_on_the_public_route" },
      { says: "publishing for her needs her recorded consent", check: "pytest:tests/test_producer_draft_preview.py::test_publish_refused_without_the_consent_box" },
    ],
  },

  // the delivery-days guide
  "guides.delivery_days.body.s25.i1": {
    sha: "836725b8b5d6",
    claims: [
      { says: "the field is named as on the screen, in «הזמנות באתר» under «הגדרות מתקדמות»", check: () => {
        const s = he.dashboard.producer.orders.settings;
        return s.title === "הזמנות באתר" && s.advanced_cta === "הגדרות מתקדמות" && s.slot_cap.startsWith("כמה הזמנות לכל היותר בכל מועד");
      } },
      { says: "the cap counts per pickup point and per delivery zone", check: "pytest:tests/test_meh4196_cap_per_point.py::test_slot_load_rules" },
      { says: "an order at one point leaves the same hour open at another", check: "pytest:tests/test_meh4196_cap_per_point.py::test_an_order_at_one_point_leaves_the_same_hour_open_at_the_other" },
      { says: "the cap holds for orders approved by hand too", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_the_slot_cap_holds_for_orders_confirmed_by_hand_too" },
    ],
  },

  // /join/orders
  "orders_guide.styles_title": {
    sha: "70453b76779f",
    claims: [{ says: "there are three ways", check: () => ORDER_STYLE_IDS.length === 3 }],
  },
  "orders_guide.styles_lead": {
    sha: "5d449f602669",
    claims: [
      { says: "the dashboard asks «איך מזמינים אצלכם?»", check: () => he.dashboard.producer.orders.style.title === "איך מזמינים אצלכם?" },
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
    sha: "edc9f7349bac",
    claims: [{ says: "the customer adds products from the business's page", check: "vitest:__tests__/OrderCartRows.test.jsx::offers «הוספה» only on products the menu has, and «אזל כרגע» on a sold-out one" }],
  },
  "orders_guide.customer_2": {
    sha: "339049b48665",
    claims: [{ says: "the bar shows the total and reads «להזמנה»", check: () => he.producer.detail.order_cart.bar.startsWith("להזמנה") && he.producer.detail.order_cart.bar.includes("{total}") }],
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
  // «אין שליחים שלנו» states an absence; nothing to run (reported).
  "orders_guide.faq_wolt_a": {
    sha: "dae6ca012cce",
    claims: [
      { says: "the price is the business's: an order never takes one from the customer", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_the_request_cannot_carry_a_price" },
      { says: "the customer pays the business directly", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
      { says: "the business chooses pickup, delivery or both", check: () => JSON.stringify(fulfilmentsOffered({ slots: [slot("pickup")] }, false)) === '["pickup"]' },
      { says: "free in the launch period", check: () => currentPriceList().phase === "launch" },
      { says: "the price list is public", check: () => existsSync(path.join(FRONTEND, "app/[locale]/join/pricing/page.js")) },
    ],
  },
  "orders_guide.lead": {
    sha: "51922f8a94bc",
    claims: [
      { says: "the customer orders from the page and picks a time the business opened", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_slot_the_business_does_not_offer_is_refused" },
      { says: "the business picks how: fixed hours, by arrangement, or delivery", check: () => ORDER_STYLE_IDS.join() === "hours,coordinated,delivery" },
      { says: "the customer pays the business directly", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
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

  // the presence check
  "presence_check.result.cta_body": {
    sha: "c527eab2bde1",
    claims: [
      { says: "every business is approved by hand: until then it is not public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "before approval the dashboard has no tabs, so no ordering", check: "vitest:__tests__/DashboardSharePlacement.test.jsx::not approved: no tabs at all, only the waiting line" },
    ],
  },

  // the price list
  "join.faq.a_cost": {
    sha: "560d96f49382",
    claims: [
      { says: "the page stays, free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "a month is billed only when its paid bookings reach the threshold", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_threshold_is_an_amount_reached_at_exactly_its_value" },
      { says: "{threshold} is the price list's number", check: () => pricingCopyValues().threshold === numberFormat("en-US").format(currentPriceList().thresholdPaidBookingsPerMonth) },
      { says: "the subscriber's lower commission", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_subscriber_fee_is_rounded_per_booking" },
      { says: "{noticeDays} is the price list's number", check: () => pricingCopyValues().noticeDays === String(currentPriceList().noticeDays) && currentPriceList().noticeDays > 0 },
    ],
  },
  "pricing.page.early_body": {
    sha: "d53358748a91",
    claims: [
      { says: "the subscriber's lower commission", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_subscriber_fee_is_rounded_per_booking" },
      { says: "{noticeDays} and {earlyMonths} are the price list's numbers", check: () => pricingCopyValues().noticeDays === String(currentPriceList().noticeDays) && currentPriceList().noticeDays > 0 && Number(pricingCopyValues().earlyMonths) > 0 },
    ],
  },
  "pricing.page.early_body_no_rescue": {
    sha: "e36991966b3b",
    claims: [
      { says: "the subscriber's lower commission", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_subscriber_fee_is_rounded_per_booking" },
      { says: "{noticeDays} and {earlyMonths} are the price list's numbers", check: () => pricingCopyValues().noticeDays === String(currentPriceList().noticeDays) && currentPriceList().noticeDays > 0 && Number(pricingCopyValues().earlyMonths) > 0 },
    ],
  },
  "pricing.page.fee_price": {
    sha: "9913a1416bd1",
    claims: [
      { says: "{percent} is the price list's number", check: () => pricingCopyValues().percent === String(currentPriceList().commission.paidBookingPercent) },
    ],
  },
  "pricing.page.results_lead": {
    sha: "c3a3cb2afee3",
    claims: [
      { says: "a month is billed only when its paid bookings reach the threshold", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_threshold_is_an_amount_reached_at_exactly_its_value" },
      { says: "{threshold} is the price list's number", check: () => pricingCopyValues().threshold === numberFormat("en-US").format(currentPriceList().thresholdPaidBookingsPerMonth) },
    ],
  },
  "pricing.page.stay_price": {
    sha: "2333ffa4e60e",
    claims: [
      { says: "the page stays, free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
    ],
  },
  "pricing.page.step3_body": {
    sha: "23e51245ed34",
    claims: [
      { says: "a month is billed only when its paid bookings reach the threshold", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_threshold_is_an_amount_reached_at_exactly_its_value" },
      { says: "{threshold} is the price list's number", check: () => pricingCopyValues().threshold === numberFormat("en-US").format(currentPriceList().thresholdPaidBookingsPerMonth) },
      { says: "{noticeDays} is the price list's number", check: () => pricingCopyValues().noticeDays === String(currentPriceList().noticeDays) && currentPriceList().noticeDays > 0 },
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
  "pricing.page.sub_example": {
    sha: "1c5de7c07936",
    claims: [
      { says: "from {breakEven} on, and in the example month, the subscription costs less", check: () => { const n = (x) => Number(x.replace(/,/g, "")); const v = pricingCopyValues(); const l = currentPriceList(); const plain = (m) => (m * l.commission.paidBookingPercent) / 100; const sub = (m) => l.subscription.monthly + (m * l.subscriberCommission.paidBookingPercent) / 100; const from = n(v.breakEven); const big = n(v.bigMonth); return sub(from) <= plain(from) && n(v.bigMonthSub) === sub(big) && n(v.bigMonthPlain) === plain(big) && sub(big) < plain(big); } },
    ],
  },
  "pricing.page.sub_note": {
    sha: "fc336f2a94cb",
    claims: [
      { says: "{yearly} is the price list's number", check: () => pricingCopyValues().yearly.replace(/,/g, "") === String(currentPriceList().subscription.yearly) },
    ],
  },
  "pricing.page.fee_note": {
    sha: "4a04bd479e27",
    claims: [
      { says: "a month is billed only when its paid bookings reach the threshold", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_threshold_is_an_amount_reached_at_exactly_its_value" },
      { says: "a month over it pays its own fees, a month under pays nothing", check: "pytest:tests/test_meh3181_billing_summary.py::TestAdminOverview::test_a_month_over_the_threshold_would_pay_its_stored_fees" },
      { says: "{threshold} is the price list's number", check: () => pricingCopyValues().threshold === numberFormat("en-US").format(currentPriceList().thresholdPaidBookingsPerMonth) },
      { says: "the example: a month under the threshold, and one over it with its whole commission", check: () => { const n = (s) => Number(s.replace(/,/g, "")); const v = pricingCopyValues(); const l = currentPriceList(); return n(v.monthBelow) < l.thresholdPaidBookingsPerMonth && n(v.monthAbove) >= l.thresholdPaidBookingsPerMonth && n(v.monthAboveFee) === (n(v.monthAbove) * l.commission.paidBookingPercent) / 100; } },
    ],
  },
  "pricing.page.stay_body": {
    sha: "6e8c2b0b2faa",
    claims: [
      { says: "the page stays, free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "product orders go on", check: "pytest:tests/test_meh4320_product_order_ledger.py::test_a_page_only_business_still_pays_the_commission_on_a_product_order" },
      { says: "a new paid sign-up or group buy cannot be opened", check: "pytest:tests/test_meh3180_billing_state.py::test_a_closed_state_cannot_open_a_new_paid_booking" },
      { says: "what was already booked carries on", check: "pytest:tests/test_meh3180_billing_state.py::TestWhatIsNeverClosed::test_a_running_paid_event_can_still_be_cancelled" },
      { says: "customers keep reaching the business directly", check: () => Boolean(contactHref("whatsapp", SAMPLE)) },
    ],
  },
  "pricing.page.stay_note": {
    sha: "e57a63d83054",
    claims: [
      { says: "product orders go on, with the commission of a business without a subscription", check: "pytest:tests/test_meh4320_product_order_ledger.py::test_a_page_only_business_still_pays_the_commission_on_a_product_order" },
      { says: "only a month that reaches the threshold is billed", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_threshold_is_an_amount_reached_at_exactly_its_value" },
      { says: "{threshold} is the price list's number", check: () => pricingCopyValues().threshold === numberFormat("en-US").format(currentPriceList().thresholdPaidBookingsPerMonth) },
      { says: "the owner can turn product ordering off and the page then takes no orders", check: "pytest:tests/test_meh3216_order_cart.py::test_ordering_switched_off_or_never_set_reads_false" },
    ],
  },

  // the surprise-bag guide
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
  // MEH-3506
  "business_features.items.faq_answers.label": {
    sha: "eb8c2901fccc",
    claims: [
      { says: "the business writes up to 10, and the eleventh is refused", check: () => serverConstants.max_faqs === 10 },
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
  "business_features.items.partner_stores.label": {
    sha: "941d9bffdc60",
    claims: [{ says: "«שמות החנויות שמוכרות גם את המוצרים שלכם» is a live tool of the page", check: () => hasFeature("partner_stores") }],
  },
  "business_features.items.prepay_deposit.label": {
    sha: "f7372831c151",
    claims: [{ says: "«תשלום מראש או מקדמה, שעובר ישירות אליכם» is a live tool of the page", check: () => hasFeature("prepay_deposit") }],
  },
  "business_features.items.restock_alerts.label": {
    sha: "f108dcb91013",
    claims: [{ says: "«כפתור \"לעדכן אותי כשיחזור\" על מוצר שאזל» is a live tool of the page", check: () => hasFeature("restock_alerts") }],
  },
  "business_features.items.staff_accounts.label": {
    sha: "dfef13d66c20",
    claims: [{ says: "«חשבונות לעובדים, כדי לנהל את ההזמנות יחד» is a live tool of the page", check: () => hasFeature("staff_accounts") }],
  },
  "business_features.items.standing_orders.label": {
    sha: "4d4959494960",
    claims: [{ says: "«הזמנה קבועה: לקוחות מזמינים את אותה הזמנה כל שבוע» is a live tool of the page", check: () => hasFeature("standing_orders") }],
  },
  "business_features.items.weekly_summary.label": {
    sha: "197503a37fcd",
    claims: [{ says: "«סיכום שבועי במייל עם הנתונים של העמוד» is a live tool of the page", check: () => hasFeature("weekly_summary") }],
  },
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
  "about.consumer.can_do.items.orders": {
    sha: "ff1ae44b06f8",
    claims: [
      { says: "businesses that take orders on the site can be ordered from", check: () => hasFeature("product_orders") },
      { says: "an order can be repeated every week", check: () => hasFeature("standing_orders") },
    ],
  },
  "about.consumer.can_do.items.restock": {
    sha: "2e8aeb45308e",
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
    sha: "553036e785f0",
    claims: [
      { says: "the page is free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "{noticeDays} is the price list number", check: () => pricingCopyValues().noticeDays === String(currentPriceList().noticeDays) && currentPriceList().noticeDays > 0 },
      { says: "in the launch period the tools are free", check: () => currentPriceList().phase === "launch" },
      { says: "billing stays off in the code", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "pricing.preview.billing": {
    sha: "e8ffbd7187d1",
    claims: [
      { says: "the page stays free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "a month is billed only when its paid bookings reach the threshold", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_the_threshold_is_an_amount_reached_at_exactly_its_value" },
      { says: "{threshold} is the price list number", check: () => pricingCopyValues().threshold === numberFormat("en-US").format(currentPriceList().thresholdPaidBookingsPerMonth) },
    ],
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

  // /join, the questions
  // «לא» (no other system needed) states an absence, and «נעזור להעביר» is our
  // practice; no code holds either (reported).
  "join.faq.a_integrations": {
    sha: "026d29006fbd",
    claims: [
      { says: "products come in from Google Sheets", check: "pytest:tests/test_catalog_sheet_door.py::test_a_share_link_becomes_the_csv_export_of_its_tab" },
      { says: "or from an Excel file", check: "pytest:tests/test_catalog_sheet_door.py::test_an_excel_hebrew_file_with_semicolons_is_read" },
      { says: "or from a photo of the menu", check: "pytest:tests/test_meh3430_menu_import.py::test_read_returns_rows_and_saves_nothing" },
      { says: "or from screenshots of the WhatsApp catalog", check: "pytest:tests/test_meh4590_whatsapp_catalog.py::test_a_repeat_cut_off_at_a_screenshots_edge_loses_to_the_whole_one" },
      { says: "a price changed in the sheet reaches the page on the next run", check: "pytest:tests/test_catalog_sheet_door.py::test_running_again_applies_a_new_price" },
      { says: "the run is the dashboard's «עדכון עכשיו»", check: () => he.settings.products.catalog_sync.run === "עדכון עכשיו" },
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
  "presence_check.where.a.ordering": { sha: "d395e474884f", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.where.a.none": { sha: "4cf0bbcf7bab", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.maps_search.label": { sha: "27dae7508018", noClaim: "a field label" },
  "presence_check.maps_search.cta": {
    sha: "826d086eda5e",
    claims: [
      { says: "opens a search on Google Maps", check: "vitest:__tests__/PresenceCheckLink.test.jsx::the Google Maps question opens a search for the name she typed, and sends nothing" },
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
  "presence_check.q.faq.title": { sha: "a2e954276053", noClaim: "a question of the check, about her own business; it says nothing about the site" },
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
  "presence_check.result.gap.website.no": { sha: "bb3c71a45409", noClaim: "her own answer, and what it means for her customers; it says nothing about the site" },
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
  "presence_check.q.ai.title": { sha: "b330ed264fa7", noClaim: "a question of the check, about her own business; it says nothing about the site" },
  "presence_check.result.works.faq": { sha: "543e45c9669a", noClaim: "her own answer, said back" },
  "presence_check.result.fill.faq": {
    sha: "aee60990435c",
    claims: [
      { says: "the business writes its own questions and answers", check: () => serverConstants.max_faqs === 10 },
      { says: "the chat assistant answers from them", check: "pytest:tests/test_meh3506_producer_faqs.py::test_chat_context_carries_question_and_answer" },
    ],
  },
  "presence_check.result.kept": {
    sha: "8b963d32421b",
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
    sha: "aa9bc42edf16",
    claims: [
      { says: "about ten questions", check: "vitest:__tests__/presence-flow.test.js::how many questions each kind of business is asked" },
      { says: "a score at the end, out of 100", check: () => Object.values(PRESENCE_CATEGORY_MAX).reduce((a, b) => a + b, 0) === 100 },
    ],
  },
  "home.hero.search_area_label": { sha: "cd547ee1df4d", noClaim: "the name of the search landmark" },
  "home.hero.subtitle": {
    sha: "bbb44b0edaf9",
    claims: [
      // «עוגות וקינוחים» is a category added in the admin (id 1523), so no code
      // lists it; the names that follow are the built-in categories.
      {
        says: "fruit, vegetables and oils are kinds of food the site sorts by",
        check: () => {
          const src = readFileSync(path.join(REPO, "backend/app/services/category_slug.py"), "utf8");
          return ["פירות", "ירקות", "שמנים"].every((name) => src.includes(`"${name}":`));
        },
      },
    ],
  },
  // the free tools on /join/tools (PR 7180). «בלי הרשמה» states an absence, as
  // in presence_check.lead: neither page asks for an account.
  "join.free_tools.heading": { sha: "3bf8a321bedc", claims: [{ says: "two tools stand under it", check: "vitest:__tests__/JoinTools.test.jsx::opens with the free tools: the presence check and the price calculator, right under the h1" }] },
  "join.video.real_pages_link": {
    sha: "41f36cb0920b",
    claims: [
      { says: "it opens the list of businesses", check: "vitest:__tests__/JoinStepNumerals.test.jsx::under the video, one link opens the list of real business pages" },
      { says: "the pages there are real: a test business is not on the list", check: "pytest:tests/test_meh2952_is_test_exclusion.py::TestBusinessSurfaces::test_listing" },
    ],
  },
  "join.tools_link": { sha: "f71f37e2505c", claims: [{ says: "the page it opens starts with the two tools", check: "vitest:__tests__/JoinTools.test.jsx::opens with the free tools: the presence check and the price calculator, right under the h1" }] },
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
  "presence_check.q.maps.a.yes_reviews": { sha: "7352b5ef3783", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
  "presence_check.result.works.ordering": { sha: "664b4f441e70", noClaim: "a strength named from her own answers; it says nothing about the site" },
  "presence_check.q.maps.a.yes_few_reviews": { sha: "610fa19137fb", noClaim: "an answer she can pick about her own business; it says nothing about the site" },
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
    sha: "c0f38905427f",
    claims: [
      { says: "a short update shows on the business's page", check: "pytest:tests/test_meh4569_producer_posts.py::test_public_payload_carries_live_posts_newest_first" },
      { says: "who saved the business gets a notification on the site", check: "pytest:tests/test_meh4569_producer_posts.py::test_approved_business_fires_the_follower_alert" },
    ],
  },
  "presence_check.result.fill.details": {
    sha: "63d7b4dc43a8",
    claims: [
      { says: "the Google profile tool is in the dashboard", check: () => hasFeature("google_profile") },
      { says: "she connects her own profile", check: "pytest:tests/test_meh3641_owner_google_profile.py::test_link_by_matching_name" },
      { says: "it compares name, phone and website, and shows both hours side by side", check: "pytest:tests/test_meh3641_owner_google_profile.py::test_check_gives_a_verdict_per_row_and_hours_side_by_side" },
    ],
  },
  "presence_check.result.fill.replies": {
    sha: "e672dec03788",
    claims: [
      { says: "she replies to a review on her page", check: "pytest:tests/test_reviews.py::test_owner_can_reply" },
      { says: "with a suggested reply built from the review", check: "pytest:tests/test_meh3480_review_reply_suggest.py::test_owner_gets_a_draft_built_from_the_review" },
      { says: "the suggestion is a draft she edits: nothing is saved", check: "pytest:tests/test_meh3480_review_reply_suggest.py::test_nothing_is_saved" },
    ],
  },
  "presence_check.result.fill.orders": {
    sha: "31bf3cdf4255",
    claims: [
      { says: "customers order on the page", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_guest_sends_an_order_priced_by_the_server" },
      { says: "the business picks manual or automatic approval", check: () => ORDER_STYLES.hours.auto_confirm === true && ORDER_STYLES.coordinated.auto_confirm === false },
      { says: "the customer pays the business directly", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
    ],
  },

  // the price list
  // «בכתב» is how we give notice; no code holds it (reported).
  "pricing.page.notice_body": {
    sha: "5f711b9326ba",
    claims: [
      { says: "{noticeDays} is the price list's number", check: () => pricingCopyValues().noticeDays === String(currentPriceList().noticeDays) && currentPriceList().noticeDays > 0 },
      { says: "a business that picks no plan keeps its page, free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "a new paid sign-up or group buy cannot be opened", check: "pytest:tests/test_meh3180_billing_state.py::test_a_closed_state_cannot_open_a_new_paid_booking" },
      { says: "what was already booked carries on", check: "pytest:tests/test_meh3180_billing_state.py::TestWhatIsNeverClosed::test_a_running_paid_event_can_still_be_cancelled" },
      { says: "product orders go on", check: "pytest:tests/test_meh4320_product_order_ledger.py::test_a_page_only_business_still_pays_the_commission_on_a_product_order" },
    ],
  },
  // «נשלח תזכורת»: no code sends a billing reminder yet (billing is off); reported.
  "pricing.page.unpaid_body": {
    sha: "d9387447f299",
    claims: [
      { says: "a new paid sign-up or group buy cannot be opened until it is settled", check: "pytest:tests/test_meh3180_billing_state.py::test_a_closed_state_cannot_open_a_new_paid_booking" },
      { says: "the page stays on the site", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
      { says: "product orders go on", check: "pytest:tests/test_meh4320_product_order_ledger.py::test_a_page_only_business_still_pays_the_commission_on_a_product_order" },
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
      { says: "«מאומת» is granted by an admin, on a licence, exemption or cosmetics document", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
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
  "about_business.faq.difference.a": {
    sha: "1637df92b785",
    claims: [
      { says: "each business has a page of its own with its story and photos", check: () => hasFeature("gallery_story") && existsSync(path.join(FRONTEND, "app/[locale]/producer/[id]/page.js")) },
      { says: "no algorithm picks who is seen: the default list is newest first", check: "pytest:tests/test_producers_sort.py::TestSortDefault::test_default_and_newest_are_created_at_desc" },
      { says: "we remove a business on request: the admin deletes it", check: "pytest:tests/test_admin_delete_producer.py::test_admin_delete_self_registered_producer_unlinks_fk" },
    ],
  },
  "about_business.faq.revenue_model.q": { sha: "59af146e0c3c", noClaim: "a question; its answer carries the claims" },
  "about_why_local.fairness_body": {
    sha: "df2a760af7e1",
    claims: [
      { says: "the customer pays the business directly: the site never marks an order paid", check: "pytest:tests/test_meh3218_product_orders.py::test_an_order_cannot_be_marked_paid" },
    ],
  },
  "about_why_local.start_body": {
    sha: "d0b02d882ead",
    claims: [
      { says: "until an admin approves it, a business is not public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_a_stranger_still_gets_a_real_404" },
      { says: "once approved it is public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
      { says: "each business has a page with its story", check: () => hasFeature("gallery_story", "primary_cta") },
      { says: "contact goes straight to the business's own channel", check: () => ["whatsapp", "phone", "email", "instagram", "facebook", "website"].every((k) => Boolean(contactHref(k, SAMPLE))) },
    ],
  },
  "business_features.items.follower_updates.label": {
    sha: "f748717a0844",
    claims: [
      { says: "new products, events, recipes and group buys each have an alert", check: () => {
        // Source text on purpose: the alert types are a Python table vitest cannot run.
        const src = readFileSync(path.join(REPO, "backend/app/routers/alerts.py"), "utf8");
        return ["new_product", "new_event", "new_recipe", "new_group_buy"].every((t) => src.includes(`"${t}": "notify_${t}"`));
      } },
      { says: "the alert reaches only those who switched it on", check: "pytest:tests/test_alerts.py::TestFireAlerts::test_only_optedin_rows_for_alert_type_receive" },
      { says: "saving alone switches nothing on", check: "pytest:tests/test_alerts.py::TestGetAlertPrefs::test_no_row_returns_all_false" },
    ],
  },
  "business_features.items.posts.tip": {
    sha: "78843ee81d3c",
    claims: [
      { says: "a post from an approved business alerts its followers", check: "pytest:tests/test_meh4569_producer_posts.py::test_approved_business_fires_the_follower_alert" },
      { says: "the post is on the public page", check: "pytest:tests/test_meh4569_producer_posts.py::test_public_payload_carries_live_posts_newest_first" },
      { says: "the alert reaches only those who switched it on", check: "pytest:tests/test_alerts.py::TestFireAlerts::test_only_optedin_rows_for_alert_type_receive" },
      { says: "saving alone switches nothing on", check: "pytest:tests/test_alerts.py::TestGetAlertPrefs::test_no_row_returns_all_false" },
    ],
  },
  // Not true for Sukkot: Rosh Hashana holds the slot until it ends (lib/holidays.js), reported.
  "guides.seasonal_calendar.body.s4.i0": {
    sha: "2685885f20e1",
    claims: [
      { says: "the dashboard reminder starts 28 days before a holiday", check: "vitest:__tests__/holidays.test.js::the owner's hint reaches Purim 28 days ahead, a week before the shelf" },
      { says: "the dashboard draws that reminder", check: () => /getUpcomingHoliday\(\)/.test(readFileSync(path.join(FRONTEND, "app/[locale]/producer/dashboard/page.js"), "utf8")) },
    ],
  },
  // Sukkot's shelf opens later than three weeks: Rosh Hashana holds the slot until it ends (reported).
  "guides.seasonal_calendar.body.s4.i1": {
    sha: "aac89719bf5d",
    claims: [
      { says: "the home shelf opens 21 days before a holiday", check: "vitest:__tests__/holidays.test.js::announces Tu BiShvat (23/01/27) on 02/01/27, 21 days ahead, and not on 01/01/27" },
      { says: "each holiday lists its own category: oil on Chanuka, dairy on Shavuot", check: "vitest:__tests__/holidays.test.js::maps each holiday to its category, and pesach to none" },
      { says: "a business outside the category gets in when its text names the holiday product", check: "vitest:__tests__/HomeHolidayShelf.test.jsx::2 in the category + the free text → fills with the business that names «שמן זית», never the one with the words apart" },
    ],
  },
  "home.cta.body_l1": {
    sha: "3a9e9ed1a0ee",
    claims: [
      { says: "customers find businesses by area and category", check: "pytest:tests/test_producers_cities_filter.py::TestCitiesFilter::test_combines_with_category" },
      { says: "and order from them on the site", check: "pytest:tests/_test_meh3263_order_route__p01.py::test_a_guest_sends_an_order_priced_by_the_server" },
      { says: "or reach them on their own channel", check: () => ["whatsapp", "phone", "email", "instagram", "facebook", "website"].every((k) => Boolean(contactHref(k, SAMPLE))) },
    ],
  },
  "home.cta.body_l2": {
    sha: "d52bba18a273",
    claims: [
      { says: "products and prices, orders, reviews and workshops are tools of the page", check: () => hasFeature("product_details", "product_orders", "reviews_contacted", "experiences") },
    ],
  },
  "home.cta.body_l3": {
    sha: "e4b39139cab4",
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
    sha: "a6f26033c982",
    claims: [
      { says: "the page has products and prices, orders, workshops and group buys", check: () => hasFeature("gallery_story", "product_details", "product_orders", "experiences", "group_buys") },
      { says: "visitors search by area and by kind of food", check: "pytest:tests/test_producers_cities_filter.py::TestCitiesFilter::test_combines_with_category" },
      { says: "customers reach the business on the channel it chose", check: () => ["whatsapp", "phone", "email", "instagram", "facebook", "website"].every((k) => Boolean(contactHref(k, SAMPLE))) },
    ],
  },
  "join.trust_hint": {
    sha: "2fc7ef1ea010",
    claims: [
      { says: "the page itself is free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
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
  "presence_check.result.works.hours": { sha: "2a5295b07134", noClaim: "her own answer, said back to her" },
  "presence_check.result.cta_heading_full": { sha: "e6ed81e59f84", noClaim: "a question to the business; the line under it carries the claims" },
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
  "pricing.page.compare_body": {
    sha: "dab3ccee972d",
    claims: [
      { says: "a free sign-up is never counted toward a fee", check: "pytest:tests/test_meh3181_billing_summary.py::TestSummarize::test_free_sign_ups_never_reach_the_threshold" },
      { says: "a contact goes to the business's own channel, outside anything billed", check: () => ["whatsapp", "phone", "email", "instagram", "facebook", "website"].every((k) => Boolean(contactHref(k, SAMPLE))) },
      { says: "nothing is billed yet", check: "pytest:tests/test_meh3180_billing_state.py::test_the_shipped_switch_is_off" },
    ],
  },
  "pricing.page.cta": { sha: "7b92e7cc34c0", noClaim: "a button label" },
  "pricing.page.free_item_page": {
    sha: "d877a84b2e05",
    claims: [
      { says: "story, photos, products, prices, hours, reviews and contact are on the page", check: () => hasFeature("gallery_story", "product_details", "hours", "reviews_contacted", "primary_cta") },
      { says: "the page is free", check: "pytest:tests/test_meh3413_terms11_enforcement.py::test_a_closed_business_keeps_its_free_page" },
    ],
  },
  "process.badge.absence_body": {
    sha: "520d503f6af2",
    claims: [
      { says: "a business without the badge is still approved by us and public", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
      { says: "approval without a licence document gives no badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
      { says: "an owner who claims a page signs the declaration", check: "pytest:tests/test_producer_claim.py::TestClaim::test_claim_links_the_draft_and_stamps_her_declaration" },
      { says: "and cannot take it over without signing", check: "pytest:tests/test_producer_claim.py::TestClaim::test_missing_declaration_is_422_and_links_nothing" },
    ],
  },
  "process.closing.attrib": { sha: "2c122b204170", noClaim: "the founder's signature" },
  "process.closing.quote": { sha: "f5ddb2fc268e", noClaim: "the founder's own words about why she built it" },
  "process.hero.h1": {
    sha: "446b73e5b01f",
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
      { says: "«מאומת» is granted by an admin, on a licence, exemption or cosmetics document", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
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
  "process.steps.badge_aside_body": {
    sha: "ed505c0869e5",
    claims: [
      { says: "«מאומת» is granted by an admin, on a licence, exemption or cosmetics document", check: "pytest:tests/test_meh_762_verification_stamping.py::test_grant_accepts_each_doc_type" },
      { says: "a business that showed none is approved without the badge", check: "pytest:tests/test_admin_approval_transitions.py::test_approve_license_required_no_license_is_approved_without_badge" },
      { says: "and it is public without it", check: "pytest:tests/test_meh2916_owner_preview_contract.py::test_an_approved_business_is_public_to_everyone" },
    ],
  },
};
