/**
 * MEH-4467 (24/12/2026): «12:00–15:00» inside a Hebrew sentence is drawn
 * «15:00–12:00». The dash has no direction of its own, so the two numbers are
 * laid out right to left. Two numbers with an en dash between them therefore
 * stand inside an LTR isolate (U+2066 … U+2069) in messages/he.json.
 *
 * Blind spot: a range that code puts together outside a message.
 */
import { describe, expect, it } from "vitest";
import he from "@/messages/he.json";

/** Messages whose values bring the isolate with them (lib/product-orders.js rangeEnds, RescueScheduleStrip). */
const VALUES_ISOLATE = [
  /^producer\.detail\.order_sheet\.slot/,
  /^dashboard\.producer\.orders\.card\.slot$/,
  /^order_status\.(when|requested|proposed)_/,
  /^rescue\.schedule\.strip_on$/,
  // rangePair (lib/bidi.js) and pickupEnds (lib/rescue.js).
  /^group_buys\.delivery\.business_days_range$/,
  /^dashboard\.producer\.analytics\.busy_times\.top$/,
  /^settings\.products\.organize\.group_hours_set$/,
  /^rescue\.(row\.pickup(_tomorrow)?|section\.pickup_today|offer_page\.worth_range)$/,
];
const RANGE = /(?:\d|\})\s?–\s?(?:\d|\{)/;
const ISOLATED = /\u2066[^\u2066\u2069]*\u2069/g;

/** @param {any} node @param {string} path @returns {[string, string][]} */
const strings = (node, path = "") =>
  typeof node === "string"
    ? [[path.slice(1), node]]
    : Object.entries(node).flatMap(([key, value]) => strings(value, `${path}.${key}`));

const bare = (/** @type {string} */ text) => RANGE.test(text.replace(ISOLATED, ""));

describe("a range of numbers in a Hebrew sentence reads left to right", () => {
  it("every range in he.json is isolated, or its values are", () => {
    const missing = strings(he)
      .filter(([key, text]) => bare(text) && !VALUES_ISOLATE.some((rule) => rule.test(key)))
      .map(([key]) => key);
    expect(missing).toEqual([]);
  });

  it("the check sees a bare range and passes an isolated one", () => {
    expect(bare("ובשעות {from}–{to}.")).toBe(true);
    expect(bare("ב׳–ה׳ 9:00–17:00")).toBe(true);
    expect(bare("ובשעות \u2066{from}–{to}\u2069.")).toBe(false);
  });
});

// The same, the other way round: these fields are typed left to right
// (dir="ltr"), so a Hebrew hint with an example in it was drawn with the
// example first: «cakes-desserts כתובת באנגלית, למשל». The hint stands in an
// RTL isolate. Blind spot: a new such field is not listed here by itself.
it.each([
  ["admin.content.categories.slug_placeholder"],
  ["product_variants.price_placeholder"],
])("the Hebrew hint of a left-to-right field keeps its own direction: %s", (key) => {
  const text = Object.fromEntries(strings(he))[key];
  expect(text).toMatch(/^\u2067[^\u2066-\u2069]+\u2069$/);
});
