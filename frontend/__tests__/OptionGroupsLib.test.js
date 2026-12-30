import { describe, it, expect } from "vitest";

// MEH-4572 — the owner's add-on groups: the four plain choices ↔ min/max, the
// draft checks the editor runs before a request, and the request body.

import {
  MAX_SELECT, blankDraft, blankRow, groupBodyFrom, draftFrom, choicePriceOf, problemOf, selectRangeOf, ruleOf, sizesOf,
} from "@/lib/option-groups";

const G = "0b000000-0000-4000-8000-00000000000b";
const O1 = "0c000000-0000-4000-8000-00000000000c";
const O2 = "0d000000-0000-4000-8000-00000000000d";

/** @param {object} over */
const group = (over) => ({
  id: G, name: "רטבים", min_select: 0, max_select: 2, max_per_option: 1,
  options: [{ id: O1, name: "טחינה", price_agorot: 0, in_stock: true }, { id: O2, name: "עמבה", price_agorot: 300, in_stock: true }],
  ...over,
});
/** @param {string[]} names @param {object} [over] */
const draft = (names, over = {}) => ({ ...blankDraft(), name: "רטבים", rows: names.map((name, n) => ({ ...blankRow(n), name })), ...over });

describe("ruleOf ↔ selectRangeOf", () => {
  it.each([
    [{ min_select: 1, max_select: 1 }, "one_required"],
    [{ min_select: 0, max_select: 1 }, "one_optional"],
    [{ min_select: 0, max_select: MAX_SELECT }, "any"],
    [{ min_select: 0, max_select: 2 }, "custom"],
    [{ min_select: 1, max_select: 2 }, "custom"],
    [{ min_select: 0, max_select: 1, max_per_option: 3 }, "custom"],
  ])("%o reads as %s", (nums, rule) => {
    expect(ruleOf(group(nums))).toBe(rule);
  });

  it("«כמה שרוצים» is the server's cap, whatever the number of add-ons", () => {
    expect(selectRangeOf(draft(["א", "ב", "ג"]))).toEqual({ min_select: 0, max_select: MAX_SELECT, max_per_option: 1 });
    expect(selectRangeOf(draft(["א"], { repeat: true, perOption: "3" }))).toEqual({ min_select: 0, max_select: MAX_SELECT, max_per_option: 3 });
  });

  it("a saved group opens with the same choice, also after an add-on is added (rule-5a)", () => {
    for (const rule of ["one_required", "one_optional", "any", "custom"]) {
      const sent = selectRangeOf(draft(["א", "ב"], { rule, min: "0", max: "2" }));
      expect(ruleOf(group(sent))).toBe(rule);
      const reopened = draftFrom(group(sent));
      reopened.rows.push({ ...blankRow(9), name: "ג" });
      expect(selectRangeOf(reopened)).toEqual(sent);
    }
  });
});

describe("problemOf", () => {
  it.each([
    [draft([], { name: "רטבים" }), "need_names"],
    [draft(["א"], { name: " " }), "need_names"],
    [draft(["א"], { rows: [{ ...blankRow(0), name: "א", price: "12,555" }] }), "price_invalid"],
    [draft(["א"], { rows: [{ ...blankRow(0), name: "א", price: "1001" }] }), "price_invalid"],
    [draft(["א"], { rows: [{ ...blankRow(0), name: "א", sizes: { גדולה: "x" } }] }), "price_invalid"],
    [draft(["Feta", "feta"]), "duplicate_option"],
    [draft(["גבינה  צהובה", "גבינה צהובה"]), "duplicate_option"],
    [draft(["!!!"]), "need_names"],
    [draft(["א"], { name: "---" }), "need_names"],
    [draft(["א", "ב"], { rule: "custom", min: "0", max: String(MAX_SELECT + 1) }), "range_invalid"],
    [draft(["א", "ב"], { rule: "custom", min: "0", max: "1.5" }), "range_invalid"],
    [draft(["א", "ב"], { rule: "custom", min: "-1", max: "2" }), "range_invalid"],
    [draft(["א", "ב"], { repeat: true, perOption: "11" }), "range_invalid"],
    [draft(["א", "ב"], { repeat: true, perOption: "1" }), "range_invalid"],
    [draft(["א", "ב"], { rule: "custom", min: "3", max: "2" }), "range_invalid"],
    [draft(["א"], { rule: "custom", min: "2", max: "2" }), "range_invalid"],
    [draft(["א", "ב"], { rule: "one_optional", rows: [{ ...blankRow(0), name: "א", is_default: true }, { ...blankRow(1), name: "ב", is_default: true }] }), "too_many_defaults"],
    [draft(["א"], { rule: "any", rows: [{ ...blankRow(0), name: "א", price: "5", is_default: true }] }), "paid_default"],
    [draft(["א"], { rule: "any", rows: [{ ...blankRow(0), name: "א", sizes: { גדולה: "5" }, is_default: true }] }), "paid_default"],
    [draft(["א"], { rule: "one_required", rows: [{ ...blankRow(0), name: "א", price: "5", is_default: true }] }), ""],
  ])("%#: %s", (d, key) => {
    expect(problemOf(d)).toBe(key);
  });

  it("a blank trailing row is not a problem", () => {
    expect(problemOf(draft(["א", ""]))).toBe("");
  });
});

describe("problemOf: a paid add-on ticked in advance", () => {
  const row = (/** @type {number} */ n, more = {}) => ({ ...blankRow(n), name: `ת${n}`, is_default: true, ...more });

  it("a free one that already fills the required choice leaves no room for a paid one", () => {
    const d = draft([], { rule: "custom", min: "1", max: "2", rows: [row(0), row(1, { price: "5" })] });
    expect(problemOf(d)).toBe("paid_default");
    expect(problemOf({ ...d, min: "2" })).toBe("");
  });

  it("a price for a size no linked dish has is not sent, so it does not count", () => {
    const d = draft([], { rule: "any", rows: [row(0, { sizes: { גדולה: "5" } })] });
    expect(problemOf(d, ["קטנה"])).toBe("");
    expect(problemOf(d, ["גדולה"])).toBe("paid_default");
  });
});

describe("groupBodyFrom", () => {
  it("drops blank rows, keeps ids, sends agorot and only the filled size prices", () => {
    const d = draftFrom(group({ options: [{ id: O1, name: "טחינה", price_agorot: 250, in_stock: false, is_default: true, size_prices: { גדולה: 400 } }] }));
    d.rows.push({ ...blankRow(1), name: " עמבה ", price: "3", sizes: { גדולה: "", קטנה: "2.5" } }, blankRow(2));
    expect(groupBodyFrom(d)).toEqual({
      name: "רטבים", min_select: 0, max_select: 2, max_per_option: 1,
      options: [
        { id: O1, name: "טחינה", price_agorot: 250, in_stock: false, is_default: true, size_prices: { גדולה: 400 } },
        { name: "עמבה", price_agorot: 300, in_stock: true, is_default: false, size_prices: { קטנה: 250 } },
      ],
    });
  });

  it("a size price of 0 is kept: that size gets the add-on free", () => {
    const d = draftFrom(group({ options: [{ id: O1, name: "טחינה", price_agorot: 300, in_stock: true, is_default: false, size_prices: { קטנה: 0 } }] }));
    expect(groupBodyFrom(d).options[0].size_prices).toEqual({ קטנה: 0 });
  });

  it("a size price for a size no linked dish has is not sent; names are tidied as the server keeps them", () => {
    const d = draft(["  גבינה   צהובה "], { name: " רטבים  חמים " });
    d.rows[0].sizes = { גדולה: "4", ענקית: "6" };
    const body = groupBodyFrom(d, ["גדולה"]);
    expect(body.name).toBe("רטבים חמים");
    expect(body.options[0]).toMatchObject({ name: "גבינה צהובה", size_prices: { גדולה: 400 } });
  });

  it("blank price is free; a comma is a point", () => {
    expect(choicePriceOf("")).toBe(0);
    expect(choicePriceOf("2,5")).toBe(2.5);
    expect(Number.isNaN(choicePriceOf("-1"))).toBe(true);
  });
});

describe("sizesOf", () => {
  const products = [
    { id: "a", variants: [{ name: "קטנה" }, { name: "גדולה" }] },
    { id: "b", variants: [{ name: "גדולה" }, { name: "משפחתית" }] },
    { id: "c", variants: [{ name: "ענקית" }] },
  ];
  it("0 / 1 / many linked dishes", () => {
    expect(sizesOf(products, [])).toEqual([]);
    expect(sizesOf(products, ["a"])).toEqual(["קטנה", "גדולה"]);
    expect(sizesOf(products, ["a", "b"])).toEqual(["קטנה", "גדולה", "משפחתית"]);
  });
});
