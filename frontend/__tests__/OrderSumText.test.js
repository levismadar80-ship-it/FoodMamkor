/** One way to write an order's sum outside a message (MEH-4467): the text the calendar and the dish prices glued by hand before. */
import { describe, it, expect } from "vitest";
import { orderSumText } from "@/lib/product-orders";

describe("orderSumText", () => {
  it.each([[1200, "12 ₪"], [1250, "12.50 ₪"], [0, "0 ₪"]])("%i agorot reads %s", (agorot, text) => {
    expect(orderSumText(agorot)).toBe(text.replace(" ", "\u00A0"));
  });
});
