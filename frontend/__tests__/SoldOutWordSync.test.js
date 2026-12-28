// Reads the message files as data: nothing renders both screens in one test.
// MEH-4503: the owner's switch says «אזל כרגע» and stays on until she turns it
// back (no nightly reset), but the buyer's row said «אזל להיום» — a promise
// that it would be back tomorrow, three weeks running. One state, one word.
import { describe, expect, it } from "vitest";
import he from "../messages/he.json";
import en from "../messages/en.json";

describe("sold-out word (MEH-4503)", () => {
  it.each([["he", he], ["en", en]])("%s: the buyer sees the owner's word", (_lang, m) => {
    const owner = m.dashboard.producer.orders.products.sold_out;
    expect(owner).toBeTruthy();
    expect(m.producer.detail.order_cart.sold_out).toBe(owner);
    expect(m.restock.sold_out).toBe(owner);
  });
});
