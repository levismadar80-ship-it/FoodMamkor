/**
 * Codes and label keys the server owns reach the frontend through the
 * generated lib/server-constants.json (scripts/shared_constants.py). A code the
 * server adds lands here on the next regeneration, so every one must already
 * have its words in both locales, or next-intl throws a missing-message error
 * where the old hand list would have shown the fallback (03/12/2026).
 */
import { describe, it, expect } from "vitest";
import SHARED from "@/lib/server-constants.json";
import { SHARED as APPROVAL_WORDS } from "@/app/[locale]/admin/approvals/words";
import * as LISTS from "@/lib/server-lists";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { rootClientMessages } from "@/lib/client-messages";
import { sitePageLabel } from "@/lib/site-pages";

const at = (msgs, dotted) => dotted.split(".").reduce((o, k) => o?.[k], msgs);
const missing = (namespace, keys) =>
  [he, en].flatMap((msgs, i) =>
    keys.filter((k) => typeof at(msgs, `${namespace}.${k}`) !== "string").map((k) => `${["he", "en"][i]}:${namespace}.${k}`),
  );

describe("server-owned codes have copy in both locales", () => {
  it("password failure codes → auth.passwordValidation", () => {
    expect(SHARED.password_failure_codes.length).toBeGreaterThan(0);
    expect(missing("auth.passwordValidation", SHARED.password_failure_codes)).toEqual([]);
  });

  it("event categories → events.categories", () => {
    expect(missing("events.categories", SHARED.event_categories.map(([, k]) => k))).toEqual([]);
  });

  it("experience categories → events.experience_categories, one chip per value", () => {
    const pairs = SHARED.experience_categories;
    expect(missing("events.experience_categories", pairs.map(([, k]) => k))).toEqual([]);
    // The server table also maps legacy English keys; a second alias for one
    // value would show two chips for it.
    expect(new Set(pairs.map(([v]) => v)).size).toBe(pairs.length);
  });

  it("chat site pages → a name, which every page's own messages carry", () => {
    const keys = Object.values(SHARED.site_pages).map(sitePageLabel);
    const sent = [he, en].map(rootClientMessages);
    expect(sent.flatMap((msgs) => keys.filter((k) => typeof at(msgs, k) !== "string" || !at(msgs, k)))).toEqual([]);
  });

  // MEH-4821: a generated list grows by itself, so a screen that prints
  // t(`<namespace>.<value>`) needs the words first.
  it.each([
    ["GROUP_BUY_STATUSES", "admin.group_buys.status"],
    ["PRODUCER_STATUSES", "admin.producers.status_label"],
    ["ORDER_STATUSES", "dashboard.producer.orders.status"],
    ["OFFER_TYPES", "producer.offer.types"],
    ["OFFER_THRESHOLD_UNITS", "producer.offer.units"],
    ["OFFER_THRESHOLD_UNITS", "producer.offer.unit_amount"],
    ["LOCATION_KINDS", "settings.locations.kind"],
    ["RUNS_OUT_CHOICES", "producer.detail.order_sheet.runs_out"],
    ["SIGNUP_STATUSES", "registration.list.csv.statuses"],
    ["OUTREACH_STATUSES", "admin.outreach.status"],
    ["PRICE_UNITS", "price_unit"],
    ["PAYMENT_METHODS", "dashboard.producer.payment_info.methods"],
    ["KASHRUT_KITCHENS", "kashrut.kitchen"],
    ["CONTACT_METHODS", "contact_cta"],
    ["DRAFT_TWIN_REASONS", "admin.producers.table.draft_twin.reasons"],
    ["ORDER_STATUSES", "my_orders.status"],
    ["GROUP_BUY_STATUSES", "my_orders.group_buy_status"],
    ["EMAIL_STOP_KINDS", "admin.emails.stops.kinds"],
    ["AI_VISIBILITY_GAP_KEYS", "dashboard.producer.analytics.ai_visibility.steps"],
  ])("%s → %s", (list, namespace) => {
    expect(missing(namespace, LISTS[list])).toEqual([]);
  });

  it("lists whose words sit under a longer key", () => {
    const words = [
      ...LISTS.REVIEW_REPORT_REASONS.map((v) => `reviews.report.reason_${v}`),
      ...LISTS.APPROVAL_KINDS.map((v) => APPROVAL_WORDS[`kind.${v}`] ?? `admin.approvals.kind.${v}`),
      // The apps' names are shared words (OrderMonthCard.jsx APP_KEYS).
      ...LISTS.ORDER_CHANNELS.filter((v) => !["wa", "ig", "fb"].includes(v)).map((v) => `dashboard.producer.orders.month.channel_${v}`),
      ...LISTS.WHEN_KEYS.map((v) => `events.list.when_${v}`),
      // «declined» takes its label from outreach.status.
      ...LISTS.OUTREACH_STATUSES.filter((v) => v !== "declined").map((v) => `admin.outreach.metrics.${v}`),
      // «custom» is the owner's own words, never ours (OfferBadge.jsx).
      ...LISTS.OFFER_TYPES.filter((v) => v !== "custom").flatMap((v) => [`producer.offer.text.${v}`, `producer.offer.text_with.${v}`]),
      ...LISTS.REPORT_CATEGORIES.map((v) => `report.category_${v}`),
      ...LISTS.VERIFICATION_DOC_TYPES.map((v) => `admin.producers.verified.doc_${v}`),
      ...LISTS.GOOGLE_PROFILE_FIELDS.map((v) => `google_profile.field_${v}`),
      ...LISTS.GOOGLE_PROFILE_VERDICTS.map((v) => `google_profile.verdict_${v}`),
      ...LISTS.AGENT_GAP_KEYS.flatMap((v) => ["question", "missing"].map((k) => `dashboard.producer.analytics.agent_gaps.${v}.${k}`)),
    ];
    const absent = [he, en].flatMap((msgs) => words.filter((k) => typeof at(msgs, k) !== "string"));
    expect(absent).toEqual([]);
  });
});
