import { describe, expect, it } from "vitest";
import { nameUnitPrice, sizeAmount, sizeUnitPrices } from "@/lib/size-unit-price";

describe("sizeAmount: names owners really typed (live site, 28/12)", () => {
  it.each([
    ["פח 5 ליטר", "ml", 5000],
    ["כד זכוכית מהודר 1 ליטר", "ml", 1000],
    ["בקבוק חצי ליטר", "ml", 500],
    ["שלישית פח 1 ליטר במבצע", "ml", 3000],
    ["רביעית פח 1/4 ליטר במבצע", "ml", 1000],
    ["מארז 6 יחידות", "piece", 6],
    ["מארז 10 כדורים", "piece", 10],
    ['1.5 ק"ג', "g", 1500],
    ["500 גרם", "g", 500],
    ["1,000 גרם", "g", 1000],
    ["1,5 ליטר", "ml", 1500],
    ["500g", "g", 500],
    ['750 מ"ל', "ml", 750],
  ])("%s", (name, kind, amount) => expect(sizeAmount(name)).toEqual({ kind, amount }));

  it.each([
    "קופסה 6-8 יחידות",
    "שתי תבניות פס",
    "תבנית מרובעת בינונית",
    "מארז השדה (שמן זית 1/2 ליטר זיתים ודבש)",
    "כד זכוכית מהודר 1 ליטר שמן זית בלנד הבית",
    "1 ליטר ודבש 1 קילו",
    "0 גרם",
    "1/0 ליטר",
    "גדולה",
    "",
  ])("says nothing for «%s»", (name) => expect(sizeAmount(name)).toBeNull());
});

describe("sizeUnitPrices", () => {
  const size = (id, name, shekels) => ({ id, name, shekels });

  it("puts every liter size on one scale", () => {
    expect(sizeUnitPrices([size("a", "פח 5 ליטר", 260), size("b", "פח 2 ליטר", 120), size("c", "חצי ליטר", "40")])).toEqual({
      a: { shekels: 52, unit: "liter" },
      b: { shekels: 60, unit: "liter" },
      c: { shekels: 80, unit: "liter" },
    });
  });

  it("uses 100 grams when no size reaches a kilo", () => {
    expect(sizeUnitPrices([size("a", "250 גרם", 25), size("b", "500 גרם", 40)])).toEqual({
      a: { shekels: 10, unit: "100g" },
      b: { shekels: 8, unit: "100g" },
    });
  });

  it("rounds a piece to the agora", () => {
    expect(sizeUnitPrices([size("a", "מארז 6 יחידות", 50), size("b", "מארז 8 יחידות", 60)]).a).toEqual({ shekels: 8.33, unit: "unit" });
  });

  it("is empty with nothing to compare: one size, one amount twice, no price", () => {
    expect(sizeUnitPrices([size("a", "1 ליטר", 65)])).toEqual({});
    expect(sizeUnitPrices([size("a", "בקבוק חצי ליטר", 40), size("b", "כד חצי ליטר", 45)])).toEqual({});
    expect(sizeUnitPrices([size("a", "1 ליטר", 65), size("b", "2 ליטר", null)])).toEqual({});
    expect(sizeUnitPrices([size("a", "1 ליטר", 65), size("b", "1 קילו", 50)])).toEqual({});
  });

  it("a number that can be read two ways gives nothing", () => {
    expect(sizeAmount("1.000 גרם")).toBeNull();
    expect(sizeAmount("זוג 2 יחידות")).toBeNull();
  });
});

describe("nameUnitPrice: a product without sizes, read from its own name", () => {
  it.each([
    ["דבש הדרים 500 גרם", 45, 9, "100g"],
    ["שמן זית (750 מ״ל)", 60, 8, "100ml"],
    ["שמן זית כתית, 1 ליטר", 65, 65, "liter"],
    ["טחינה גולמית 1.5 ק״ג", 60, 40, "kg"],
    ["שמן זית חצי ליטר", 40, 8, "100ml"],
    ["Orange honey 250g", 25, 10, "100g"],
  ])("%s", (name, price, shekels, unit) => expect(nameUnitPrice(name, price)).toEqual({ shekels, unit }));

  it.each([
    "דבש הדרים",
    "500 גרם",
    "דבש 500 גרם וצנצנת",
    "מארז דבש 500 גרם",
    "שלישיית דבש 250 גרם",
    "שלישית דבש 250 גרם",
    "2 דבש 500 גרם",
    "דבש 2 x 500 גרם",
    "עוגה כ-500 גרם",
    "עוגה עד 500 גרם",
    "עוגה 300-500 גרם",
    "עוגה 300 - 500 גרם",
    "שישיה בירה 330 מ״ל",
    "שלישיה דבש 250 גרם",
    "שלושת הדבשים 250 גרם",
    "עשר עוגיות 30 גרם",
    "שבע צנצנות דבש 250 גרם",
    "זוג: דבש 500 גרם",
    "ליטר שמן ועוד חצי ליטר",
    "עוגה ~ 500 גרם",
    "Six honey 250g",
    "עוגיות 12 יחידות",
    "דבש 0 גרם",
    "דבש 1.000 גרם",
  ])("%s: no number", (name) => expect(nameUnitPrice(name, 50)).toBeNull());

  it("no price, no number", () => {
    expect(nameUnitPrice("דבש 500 גרם", null)).toBeNull();
    expect(nameUnitPrice("דבש 500 גרם", 0)).toBeNull();
  });
});
