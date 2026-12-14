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
 *            "pytest:<path from repo root>::<def name>" naming a test CI runs.
 */
import { CONTACT_METHODS, contactHref } from "@/lib/contact-method";
import { PAYMENT_METHODS, paymentAnswer } from "@/lib/payment-info";
import { fulfilmentsOffered } from "@/lib/order-sheet";
import { LOW_STOCK_AT } from "@/lib/daily-stock";
import he from "@/messages/he.json";

const SAMPLE = {
  phone: "0521234567",
  contact_email: "a@example.com",
  instagram: "somefarm",
  facebook: "https://facebook.com/somefarm",
  website: "https://somefarm.example",
};
const slot = (fulfilment) => ({ fulfilment, start: "2026-12-20T09:00:00+02:00", alcohol_ok: true });

export const SITE_CLAIMS = {
  "join.benefits.found_pain": { sha: "9fb224ebb4b4", noClaim: "a question about the reader’s situation; it makes no claim about the site" },
  "join.benefits.direct_pain": { sha: "f0f6ec6abe77", noClaim: "a question about the reader’s situation; it makes no claim about the site" },
  "join.benefits.one_place_pain": { sha: "4290bd12e16a", noClaim: "a question about the reader’s situation; it makes no claim about the site" },
  "shopper_faq.items.how.a": {
    sha: "12db6ab18a07",
    claims: [
      { says: "«קרוב אליי» is a search control", check: () => he.home.location.near_me === "קרוב אליי" },
      { says: "a city you want delivery to is a filter", check: () => he.home.location.city === "משלוח לעיר שלי" },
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
    sha: "c70ce9e6c246",
    claims: [
      { says: "the page shows pickup only when the business set it", check: "vitest:__tests__/DeliveryBlock.test.jsx::shows the self-pickup line only when pickup_points is set" },
      { says: "a pickup-only business shows no delivery line", check: "vitest:__tests__/DeliveryBlock.test.jsx::MEH-2438: a pickup-only business gets no 'arranged delivery' line" },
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
      { says: "a city you want delivery to is a filter", check: () => he.home.location.city === "משלוח לעיר שלי" },
      { says: "with none near you, the map shows the nearest ones", check: "vitest:__tests__/MapBottomSheetEmptyStates.test.jsx::near-me-empty renders a persistent notice above the rows" },
      { says: "some businesses deliver, and the page says where", check: "vitest:__tests__/DeliveryBlock.test.jsx::MEH-1305 A: 2+ distinct days group under day headers" },
      { says: "«המליצו על בית עסק» is in the footer of /about", check: "vitest:__tests__/FooterNavGroups.test.jsx::groups the links: 'גלו' (what to find) · 'עלינו' (who we are) · 'לבתי עסק'" },
    ],
  },
  "shopper_faq.items.how.q": { sha: "c1b265dd9443", noClaim: "a question; its answer carries the claims" },
  "shopper_faq.items.my_area.q": { sha: "7fb4bad1cdf0", noClaim: "a question; its answer carries the claims" },
  "shopper_faq.items.pay.q": { sha: "3d3dc5b057e9", noClaim: "a question; its answer carries the claims" },
  "shopper_faq.items.pickup.q": { sha: "5bb0024ff734", noClaim: "a question; its answer carries the claims" },
  "shopper_faq.items.sold_out.q": { sha: "e8b76911c4f8", noClaim: "a question; its answer carries the claims" },
  "shopper_faq.items.who.q": { sha: "5bce8173e8fa", noClaim: "a question; its answer carries the claims" },
};
