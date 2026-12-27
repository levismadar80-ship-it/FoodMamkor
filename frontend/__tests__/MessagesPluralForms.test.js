// @ts-check
/**
 * Sapir 15/12: «הסרת סינון היום» stayed on screen with two days chosen, and no
 * test saw it, because tests read message KEYS, never the sentence a number or
 * a list makes. Big sites keep the singular and plural in the message itself
 * (ICU `{count, plural, one {…} other {…}}`) and test the one case.
 *
 * This reads every he.json value that takes a count-like value without a
 * plural form, puts 1 in it, and fails when the result reads «1 <plural noun>»
 * («1 ימים», «1 ביקורות»). The 15/12 website strings were rewritten as
 * ICU plurals (skill hebrew-i18n: one «יום אחד», two «יומיים», other); a
 * «many» variant whose caller never passes 1 gets the plural form too, since
 * the caller can change and the form costs nothing.
 *
 * Blind spots, said plainly: a list value ({day}, {days} as names) and a fixed
 * singular word next to it (the «היום» case) are not numbers; the day-list
 * test in HomeEmptyStateCauseAware.test.jsx covers that one.
 * Source-text test by nature (rule MEH-3531 allows it for a config shape).
 */
import { describe, it, expect } from "vitest";
import { createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

// Any `{name}` may be a number, so a new name is checked from its first day.
// What is left out is named here: words (`freeAmount` arrives as money with its
// ₪ sign, never as a bare count), and numbers that are never 1.
const WORDS = new Set(["names", "city", "date", "source", "q", "name", "email", "category", "about", "badge", "types", "value", "region_in", "freeAmount", "app"]);
// Fixed limits and terms, all 2 or more (lib and backend constants), a group's
// target (the schema's floor is 2), and a total shown only while some of the
// list is still hidden, so it is always more than what is on screen.
const NEVER_ONE = new Set([
  "max", "min", "min_participants", "max_products", "maxStaff", "goal", "gemini_limit", "trialDays", "noticeDays",
  "earlyMonths", "unpaidDays", "remindHours", "answerHours", "customAnswerHours", "dayBeforeHours",
]);
const TOTAL_WITH_MORE_HIDDEN = new Set(["producers.discovery.showing_count", "holiday_pages.showing"]);

const PLURAL_AFTER_ONE = [
  /^1 [א-ת]{2,}(?:ים|ות)(?![א-ת])/u,
  /^1 [א-ת]+ [א-ת]{2,}(?:ים|ות)(?![א-ת])/u,
  // the construct plural: «1 בתי עסק», «1 קודי שחזור»
  /^1 (?:בתי|קודי|ימי|נקודות|שעות|יחידות)(?![א-ת])/u,
];

/** The text without its `{x, plural, …}` blocks: a number inside one has its forms. */
function outsidePlurals(value) {
  let out = "";
  let depth = 0;
  let block = false;
  for (let i = 0; i < value.length; i += 1) {
    if (!block && /^\{\w+, plural,/.test(value.slice(i))) { block = true; depth = 0; }
    if (block) {
      if (value[i] === "{") depth += 1;
      if (value[i] === "}") depth -= 1;
      if (depth === 0) block = false;
    } else out += value[i];
  }
  return out;
}

function readsWrongWithOne(value) {
  const text = outsidePlurals(value);
  return [...text.matchAll(/(?<![\d.,–-])\{(\w+)\}/gu)].some((m) =>
    !WORDS.has(m[1]) && !NEVER_ONE.has(m[1]) && PLURAL_AFTER_ONE.some((re) => re.test(`1${text.slice(m.index + m[0].length)}`)));
}

// These three plain placeholders are emitted by Python or the lightweight MCP
// HTML client; they cannot be replaced with ICU. Every exception is bound to
// a known caller, exact existing copy, and locale.
const PLAIN_CONTRACTS = {
  "error.api.orders_range_too_long": [
    "אפשר להציג עד {days} ימים בבת אחת",
    "Up to {days} days can be shown at once"
  ],
  "error.api.custom_request_too_far": [
    "אפשר לבקש עד {days} ימים קדימה",
    "You can ask up to {days} days ahead"
  ],
  "experiences.detail.duration_minutes_mcp": [
    "{count} דקות",
    "{count} min"
  ]
};
const plainContract = (path, value) => Object.hasOwn(PLAIN_CONTRACTS, path) && PLAIN_CONTRACTS[path][0] === value;
const valueAt = (messages, path) => path.split(".").reduce((node, key) => node[key], messages);

function offenders(messages = he) {
  const out = [];
  const walk = (node, path) => {
    for (const [key, value] of Object.entries(node)) {
      const at = path ? `${path}.${key}` : key;
      if (value && typeof value === "object") walk(value, at);
      else if (typeof value === "string" && !TOTAL_WITH_MORE_HIDDEN.has(at) && readsWrongWithOne(value) && !plainContract(at, value)) out.push(at);
    }
  };
  walk(messages, "");
  return out.sort();
}

describe("he.json: a count of 1 never reads «1 ימים»", () => {
  it("self-test: catches the bad shape and passes the plural form (control first)", () => {
    expect(readsWrongWithOne("אפשר לבקש עד {days} ימים קדימה")).toBe(true);
    expect(readsWrongWithOne("{count} ביקורות")).toBe(true);
    expect(readsWrongWithOne("{count, plural, one {ביקורת אחת} other {# ביקורות}}")).toBe(false);
    expect(readsWrongWithOne("מוצר {current} מתוך {total}")).toBe(false);
    // a name nobody listed, and the construct plural
    expect(readsWrongWithOne("נשארו רק {units_left} יחידות")).toBe(true);
    expect(readsWrongWithOne("{count} בתי עסק משויכים")).toBe(true);
    // one number has its forms, the other beside it does not
    expect(readsWrongWithOne("{a, plural, one {פנייה אחת} other {# פניות}} · {b} בתי עסק")).toBe(true);
    expect(readsWrongWithOne("לשאול את {name} ישירות")).toBe(false);
    // no plural noun after the number
    expect(readsWrongWithOne("מציגים {shown} מתוך {total}")).toBe(false);
  });

  it("keeps exact plain server and MCP messages and rejects accidental/widened exclusions", () => {
    for (const [path, [heValue, enValue]] of Object.entries(PLAIN_CONTRACTS)) {
      const placeholder = path.endsWith("_mcp") ? "{count}" : "{days}";
      expect(valueAt(he, path)).toBe(heValue);
      expect(valueAt(en, path)).toBe(enValue);
      for (const value of [heValue, enValue]) {
        const parts = value.split(placeholder);
        expect(parts).toHaveLength(2);
        expect(parts.join("")).not.toMatch(/[{}]/u);
      }
    }
    const unrelated = "{count} ביקורות";
    expect(readsWrongWithOne(unrelated)).toBe(true);
    const synthetic = { home: { producers: { counter: unrelated } } };
    expect(offenders(synthetic)).toEqual(["home.producers.counter"]);
    expect(plainContract("error.api.custom_request_too_far", unrelated)).toBe(false);
  });

  it("no website string reads wrong with 1", () => {
    // The probe ran over the real file: count the strings it looked at.
    let scanned = 0;
    const walk = (node) => Object.values(node).forEach((v) => {
      if (v && typeof v === "object") walk(v);
      else if (typeof v === "string" && /\{\w+\}/.test(v)) scanned += 1;
    });
    walk(he);
    expect(scanned).toBeGreaterThan(500);
    expect(offenders(), "use {count, plural, one {…} two {…} other {…}} for these").toEqual([]);
  });
});

describe("the quantity discount line (MEH-4896)", () => {
  it.each([
    ["he", he, 1, "10% הנחה על יחידה אחת ומעלה"],
    ["he", he, 2, "10% הנחה על שתי יחידות ומעלה"],
    ["he", he, 1200, "10% הנחה על 1,200 יחידות ומעלה"],
    ["en", en, 1, "10% off 1 unit or more"],
    ["en", en, 2, "10% off 2 units or more"],
    ["en", en, 1200, "10% off 1,200 units or more"],
  ])("%s keeps the percent and the count %#", (locale, messages, qty, line) => {
    const translate = createTranslator({ locale, messages, namespace: "product_variants" });
    expect(translate("qty_discount", { percent: 10, qty })).toBe(line);
  });
});
