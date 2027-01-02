/**
 * MEH-4572: the buyer's side of a dish's add-on groups — the rules in
 * lib/dish-choice.js, the cart key, the cart line and the request line.
 */
import { describe, it, expect } from "vitest";

import {
  choiceValid,
  defaultCounts,
  firstMissing,
  optionIdsOf,
  optionPrice,
  optionsAgorot,
  picksLeft,
  tapOption,
} from "@/lib/dish-choice";
import { lineKey, orderLineName, pickedOf, splitKey } from "@/lib/product-variants";
import { pickedLine } from "@/lib/order-cart";
import { shortOn } from "@/lib/daily-stock";

const bread = {
  id: "g-bread", name: "לחם", min_select: 1, max_select: 1, max_per_option: 1,
  options: [
    { id: "o-white", name: "לבן", price_agorot: 0, in_stock: true, is_default: true },
    { id: "o-dark", name: "מלא", price_agorot: 300, in_stock: true, size_prices: { "גדולה": 500 } },
  ],
};
const extras = {
  id: "g-extra", name: "תוספות", min_select: 0, max_select: 3, max_per_option: 2,
  options: [
    { id: "o-egg", name: "ביצה", price_agorot: 400, in_stock: true },
    { id: "o-cheese", name: "גבינה", price_agorot: 500, in_stock: false },
  ],
};
const dish = {
  id: "p1", name: "כריך", in_stock: true, price_min_agorot: 3000, price_max_agorot: 3000,
  option_groups: [bread, extras],
};
const sized = {
  ...dish, id: "p2",
  variants: [{ id: "v-s", name: "קטנה", price_agorot: 3000, in_stock: true }, { id: "v-l", name: "גדולה", price_agorot: 4000, in_stock: true }],
};

describe("dish-choice rules", () => {
  it("starts with the in-stock defaults picked", () => {
    expect(defaultCounts([bread, extras])).toEqual({ "o-white": 1 });
  });

  it("never starts with a paid extra picked, in a required group too", () => {
    const ticked = (/** @type {object[]} */ options) => options.map((option) => ({ ...option, is_default: true }));
    const bySize = { id: "o-olive", name: "זיתים", price_agorot: 0, in_stock: true, size_prices: { "גדולה": 200 } };
    const free = { id: "o-pickle", name: "חמוצים", price_agorot: 0, in_stock: true };
    expect(defaultCounts([{ ...extras, options: ticked([extras.options[0], bySize, free]) }])).toEqual({ "o-pickle": 1 });
    expect(defaultCounts([{ ...bread, options: ticked([bread.options[1]]) }])).toEqual({});
    expect(defaultCounts([{ ...bread, max_select: 2, options: ticked([bread.options[1], free]) }])).toEqual({ "o-pickle": 1 });
  });

  it("names the first required group still empty", () => {
    expect(firstMissing([bread, extras], {})?.id).toBe("g-bread");
    expect(firstMissing([bread, extras], { "o-dark": 1 })).toBeNull();
  });

  it("counts the picks the required groups still owe", () => {
    const two = { ...bread, id: "g-two", min_select: 2, max_select: 3 };
    expect(picksLeft([bread, extras], {})).toBe(1);
    expect(picksLeft([bread, extras], { "o-dark": 1 })).toBe(0);
    // a group of «at least 2» with one picked owes one; extras owe nothing
    expect(picksLeft([two, extras], { "o-dark": 1 })).toBe(1);
    expect(picksLeft([two], { "o-dark": 1, "o-white": 1 })).toBe(0);
  });

  it("swaps on a one-pick group and stops at a group's and an option's limit", () => {
    expect(tapOption(bread, { "o-white": 1 }, { id: "o-dark", step: 1 })).toEqual({ "o-dark": 1 });
    let c = tapOption(extras, {}, { id: "o-egg", step: 1 });
    c = tapOption(extras, c, { id: "o-egg", step: 1 });
    expect(tapOption(extras, c, { id: "o-egg", step: 1 })).toEqual({ "o-egg": 2 });
    expect(tapOption(extras, c, { id: "o-egg", step: -1 })).toEqual({ "o-egg": 1 });
    expect(tapOption(extras, { "o-egg": 1 }, { id: "o-egg", step: -1 })).toEqual({});
  });

  it("prices an option by the size's own price when there is one", () => {
    expect(optionPrice(bread.options[1], "גדולה")).toBe(500);
    expect(optionPrice(bread.options[1], "קטנה")).toBe(300);
    expect(optionsAgorot([bread, extras], { "o-dark": 1, "o-egg": 2 }, null)).toBe(1100);
  });

  it("repeats an id once per unit, in the menu's order", () => {
    expect(optionIdsOf([bread, extras], { "o-egg": 2, "o-white": 1 })).toEqual(["o-white", "o-egg", "o-egg"]);
  });

  it("refuses a choice that no longer fits the menu", () => {
    expect(choiceValid([bread, extras], ["o-white"])).toBe(true);
    expect(choiceValid([bread, extras], [])).toBe(false); // required group empty
    expect(choiceValid([bread, extras], ["o-white", "o-cheese"])).toBe(false); // sold out
    expect(choiceValid([bread, extras], ["o-white", "o-gone"])).toBe(false); // deleted
    expect(choiceValid([bread, extras], ["o-white", "o-egg", "o-egg", "o-egg"])).toBe(false); // past max_per_option
  });
});

describe("cart key with add-ons", () => {
  it("keeps the old keys as they were", () => {
    expect(lineKey("p1", null)).toBe("p1");
    expect(lineKey("p1", "v1")).toBe("p1~v1");
    expect(splitKey("p1~v1")).toEqual({ productId: "p1", variantId: "v1", optionIds: [] });
  });

  it("carries sorted option ids, so one choice is one line", () => {
    const key = lineKey("p1", null, ["o-egg", "o-dark", "o-egg"]);
    expect(key).toBe(lineKey("p1", null, ["o-dark", "o-egg", "o-egg"]));
    expect(splitKey(key)).toEqual({ productId: "p1", variantId: null, optionIds: ["o-dark", "o-egg", "o-egg"] });
  });

  it("counts a dish and a size over all its lines", () => {
    const picks = { [lineKey("p2", "v-l", ["o-white"])]: 2, [lineKey("p2", "v-l", ["o-dark"])]: 1, [lineKey("p2", "v-s", ["o-white"])]: 4 };
    expect(pickedOf(picks, "p2")).toBe(7);
    expect(pickedOf(picks, "p2", "v-l")).toBe(3);
    expect(pickedOf(picks, "p2", "v-l", lineKey("p2", "v-l", ["o-dark"]))).toBe(2);
  });

  it("names a line with its add-ons", () => {
    expect(orderLineName({ name: "כריך", variant_name: "גדולה", options: [{ name: "מלא", qty: 1 }, { name: "ביצה", qty: 2 }] }))
      .toBe("כריך · גדולה (מלא, ביצה\u00a0×2)");
    expect(orderLineName({ name: "כריך", variant_name: null })).toBe("כריך");
  });
});

describe("pickedLine with add-ons", () => {
  const byId = new Map([[dish.id, dish], [sized.id, sized]]);

  it("prices the unit with its add-ons, on the size's own option price", () => {
    const line = pickedLine(byId, lineKey("p2", "v-l", ["o-dark", "o-egg"]));
    expect(line?.unitAgorot).toBe(4000 + 500 + 400);
    expect(line?.options).toEqual([{ name: "מלא", qty: 1 }, { name: "ביצה", qty: 1 }]);
  });

  it("drops a dish with groups and no choice, and a choice on a dish without groups", () => {
    expect(pickedLine(byId, "p1")).toBeNull();
    const plain = { id: "p3", name: "לחם", in_stock: true, price_min_agorot: 1000, price_max_agorot: 1000 };
    expect(pickedLine(new Map([["p3", plain]]), lineKey("p3", null, ["o-egg"]))).toBeNull();
    expect(pickedLine(new Map([["p3", plain]]), "p3")?.options).toEqual([]);
  });
});

describe("daily stock over add-on lines", () => {
  it("adds up one size's lines before comparing with its room", () => {
    const menu = {
      stock: [{ day: "2026-12-14", product_id: "p2", variant_id: "v-l", left: 3 }],
    };
    const two = { [lineKey("p2", "v-l", ["o-white"])]: 2, [lineKey("p2", "v-l", ["o-dark"])]: 2 };
    const one = { [lineKey("p2", "v-l", ["o-white"])]: 2, [lineKey("p2", "v-l", ["o-dark"])]: 1 };
    // Each line alone (2) fits in 3; only their sum (4) does not. The old
    // per-key check passed this cart.
    const res = shortOn(menu, two, "2026-12-14");
    const ok = shortOn(menu, one, "2026-12-14");
    expect(ok).toBeNull();
    expect(res).toEqual({ productId: "p2", variantId: "v-l", left: 3 });
  });
});

describe("order again with add-ons", async () => {
  const { applyOrderAgain, orderAgainLines } = await import("@/lib/order-again");
  it("finds the add-ons on today's menu by name", () => {
    const lines = orderAgainLines([{ product_id: "p1", name: "כריך", qty: 2, options: [{ group: "לחם", name: "מלא", qty: 1 }, { group: "תוספות", name: "ביצה", qty: 2 }] }]);
    const { picks, skipped } = applyOrderAgain({}, lines, [dish]);
    expect(skipped).toEqual([]);
    expect(picks).toEqual({ [lineKey("p1", null, ["o-dark", "o-egg", "o-egg"])]: 2 });
  });

  it("skips a line whose add-on is gone", () => {
    const lines = orderAgainLines([{ product_id: "p1", name: "כריך", qty: 1, options: [{ group: "לחם", name: "שיפון", qty: 1 }] }]);
    expect(applyOrderAgain({}, lines, [dish]).skipped).toEqual(["כריך (שיפון)"]);
  });
});

describe("«מה להכין» add-ons", async () => {
  const { addOnsText } = await import("@/lib/daily-stock-owner");
  const line = { add_ons: [{ group: "לחם", name: "מלא", confirmed: 2, waiting: 1 }, { group: "תוספות", name: "ביצה", confirmed: 0, waiting: 4 }] };
  it("counts every unit on the prep list and only confirmed ones to pack", () => {
    expect(addOnsText(line, "all")).toBe("מלא\u00a0×3, ביצה\u00a0×4");
    expect(addOnsText(line, "confirmed")).toBe("מלא\u00a0×2");
    expect(addOnsText({}, "all")).toBe("");
  });
});
