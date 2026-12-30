/**
 * MEH-4124: ingredients one by one. The danger is a price that is too low
 * without a word: a missing or misread number must give no cost at all.
 */
import { describe, expect, it } from "vitest";
import { ingredientCost, ingredientsTotal, isBlank, newIngredient, readIngredient, unitsLike, withPackUnit } from "@/lib/pricing-ingredients";

const row = (over = {}) => ({ ...newIngredient([]), name: "קמח", price: "8", pack: "1", used: "500", ...over });

describe("ingredientCost", () => {
  it.each([
    ["half of a kilo at 8", {}, 4],
    ["300 g of a 200 g package at 14", { price: "14", pack: "200", packUnit: "g", used: "300" }, 21],
    ["250 ml of a litre at 6.4", { price: "6.4", packUnit: "l", used: "250", usedUnit: "ml" }, 1.6],
    ["3 eggs of 12 at 14", { price: "14", pack: "12", packUnit: "unit", used: "3", usedUnit: "unit" }, 3.5],
    ["a decimal comma", { price: "7,5", used: "1", usedUnit: "kg" }, 7.5],
    ["no amounts: the whole package", { pack: "", used: "" }, 8],
    ["free, from the garden", { price: "0" }, 0],
  ])("%s", (_, over, cost) => expect(ingredientCost(row(over))).toBeCloseTo(cost, 6));

  it.each([
    ["no price", { price: "" }],
    ["only one of the two amounts: no package", { pack: "" }],
    ["only one of the two amounts: nothing used", { used: "" }],
    ["an empty package", { pack: "0" }],
    ["words for a number", { used: "חצי" }],
    ["a price that is not one", { price: "1.2.3" }],
  ])("has no cost: %s", (_, over) => expect(ingredientCost(row(over))).toBeNull());
});

describe("ingredientsTotal", () => {
  it("adds the rows, skips blank ones, and rounds to agorot", () => {
    expect(ingredientsTotal([row(), row({ price: "14", pack: "200", packUnit: "g", used: "300" }), newIngredient([])])).toBe("25");
    expect(ingredientsTotal([row({ price: "10", pack: "3", used: "1", usedUnit: "kg" })])).toBe("3.33");
  });
  it("0 rows, blank rows, or one row without a cost: no total", () => {
    expect(ingredientsTotal([])).toBeNull();
    expect(ingredientsTotal([newIngredient([])])).toBeNull();
    expect(ingredientsTotal([row(), row({ price: "" })])).toBeNull();
  });
  it("a typo stays a plain number, never ∞ or 1e+", () => {
    expect(ingredientsTotal([row({ price: "9".repeat(300), pack: "0.0001" })])).toMatch(/^\d+$/);
  });
});

describe("units and rows", () => {
  it("the amount is in the same kind of unit as the package", () => {
    expect(unitsLike("kg")).toEqual(["kg", "g"]);
    expect(withPackUnit(row(), "l").usedUnit).toBe("ml");
    expect(withPackUnit(row({ usedUnit: "kg" }), "g").usedUnit).toBe("kg");
  });
  it("a new row gets its own id and the units of the row before", () => {
    const next = newIngredient([row({ id: 7, packUnit: "l", usedUnit: "ml" })]);
    expect([next.id, next.packUnit, next.usedUnit, isBlank(next)]).toEqual([8, "l", "ml", true]);
  });
  it("a kept row that is broken is dropped, and units that don't fit are fixed", () => {
    expect(readIngredient({ ...row(), packUnit: "pound" })).toBeNull();
    expect(readIngredient({ ...row(), price: 8 })).toBeNull();
    expect(readIngredient(null)).toBeNull();
    expect(readIngredient({ ...row(), usedUnit: "ml" })?.usedUnit).toBe("g");
  });
});
