// MEH-4780: a number a text promises equals the number the code enforces.
//
// Each row names a constant, the strings that state it, and how he/en write
// that value. Change the constant and the row fails until the sentence says
// the new number too (a value with no wording below fails as well, on purpose).
// Backend values arrive through lib/server-constants.json, which
// tests/test_shared_constants.py keeps equal to the backend.
// Prices have their own home: PricingCopyGuard.test.js.
//
// Add a row when a new sentence promises a number (docs/text-map.tsv says
// which code a text describes). Emails built in Python are not covered here.
import { describe, expect, it } from "vitest";
import he from "../messages/he.json";
import en from "../messages/en.json";
import server from "../lib/server-constants.json";
import formServer from "../lib/server-form-constants.json";
import { numberFormat } from "../lib/intl-cache";
import { BANNER_ADVANCE_DAYS, DASHBOARD_ADVANCE_DAYS } from "../lib/holidays";

const TWICE = { he: { 2: /פעמיים|(^|[^א-ת])(שתי|שני) (אי-הגעות|סלים)/ }, en: { 2: /twice|two (no-shows|bags|pickups)/i } };
const WEEKS = {
  he: { 21: /שלושה שבועות/, 28: /ארבעה שבועות/ },
  en: { 21: /three weeks/i, 28: /four weeks/i },
};
const EVERY = { he: { 7: /פעם בשבוע/ }, en: { 7: /one a week|once a week/i } };
const days = (n) => ({ he: new RegExp(`(^|\\D)${n} (יום|הימים)`), en: new RegExp(`(^|\\D)${n} days`, "i") });
const hours = (n) => ({ he: new RegExp(`(^|\\D)${n} שעות`), en: new RegExp(`(^|\\D)${n} hours`, "i") });
// The bare number, as each language writes it (10,000), and not inside a longer one.
const num = (n) => {
  const written = `(?:${n}|${numberFormat("en-US").format(n)})`;
  return { he: new RegExp(`(^|[^\\d,.])${written}(?![\\d]|[,.]\\d)`), en: new RegExp(`(^|[^\\d,.])${written}(?![\\d]|[,.]\\d)`) };
};
const words = (table, n) => ({ he: table.he[n], en: table.en[n] });

const NO_SHOW = [
  "rescue.confirm.terms",
  "rescue.confirm.terms_no_cancel",
  "rescue.offer_page.no_show",
  "rescue.faq.items.no_show.a",
  "rescue_guide.faq_no_show_a",
  "group_buys.faq.items.no_show.a",
  "group_buys_guide.faq_no_show_a",
  "error.api.group_buy_join_blocked_no_shows",
];

const ROWS = [
  ["no_show_block_at", words(TWICE, server.no_show_block_at), NO_SHOW],
  ["no_show_window_days", days(server.no_show_window_days), NO_SHOW],
  ["review_link_days", days(server.review_link_days), ["admin.producers.review_link.intro", "guides.asking_for_reviews.body.s4"]],
  ["claim_link_days", days(server.claim_link_days), ["claim.invalid.body", "admin.help.topics.draft_invite.steps.3"]],
  ["draft_preview_link_days", days(server.draft_preview_link_days), ["admin.producers.draft_preview.intro"]],
  ["new_rescue_alert_every_days", words(EVERY, server.new_rescue_alert_every_days), ["rescue_guide.customer_after"]],
  ["order_no_show_limit", words(TWICE, server.order_no_show_limit), ["dashboard.producer.orders.actions.no_show_lead"]],
  ["order_no_show_window_days", days(server.order_no_show_window_days), ["dashboard.producer.orders.actions.no_show_lead"]],
  ["order_day_before_min_notice_hours", hours(server.order_day_before_min_notice_hours), ["guides.delivery_days.body.s18.i2"]],
  ["order_daily_limit_max", num(server.order_daily_limit_max), ["dashboard.producer.orders.products.limit_invalid"]],
  ["product_price_max", num(server.product_price_max), ["product_variants.price_invalid", "settings.products.errors.price_too_high"]],
  ["product_price_min", num(server.product_price_min), ["product_variants.price_invalid", "settings.products.errors.price_min_too_low"]],
  ["course_meetings_min", num(server.course_meetings_min), ["experiences.new.course_error"]],
  ["course_meetings_max", num(server.course_meetings_max), ["experiences.new.course_max"]],
  ["experience_sessions_max", num(server.experience_sessions_max), ["experiences.new.sessions_max", "guides.events_workshops.body.s0.i3"]],
  ["max_cuisine_styles", num(server.max_cuisine_styles), ["dashboard.producer.categories.cuisine_helper", "dashboard.producer.categories.cuisine_limit"]],
  ["max_request_photos", num(server.max_request_photos), ["recommend.own.field_photos_label"]],
  ["max_review_photos", num(server.max_review_photos), ["reviews.photo_hint"]],
  ["max_producer_categories", num(server.max_producer_categories), ["admin.producers.form.category_cap_hint", "forms.category_selector.cap_hint"]],
  ["google_min_reviews", num(server.google_min_reviews), ["admin.producers.form.fields.google_place_id_hint", "admin.producers.form.fields.google_place_low_reviews", "admin.producers.review.google_place.too_few_reviews"]],
  ["max_faqs", num(server.max_faqs), ["business_features.items.faq_answers.label"]],
  ["max_partner_stores", num(server.max_partner_stores), ["partner_stores.names_too_many"]],
  ["max_partner_store_name", num(server.max_partner_store_name), ["partner_stores.name_too_long"]],
  ["password_min_length", num(server.password_min_length), ["auth.register.producer.validation.password_complexity", "forms.password.placeholder_default"]],
  ["max_event_repeat_weeks", num(server.max_event_repeat_weeks), ["events.form.repeat.error_too_long"]],
  ["menu_files_per_read", num(server.menu_files_per_read), ["error.api.signup_import_too_big"]],
  ["latin_slug_max", num(server.latin_slug_max), ["admin.producers.consent_publish.slug_hint"]],
  ["offer_headline_max", num(server.offer_headline_max), ["producer.offer.custom_hint", "producer.offer.headline_hint"]],
  ["payment_note_max", num(server.payment_note_max), ["dashboard.producer.payment_info.note_help"]],
  ["max_products", num(server.max_products), ["settings.products.menu_import.cap"]],
  ["business_description_max", num(server.business_description_max), ["guides.business_story.body.s0.i4"]],
  ["rescue_max_qty_per_offer", num(server.rescue_max_qty_per_offer), ["rescue_guide.setup_3_body"]],
  ["ExperienceCreate.duration_minutes", num(formServer.field_range.ExperienceCreate.duration_minutes.max), ["experiences.new.error_duration_range"]],
  ["ProducerUpdate.recommended_note", num(formServer.field_max.ProducerUpdate.recommended_note), ["admin.producers.form.fields.recommended_note_hint"]],
  ["DASHBOARD_ADVANCE_DAYS", words(WEEKS, DASHBOARD_ADVANCE_DAYS), ["guides.seasonal_calendar.body.s4.i0"]],
  ["BANNER_ADVANCE_DAYS", words(WEEKS, BANNER_ADVANCE_DAYS), ["guides.seasonal_calendar.body.s4.i1"]],
];

const read = (messages, key) => key.split(".").reduce((node, part) => node?.[part], messages);

// A message to a business never says how long a link is valid (Sapir 30/11, STANDING_RULES).
it.each([["he", /\d+\s*(יום|ימים)/], ["en", /\d+\s*days?/i]])("the claim message to a business states no expiry (%s)", (locale, expiry) => {
  const text = read(locale === "he" ? he : en, "admin.producers.table.draft_claim.message");
  expect(text).toContain("{url}");
  expect(text).not.toMatch(expiry);
});

describe("numbers in the site's texts equal the code (MEH-4780)", () => {
  const cases = ROWS.flatMap(([name, wording, keys]) => keys.flatMap((key) => [[name, key, "he", wording.he], [name, key, "en", wording.en]]));

  it.each(cases)("%s is what %s says (%s)", (name, key, locale, pattern) => {
    expect(pattern, `${name} changed to a value with no wording in this test; add it and fix the text`).toBeInstanceOf(RegExp);
    expect(read(locale === "he" ? he : en, key)).toMatch(pattern);
  });
});

// «תוך 3 ימי עסקים» stands in some 25 places and no code holds it: the promise
// on the contact page is the one, and every other text repeats it.
describe("one response time in every text", () => {
  const PROMISE = { he: /(?:תוך|עד) (\d+) ימי עסקים/g, en: /within (\d+) business days/gi };
  const strings = (node, at = "") => (typeof node === "string" ? [[at, node]] : Object.entries(node ?? {}).flatMap(([k, v]) => strings(v, at ? `${at}.${k}` : k)));
  const promises = (messages, locale) => strings(messages).flatMap(([key, text]) => [...text.matchAll(PROMISE[locale])].map((m) => [key, m[1]]));
  const ours = [...read(he, "contact.response_sla").matchAll(PROMISE.he)][0]?.[1];

  it("the contact page states it", () => expect(ours).toMatch(/^\d+$/));
  it.each([["he", he], ["en", en]])("%s: nobody promises another number", (locale, messages) => {
    const all = promises(messages, locale);
    expect(all.length).toBeGreaterThan(10);
    expect(all.filter(([, n]) => n !== ours)).toEqual([]);
  });
});
