// Products by price: the browser and the server compare by one list of cases
// (tests/test_product_price_order.py reads the same file).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { arrangeByPrice, comparePrice, offersPriceFilter, priceCeilings } from "@/lib/product-price-order";

const { cases } = JSON.parse(readFileSync(resolve(__dirname, "../../tests/fixtures/product_compare_price_cases.json"), "utf8"));
const NOW = new Date("2026-12-30T12:00:00Z");
const agorot = (shekels) => (shekels === null ? null : Math.round(shekels * 100));

const build = ({ price_min, price_max = null, price_unit = null, sizes = [], sale }) => ({
  price_min, price_max, price_unit,
  variants: sizes.map((size, i) => ({ id: String(i), name: String(i), price_agorot: agorot(size.price), in_stock: size.in_stock })),
  sale: sale === undefined ? null : { price_agorot: agorot(sale), regular_agorot: agorot(price_min), ends_at: "2027-01-02T00:00:00Z" },
});
const priced = (...prices) => prices.map((price_min, i) => ({ id: i, price_min }));
const pricesOf = (rows) => rows.map((p) => p.price_min);

describe("comparePrice", () => {
  it.each(cases.map((c) => [c.name, c]))("%s", (_name, testCase) => {
    expect(comparePrice(build(testCase), NOW)).toBe(testCase.want);
  });

  it("a sale that ended no longer counts", () => {
    const ended = { price_min: 100, sale: { price_agorot: 8000, regular_agorot: 10000, ends_at: "2026-12-29T00:00:00Z" } };
    expect(comparePrice(ended, NOW)).toBe(10000);
  });
});

describe("arrangeByPrice", () => {
  const list = priced(80, null, 40, 120);

  it("both directions keep a product with no price last", () => {
    expect(pricesOf(arrangeByPrice(list, { sort: "price_asc", upTo: null }, NOW))).toEqual([40, 80, 120, null]);
    expect(pricesOf(arrangeByPrice(list, { sort: "price_desc", upTo: null }, NOW))).toEqual([120, 80, 40, null]);
  });

  it("a ceiling alone keeps the shop's order", () => {
    expect(pricesOf(arrangeByPrice(list, { sort: "default", upTo: 80 }, NOW))).toEqual([80, 40]);
  });

  it("equal prices keep the shop's order", () => {
    const same = priced(50, 30, 50, 30);
    expect(arrangeByPrice(same, { sort: "price_desc", upTo: null }, NOW).map((p) => p.id)).toEqual([0, 2, 1, 3]);
  });
});

describe("what a shop is offered", () => {
  it("only ceilings that change the list, each another number of products", () => {
    expect(priceCeilings(priced(35, 45, 85), NOW)).toEqual([50]);
    expect(priceCeilings(priced(20, 40, 90, 150, 900), NOW)).toEqual([30, 50, 100, 200]);
    expect(priceCeilings(priced(null, null), NOW)).toEqual([]);
  });

  it("from 12 products, with prices that differ", () => {
    const twelve = Array.from({ length: 12 }, (_, i) => i + 10);
    expect(offersPriceFilter(priced(...twelve), NOW)).toBe(true);
    expect(offersPriceFilter(priced(...twelve.slice(1)), NOW)).toBe(false);
    expect(offersPriceFilter(priced(...twelve.map(() => 40)), NOW)).toBe(false);
    expect(offersPriceFilter(priced(...twelve.map(() => null)), NOW)).toBe(false);
  });
});
