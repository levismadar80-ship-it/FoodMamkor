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
import { BANNER_ADVANCE_DAYS, DASHBOARD_ADVANCE_DAYS } from "../lib/holidays";

const TWICE = { he: { 2: /פעמיים|(^|[^א-ת])(שתי|שני) (אי-הגעות|סלים)/ }, en: { 2: /twice|two (no-shows|bags|pickups)/i } };
const WEEKS = {
  he: { 21: /שלושה שבועות/, 28: /ארבעה שבועות/ },
  en: { 21: /three weeks/i, 28: /four weeks/i },
};
const EVERY = { he: { 7: /פעם בשבוע/ }, en: { 7: /one a week|once a week/i } };
const days = (n) => ({ he: new RegExp(`(^|\\D)${n} (יום|הימים)`), en: new RegExp(`(^|\\D)${n} days`, "i") });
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
