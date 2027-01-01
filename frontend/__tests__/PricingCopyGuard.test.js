// MEH-3166 — one home for everything the site says about price.
//
// Before this guard «חינם, בלי עמלות» was hand-written in 19 strings, so a
// change of model meant searching the whole site. The contract it holds:
//   SCOPE: the vocabulary is fees, subscriptions and "free forever" — the
//   promises ADR-042 changed. «חינם להצטרף» / "free to join" alone is not
//   flagged: joining and the page stay free under ADR-042 §1, so that phrase
//   may appear anywhere.
//   1. A message that uses pricing vocabulary lives under `pricing.*`, or is
//      named in PRICING_COPY_KEYS (lib/pricing-copy-keys.js), or is in OTHER_MEANING
//      below with the reason the word means something else there.
//   2. No digit is written into a pricing message — numbers arrive as ICU
//      values from lib/pricing.js, and every placeholder is one it supplies.
//   3. he and en carry the same pricing keys.
//   4. The numbers in lib/pricing.js equal docs/PRICING.md.
//
// DO NOT widen OTHER_MEANING to get a new price sentence past this test —
// move the sentence under `pricing.*` or list its key in PRICING_COPY_KEYS.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { priceListOn, pricingCopyValues } from "../lib/pricing";
import { PRICING_COPY_KEYS } from "../lib/pricing-copy-keys";

const VOCAB = {
  he: /עמלה|עמלות|עמלת|דמי מנוי|מנוי|לתמיד|לעולם|חינם,? תמיד|תמיד חינם|אחוז מ/,
  en: /commission|subscription|transaction fee|no fees?\b|free forever|forever free|always free|for life|cut of/i,
};

// Keys where the word is not about what a business pays. Each needs a reason.
const OTHER_MEANING = {
  "admin.help.topics.approved_actions.steps.3": "«מוחק לתמיד» — about deleting a business, not about price",
  "filter_axes.free_delivery.subtext": "«חינם תמיד» — what the buyer pays for delivery, not what a business pays Mehamakor",
  "help.words.business.cost": "search words for /help, never shown: someone types «מנוי» and finds the price answer",
  "nav.opportunities": "«הזדמנויות» — the letters of «מנוי» sit inside the word; it is the tab name, not about price",
  "search.offers.heading": "«הזדמנויות», the same word as the tab",
};

// MEH-3180: what an owner under a written notice reads, and the admin who sends
// it. Their numbers come from the API, from the price list of THAT notice, which
// may not be the list in force today, so lib/pricing.js must not supply them.
// They still may not carry a written digit, and he and en use the same values.
const FROM_THE_NOTICE = [
  "admin.billing.notice.",
  "admin.billing.ready_",
  "dashboard.producer.attention.billing",
  "dashboard.producer.billing.",
  // What taking a refund off a bill does, on the admin screen: it names no price.
  "admin.billing.statements.accept_refund.",
  // The answer to a report on the monthly summary: it names no price.
  "error.api.billing_report_closed",
];
const isNoticeKey = (key) => FROM_THE_NOTICE.some((prefix) => key.startsWith(prefix));

/** @returns {Record<string, string>} every string message, by dotted key */
function flatten(node, prefix = "", out = {}) {
  for (const [key, value] of Object.entries(node)) {
    const dotted = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out[dotted] = value;
    else if (value && typeof value === "object") flatten(value, dotted, out);
  }
  return out;
}

const MESSAGES = { he: flatten(he), en: flatten(en) };
const isPricingKey = (key) => key.startsWith("pricing.") || PRICING_COPY_KEYS.includes(key);
// «מנוי חודשי: {to} ₪ במקום {was} ₪»: a line about the coming price list. Its
// two values are the two lists' own (lib/pricing.js comingPrices).
const NEXT_LIST_VALUES = ["from", "to", "was"];
const isNextListKey = (key) => key.startsWith("pricing.page.coming_");
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

/** The check itself, as a function, so the self-test can feed it known input. */
function strayPricingKeys(messages, vocab) {
  return Object.entries(messages)
    .filter(([key, text]) => vocab.test(text) && !isPricingKey(key) && !isNoticeKey(key) && !(key in OTHER_MEANING))
    .map(([key]) => key);
}

describe("priceListOn: the list in force by date (MEH-3180)", () => {
  const lists = [
    { version: 1, effectiveFrom: "2026-11-14" },
    { version: 2, effectiveFrom: "2027-03-15" },
  ];
  it.each([
    ["2020-01-01", 1],
    ["2026-11-14", 1],
    ["2027-03-14", 1],
    ["2027-03-15", 2],
    ["2030-01-01", 2],
  ])("%s uses version %i", (day, version) => {
    expect(priceListOn(day, /** @type {any} */ (lists)).version).toBe(version);
  });
});

describe("PricingCopyGuard (MEH-3166)", () => {
  it("self-test: the scanner flags a stray price sentence and passes an allowed one", () => {
    expect(strayPricingKeys({ "home.hero.sub": "חינם, בלי עמלות" }, VOCAB.he)).toEqual(["home.hero.sub"]);
    expect(strayPricingKeys({ "home.hero.sub": "Free, no commission" }, VOCAB.en)).toEqual(["home.hero.sub"]);
    expect(strayPricingKeys({ "pricing.page.x": "בלי עמלות" }, VOCAB.he)).toEqual([]);
    // Anchored to the real file: the real cost answer is found by the vocabulary,
    // so an empty result below cannot mean "the regex matches nothing".
    expect(VOCAB.he.test(MESSAGES.he["join.faq.a_cost"])).toBe(true);
    expect(VOCAB.en.test(MESSAGES.en["join.faq.a_cost"])).toBe(true);
  });

  it.each(["he", "en"])("%s: pricing vocabulary appears only in pricing keys", (locale) => {
    expect(Object.keys(MESSAGES[locale]).length).toBeGreaterThan(1000);
    expect(strayPricingKeys(MESSAGES[locale], VOCAB[locale])).toEqual([]);
  });

  it("every OTHER_MEANING entry still exists and still needs the exemption", () => {
    for (const [key, reason] of Object.entries(OTHER_MEANING)) {
      expect(reason.length, `${key} needs a reason`).toBeGreaterThan(10);
      const hit = VOCAB.he.test(MESSAGES.he[key] ?? "") || VOCAB.en.test(MESSAGES.en[key] ?? "");
      expect(hit, `${key} no longer uses pricing vocabulary — remove it from OTHER_MEANING`).toBe(true);
    }
  });

  it.each(["he", "en"])("%s: no number is hand-written into a pricing message", (locale) => {
    const listValues = Object.keys(pricingCopyValues());
    const keys = Object.keys(MESSAGES[locale]).filter(isPricingKey);
    expect(keys.length).toBeGreaterThan(PRICING_COPY_KEYS.length);
    for (const key of keys) {
      const text = MESSAGES[locale][key];
      expect(text.replace(/\{\w+\}/g, ""), `${locale} ${key} carries a digit`).not.toMatch(/\d/);
      const allowed = isNextListKey(key) ? NEXT_LIST_VALUES : listValues;
      for (const name of placeholders(text)) {
        expect(allowed, `${locale} ${key} uses {${name}}`).toContain(name);
      }
    }
  });

  it("the billing-notice screens carry no written number, and the same values in he and en", () => {
    const keys = (locale) => Object.keys(MESSAGES[locale]).filter(isNoticeKey).sort();
    expect(keys("he").length).toBeGreaterThan(FROM_THE_NOTICE.length);
    expect(keys("en")).toEqual(keys("he"));
    // «=0 {…}» picks a plural form; the reader never sees that digit.
    const written = (text) => text.replace(/=\d+ (?=\{)/g, "");
    const values = (text) => [...new Set([...text.matchAll(/\{(\w+)[,}]/g)].map((m) => m[1]))].sort();
    for (const key of keys("he")) {
      for (const locale of ["he", "en"]) expect(written(MESSAGES[locale][key]).replace(/(בסעיף 4 של|section 4 of the)(?= <terms>)/, ""), `${locale} ${key} carries a digit`).not.toMatch(/\d/);
      expect(values(MESSAGES.en[key]), key).toEqual(values(MESSAGES.he[key]));
    }
  });

  it("the approval names the section the payment terms are in", () => {
    for (const [locale, words, of] of [["he", "בסעיף", "של"], ["en", "section", "of the"]]) {
      const number = MESSAGES[locale]["terms_business.sections.pricing.title"].match(/^\d+/)[0];
      expect(MESSAGES[locale]["dashboard.producer.billing.approve"]).toContain(`${words} ${number} ${of} <terms>`);
    }
  });

  it("he and en carry the same pricing keys, and every listed key exists", () => {
    const pricingKeys = (locale) => Object.keys(MESSAGES[locale]).filter(isPricingKey).sort();
    expect(pricingKeys("en")).toEqual(pricingKeys("he"));
    for (const key of PRICING_COPY_KEYS) {
      expect(MESSAGES.he[key], `he ${key}`).toBeTypeOf("string");
      expect(MESSAGES.en[key], `en ${key}`).toBeTypeOf("string");
    }
    // Same numbers in both languages: a translation must not drop or swap one.
    for (const key of pricingKeys("he")) {
      expect(placeholders(MESSAGES.en[key]).sort(), `${key} placeholders`).toEqual(placeholders(MESSAGES.he[key]).sort());
    }
  });

  // MEH-3197: the he/en comparison above passes when BOTH locales use the same
  // wrong number, so each promise names the number it must carry.
  it.each([
    ["terms_business.sections.pricing.launch", ["noticeDays"]],
    ["terms_business.sections.pricing.dispute", ["disputeDays"]],
    // MEH-4467: the notice period is defined with its length; the unpaid
    // deadline names its own number, not the dispute window's.
    ["terms_business.sections.pricing.nochoice", ["noticeDays"]],
    // Four uses: the reminder window, the dispute deadline, our answer and
    // the settling after the answer.
    ["terms_business.sections.pricing.unpaid", Array(4).fill("unpaidDays")],
    ["terms_business.sections.pricing.early", ["earlyMonths", "earlyMonths", "earlyMonths", "minCharge", "noticeDays", "priceChangeDays", "subPercent"]],
    ["terms_business.sections.pricing.change", ["priceChangeDays"]],
    ["pricing.page.launch_title", ["nowFee"]],
    ["pricing.page.launch_body", ["noticeDays"]],
    ["pricing.page.step2_title", ["earlyMonths", "subPercent"]],
    ["pricing.page.step2_body", ["monthAbove", "monthAboveSubFee", "threshold"]],
    ["pricing.page.results_lead", ["threshold"]],
    ["pricing.page.table_sub_price", ["monthly", "yearly"]],
    ["pricing.page.table_fee_plain", ["percent"]],
    ["pricing.page.table_fee_sub", ["subPercent"]],
    ["pricing.page.table_bag_plain", ["bagFee"]],
    ["pricing.page.table_bag_sub", ["subBagFee"]],
    ["pricing.page.table_fit_sub", ["breakEven"]],
    ["pricing.page.early_body", ["earlyMonths", "minCharge", "noticeDays", "subBagFee", "subPercent"]],
    ["pricing.page.early_body_no_rescue", ["earlyMonths", "minCharge", "noticeDays", "subPercent"]],
    ["pricing.page.dispute_body", ["disputeDays"]],
    ["pricing.page.change_body", ["priceChangeDays"]],
    ["pricing.page.trial_body", ["trialDays"]],
    ["terms_business.sections.pricing.trial", ["trialDays"]],
    ["terms_business.sections.pricing.threshold", ["threshold", "threshold", "threshold"]],
    ["terms_business.sections.pricing.several_pages", ["threshold"]],
    ["terms_business.sections.pricing.small", ["minCharge", "minCharge", "minCharge"]],
    ["terms_business.sections.pricing.refunded", ["disputeDays"]],
    ["pricing.page.notice_body", ["noticeDays"]],
  ])("%s carries its own number", (key, expected) => {
    expect(placeholders(MESSAGES.he[key]).sort()).toEqual(expected);
    expect(placeholders(MESSAGES.en[key]).sort()).toEqual(expected);
  });

  it("the numbers equal docs/PRICING.md", () => {
    const doc = fs.readFileSync(path.resolve(__dirname, "../../docs/PRICING.md"), "utf8");
    const pick = (re, label) => {
      const m = doc.match(re);
      expect(m, `docs/PRICING.md: ${label} not found`).not.toBeNull();
      return Number(m[1]);
    };
    // The document describes the NEWEST list: the PR that adds a version
    // rewrites it, so nothing turns red on the day the version takes effect.
    const list = priceListOn("9999-12-31");
    expect(pick(/\| חודשי \| (\d+) ₪ לחודש/, "monthly")).toBe(list.subscription.monthly);
    expect(pick(/\| שנתי \| (\d+) ₪ לשנה/, "yearly")).toBe(list.subscription.yearly);
    expect(pick(/הרשמה לאירוע בתשלום \| ([\d.]+)% /, "event percent")).toBe(list.commission.paidBookingPercent);
    expect(pick(/קבוצת רכישה שהושלמה \| ([\d.]+)% /, "group-buy percent")).toBe(list.commission.paidBookingPercent);
    expect(pick(/שקית הצלה שנאספה \| (\d+) ₪ לשקית/, "bag fee")).toBe(list.commission.rescueBagFee);
    expect(pick(/מנוי משלם עמלה מופחתת: ([\d.]+)% /, "subscriber percent")).toBe(list.subscriberCommission.paidBookingPercent);
    expect(pick(/ו-(\d+) ₪ לשקית במקום/, "subscriber bag fee")).toBe(list.subscriberCommission.rescueBagFee);
    expect(pick(/על (\d+) ₪ הראשונים בכל חודש אין עמלה/, "threshold")).toBe(list.thresholdPaidBookingsPerMonth);
    expect(pick(/חיוב נמוך מ-(\d+) ₪ לא נגבה/, "smallest charge")).toBe(list.minCharge);
    expect(pricingCopyValues(list).threshold.replace(/,/g, "")).toBe(String(list.thresholdPaidBookingsPerMonth));
    expect(pick(/עמלה ב-(\d+) הימים הראשונים/, "trial days")).toBe(list.trialDays);
    // The example month at both rates: the part above the free amount, and a sum we would collect.
    const shown = pricingCopyValues(list);
    const above = Number(shown.monthAbove.replace(/,/g, "")) - list.thresholdPaidBookingsPerMonth;
    expect(Number(shown.monthAboveFee)).toBe((above * list.commission.paidBookingPercent) / 100);
    expect(Number(shown.monthAboveSubFee)).toBe((above * list.subscriberCommission.paidBookingPercent) / 100);
    expect(Number(shown.monthAboveSubFee)).toBeGreaterThanOrEqual(list.minCharge);
    // «עמלה מופחתת» has to be true: a subscriber's rate is below the plain one.
    expect(list.subscriberCommission.paidBookingPercent).toBeLessThan(list.commission.paidBookingPercent);
    expect(list.subscriberCommission.rescueBagFee).toBeLessThan(list.commission.rescueBagFee);
    // The break-even the docs quote (and a future note may show): at that amount the subscription is not dearer.
    const breakEven = Number(pricingCopyValues(list).breakEven.replace(/,/g, ""));
    const charged = breakEven - list.thresholdPaidBookingsPerMonth;
    const plain = (charged * list.commission.paidBookingPercent) / 100;
    const subscribed = list.subscription.monthly + (charged * list.subscriberCommission.paidBookingPercent) / 100;
    expect(subscribed).toBeLessThanOrEqual(plain);
    expect(breakEven % 50).toBe(0);
    expect(doc).toContain(`בערך ${pricingCopyValues(list).breakEven} ₪ בחודש`);
    // sub_example: in its busy month the subscription is the cheaper track.
    expect(list.exampleBusyMonth).toBeGreaterThan(breakEven);
    // «כשהעמלות מגיעות ל-N ₪ … המנוי כבר זול יותר»: at N ₪ of plain commission the
    // subscription track costs less, whether the month was all percent
    // bookings or all rescue bags; and N is not padded by more than one step.
    const fees = Number(pricingCopyValues(list).breakEvenFees);
    const subscribedCost = (share) => list.subscription.monthly + fees * share;
    const percentShare = list.subscriberCommission.paidBookingPercent / list.commission.paidBookingPercent;
    const bagShare = list.subscriberCommission.rescueBagFee / list.commission.rescueBagFee;
    expect(subscribedCost(percentShare)).toBeLessThan(fees);
    expect(subscribedCost(bagShare)).toBeLessThan(fees);
    expect(list.subscription.monthly + (fees - 10) * Math.max(percentShare, bagShare)).toBeGreaterThanOrEqual(fees - 10);
    expect(fees % 10).toBe(0);
    // Fractional percents: 3 − 2.6 must not push the amounts a step too high.
    const rates = (/** @type {number} */ plain, /** @type {number} */ reduced) =>
      pricingCopyValues({
        ...list,
        thresholdPaidBookingsPerMonth: 1000,
        subscription: { ...list.subscription, monthly: 49 },
        commission: { ...list.commission, paidBookingPercent: plain },
        subscriberCommission: { ...list.subscriberCommission, paidBookingPercent: reduced },
      });
    expect(rates(3, 2.6).breakEven).toBe("13,250");
    // The same cost at 490, so cheaper from 500; 163.33 → 170.
    expect(rates(2, 1.8).breakEvenFees).toBe("500");
    expect(rates(3, 2.1).breakEvenFees).toBe("170");
    const [year, month, day] = list.publishedOn.split("-");
    expect(pricingCopyValues(list).asOf, "the page prints the day it was shown").toBe(`${Number(day)}.${Number(month)}.${year}`);
    expect(doc, "docs/PRICING.md as-of date").toContain(`נכון ל-${Number(day)}/${Number(month)}/${year}`);
    expect(pick(/\*\*הודעה מראש:\*\* (\d+) יום/, "notice days")).toBe(list.noticeDays);
    expect(pick(/ב-(\d+) החודשים הראשונים של החיוב/, "launch joiner months")).toBe(list.launchJoinerMonths);
    expect(pick(/\*\*ערעור על ספירה:\*\* (\d+) יום/, "dispute days")).toBe(list.disputeDays);
    expect(pick(/\*\*שינוי במחירון:\*\* (\d+) יום/, "price change notice")).toBe(list.priceChangeNoticeDays);
    // MEH-4467: the days to settle after the reminder (not on a price list).
    expect(pick(/\*\*חיוב שלא שולם:\*\* תזכורת, ו-(\d+) יום להסדרה/, "unpaid settle days")).toBe(Number(pricingCopyValues().unpaidDays));
  });
});
