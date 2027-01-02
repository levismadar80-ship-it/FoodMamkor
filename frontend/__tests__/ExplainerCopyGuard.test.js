/**
 * MEH-4320 — the explainer copy stays true to the product.
 *
 * A six-persona read of every explainer page (04/12/2026) found eight places
 * where the copy described something the code no longer does, and words that
 * do not fit every business («משלמים בקופה» to a home cook with no counter).
 * Nothing in CI could see any of them. Three checks hold the parts a machine
 * can hold; whether an answer is still true stays with the rule-5a reviewer.
 *
 * This reads messages/*.json as data (nothing renders a whole namespace at
 * once), so it is not a change-detector on component source (MEH-3531).
 */
import { describe, expect, it } from "vitest";

import he from "../messages/he.json";
import en from "../messages/en.json";
import { ORDERS_GUIDE_NUMBERS } from "@/lib/orders-guide";

/** @param {any} node @param {string} prefix @param {Record<string,string>} out */
function flatten(node, prefix = "", out = {}) {
  if (typeof node === "string") out[prefix] = node;
  else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  }
  return out;
}

const HE = flatten(he);
const EN = flatten(en);

// The pages that explain the product to a business: /join and its children,
// the owner guides, the full business FAQ and the price list.
const EXPLAINER = /^(join|orders_guide|guides|pricing|about_business)\./;

// Quotes in explainer copy that are examples of what a business might type,
// not names of buttons or screens.
const QUOTE_EXAMPLES = new Set([
  "כשר לפסח",
  "הקופסאות במקרר ליד הדלת",
  "הדוכן השלישי מהכניסה",
  // guides.getting_paid: a whole line a baker might write; the field's own example is its second half (MEH-4467).
  "לעוגות מעוצבות: מקדמה של 30% בהזמנה",
  "אשמח להזמין לאיסוף ב״שוק הנמל״ ביום שלישי 8.12",
  // MEH-3429 self-check guide: what a customer types into Google.
  "לחם מחמצת חיפה",
  "איפה קונים [מה שאתם מוכרים] ב[עיר]?",
]);

// A guide's own title is the heading of a real page, so another guide may
// quote it by name (MEH-3429: «בדיקה עצמית: איפה העסק שלכם מופיע»). Only the
// title counts, never the guide's body, so a renamed guide still goes red.
const GUIDE_TITLE = /^guides\.[a-z_]+\.title$/;

/** @param {string} s */
const plain = (s) => {
  // Repeat until nothing changes, so a tag split by another (`<<b>b>`) is
  // gone too. The text is compared, never rendered (CodeQL js/incomplete-
  // multi-character-sanitization).
  let out = s;
  for (let prev = ""; prev !== out; ) {
    prev = out;
    out = out.replace(/<[^>]*>|\{[^}]*\}/g, "");
  }
  return out.replace(/[<>]/g, "").trim();
};

/** @param {Record<string,string>} flat */
function brokenQuotes(flat) {
  const others = Object.entries(flat)
    .filter(([k]) => !EXPLAINER.test(k) || GUIDE_TITLE.test(k))
    .map(([, v]) => plain(v));
  const broken = [];
  for (const [key, value] of Object.entries(flat)) {
    if (!EXPLAINER.test(key)) continue;
    for (const [, quoted] of value.matchAll(/"([^"]{2,60})"/g)) {
      const label = quoted.trim();
      if (label.includes("{") || QUOTE_EXAMPLES.has(label)) continue;
      if (!others.some((v) => v.includes(label))) broken.push(`${key}: "${label}"`);
    }
  }
  return broken;
}

describe("every «label» an explainer quotes is a real string on the site", () => {
  it("self-test: a renamed button is caught", () => {
    const flat = { "guides.x": "לוחצים \"כפתור שלא קיים\"", "dashboard.y": "כפתור אחר" };
    expect(brokenQuotes(flat)).toEqual(["guides.x: \"כפתור שלא קיים\""]);
  });

  it("self-test: another guide's title passes, a renamed one is caught", () => {
    // guides.getting_found.body.b10 quotes guides.self_check.title (MEH-3429).
    const title = HE["guides.self_check.title"];
    expect(HE["guides.getting_found.body.b10"]).toContain(`"${title}"`);
    expect(brokenQuotes({ "guides.a.body.b1": `קראו את "${title}"`, "guides.self_check.title": title })).toEqual([]);
    expect(brokenQuotes({ "guides.a.body.b1": `קראו את "${title}"`, "guides.self_check.title": "שם אחר" })).toEqual([
      `guides.a.body.b1: "${title}"`,
    ]);
  });

  it("self-test: a label that exists passes, anchored to a real key", () => {
    // join.how.step2_text quotes dashboard.producer.draft.submit_cta.
    expect(HE["join.how.step2_text"]).toContain(`"${HE["dashboard.producer.draft.submit_cta"]}"`);
    expect(brokenQuotes({ "join.a": HE["join.how.step2_text"], "dashboard.b": HE["dashboard.producer.draft.submit_cta"] })).toEqual([]);
  });

  it("he: no explainer quotes a label that does not exist", () => {
    expect(brokenQuotes(HE)).toEqual([]);
  });
});

// Words that one part of the site retired and another kept. Admin screens
// are Sapir's own and are left out.
const RETIRED = [
  ["שקית הצלה", "the product is \"סל הפתעה\""],
  ["שקיות הצלה", "the product is \"סלי הפתעה\""],
  ["דשבורד", "the site says \"לוח הבקרה\""],
  ["מגזין", "internal word only (BRAND.md §4)"],
];
// What a customer reads about a bag or an order: not every business has a till.
const CUSTOMER_PICKUP = /^(rescue\.(page|section|offer_page|faq|confirm|share)|order_status)\./;

describe("retired and narrow words stay out of user-facing copy", () => {
  const userFacing = Object.entries(HE).filter(([k]) => !k.startsWith("admin."));

  it.each(RETIRED)("no «%s» (%s)", (word) => {
    expect(userFacing.filter(([, v]) => v.includes(word)).map(([k]) => k)).toEqual([]);
  });

  it("no «עמלה» in anything a surprise-bag page shows (Sapir 04/12)", () => {
    expect(userFacing.filter(([k, v]) => k.startsWith("rescue.") && v.includes("עמלה")).map(([k]) => k)).toEqual([]);
  });

  it("customers are not told to pay «בקופה» — a home business has none", () => {
    expect(userFacing.filter(([k, v]) => CUSTOMER_PICKUP.test(k) && v.includes("בקופה")).map(([k]) => k)).toEqual([]);
  });
});

// A key whose number only happens to equal one of them.
const COINCIDENCE = new Map([["orders_guide.setup_title", "\"5 צעדים\" counts the steps on the page"]]);

describe("the orders guide takes the backend's numbers, never types them (MEH-4320)", () => {
  const numbers = Object.entries(ORDERS_GUIDE_NUMBERS);

  it.each(numbers)("%s is a number from server-constants", (_, n) => {
    expect(Number.isInteger(n)).toBe(true);
  });

  it.each([
    ["he", HE],
    ["en", EN],
  ])("%s: no orders_guide string spells out one of those numbers", (_, flat) => {
    const typed = [];
    for (const [key, value] of Object.entries(flat)) {
      if (!key.startsWith("orders_guide.") || COINCIDENCE.has(key)) continue;
      // Times of day and prices in the sample messages are not rules.
      const text = value.replace(/\d{1,2}:\d{2}/g, "").replace(/\d+\s*₪/g, "");
      for (const [name, n] of numbers) {
        if (n >= 3 && new RegExp(`(^|[^\\d{])${n}(?![\\d}])`).test(text)) typed.push(`${key} types ${name}=${n}`);
      }
    }
    expect(typed).toEqual([]);
  });

  it("the two numbers the 04/12 read found typed are now parameters", () => {
    expect(HE["orders_guide.after_steps.day_before.body"]).toContain("{dayBeforeHours}");
    expect(HE["orders_guide.faq_no_show_a"]).toContain("{noShowDays}");
  });
});
