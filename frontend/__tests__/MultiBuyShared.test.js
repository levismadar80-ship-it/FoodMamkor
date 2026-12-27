// «3 ב-100»: the order bar and the server read one list of cases
// (tests/test_product_multi_buy.py reads the same file).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { multiBuySavingAgorot, pickedTotalAgorot } from "@/lib/order-cart";

const { cases } = JSON.parse(readFileSync(resolve(__dirname, "../../tests/fixtures/multi_buy_cases.json"), "utf8"));

/** A line priced above the product's unit is the same product with an add-on. */
function build({ unit, deal, steps, sizes = {}, lines }) {
  const priceOf = (size) => (size ? (sizes[size] ?? unit) : unit);
  const extras = new Set(lines.map((l) => l.unit - priceOf(l.size)).filter((extra) => extra > 0));
  const options = [...extras].map((extra) => ({ id: `extra${extra}`, name: `extra ${extra}`, price_agorot: extra, in_stock: true }));
  const product = {
    id: "p1",
    in_stock: true,
    price_min_agorot: unit,
    price_max_agorot: unit,
    multi_buy: deal,
    qty_discounts: steps ?? null,
    variants: Object.keys(sizes).map((size) => ({ id: size, name: size, price_agorot: priceOf(size), in_stock: true })),
    option_groups: options.length ? [{ id: "g", name: "g", min_select: 0, max_select: 1, options }] : [],
  };
  // Same-price lines share one cart key, so they become one pick of their sum.
  const picks = {};
  for (const line of lines) {
    const extra = line.unit - priceOf(line.size);
    const key = line.size || extra ? `p1~${line.size ?? ""}${extra ? `~extra${extra}` : ""}` : "p1";
    picks[key] = (picks[key] ?? 0) + line.qty;
  }
  return { picks, products: [product] };
}

describe("the saving of a quantity deal", () => {
  it.each(cases.map((c) => [c.name, c]))("%s", (_name, c) => {
    const { picks, products } = build(c);
    const before = c.lines.reduce((sum, l) => sum + l.unit * l.qty, 0);
    expect(multiBuySavingAgorot(picks, products)).toBe(c.saving);
    expect(pickedTotalAgorot(picks, products)).toBe(before - c.saving);
  });
});
