/**
 * MEH-4467 (26/12/2026) — a price field shows the currency inside it.
 *
 * Until then 25 field names said «מחיר (₪)» or «בשקלים», while the product and
 * group-buy prices drew the sign in the field. One way for all: the name says
 * what the amount is, `startAdornment={MARKET.currencySymbol}` says the unit,
 * and ui/Input.jsx reads it out with the field.
 *
 * Blind spot: a price field with no unit anywhere; nothing in the code says
 * that a number is money.
 */
import { describe, it, expect } from "vitest";
import he from "../messages/he.json";
import en from "../messages/en.json";

const IN_A_NAME = /\((?:₪|shekels)[^)]*\)|\(בשקלים[^)]*\)|ב-₪|[Ii]n ₪|(?:מחיר|סכום|משלוח)\S* (?:ליחידה )?בשקלים|(?:price|fee|amount)[^.]* in shekels/i;

// Not the name of a field: column headings of a downloaded file, running text,
// and the rows of the assistant's change card (OwnerAssistantChangeCard.jsx),
// which print a bare number beside the name and have no field to hold the sign.
const NOT_A_FIELD = /\.csv\.|^guides\.|^settings\.products\.errors\.cost_invalid$|^owner_assistant\.change\.fields\.\w+$/;

/** @returns {string[]} the keys whose text names a field with its currency */
function named(messages, prefix = "") {
  return Object.entries(messages).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") return named(value, path);
    return typeof value === "string" && IN_A_NAME.test(value) && !NOT_A_FIELD.test(path) ? [path] : [];
  });
}

describe("a price field shows the currency inside it, not in its name", () => {
  it("sees every old form of the name, and leaves an amount in a sentence", () => {
    const old = ["מחיר (₪)", "שווי הסל (₪, לא חובה)", "מחיר ב-₪ (לא חובה)", "דמי משלוח בשקלים (0 אם המשלוח חינם)", "מחיר ליחידה בשקלים", "מינימום (בשקלים, לא חובה)", "Extra price in ₪", "Price in shekels, without delivery"];
    expect(named(Object.fromEntries(old.map((text, i) => [i, text])))).toHaveLength(old.length);
    expect(named({ owner_assistant: { change: { fields: { a: old[0] }, title: old[0] } } })).toEqual(["owner_assistant.change.title"]);
    expect(named({ a: "לחם ב-28 ₪", b: "משלוח חינם מעל 250 ₪" })).toEqual([]);
  });

  it.each([["he", he], ["en", en]])("%s.json has none", (_, messages) => {
    expect(named(messages)).toEqual([]);
  });
});
