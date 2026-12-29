import { NextIntlClientProvider } from "next-intl";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import ProductVariantsBlock from "@/components/public/ProductVariantsBlock";
import he from "@/messages/he.json";

const show = (product, orderable) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <ProductVariantsBlock product={{ id: "p", name: "שמן זית", ...product }} orderable={orderable} onChange={() => {}} />
    </NextIntlClientProvider>,
  );
const size = (id, name, price_agorot) => ({ id, name, price_agorot, in_stock: true });
const each = () => screen.queryAllByTestId("product-variant-unit-price").map((el) => el.textContent.replace(/\s/g, " "));

describe("the price per liter, kilo or piece of each size (MEH-4467)", () => {
  it("many sizes: one scale", () => {
    show({ variants: [size("a", "פח 5 ליטר", 26000), size("b", "פח 1 ליטר", 6500)] });
    expect(each()).toEqual(["52 ₪ לליטר", "65 ₪ לליטר"]);
  });
  it("small bottles: per 100 ml", () => {
    show({ variants: [size("a", '250 מ"ל', 2500), size("b", '500 מ"ל', 4000)] });
    expect(each()).toEqual(["10 ₪ ל-100 מ״ל", "8 ₪ ל-100 מ״ל"]);
  });
  it("a size with no amount in its name has no second line", () => {
    show({ variants: [size("a", "מארז 6 יחידות", 5000), size("b", "מארז 8 יחידות", 6000), size("c", "מגש גדול", 9000)] });
    expect(each()).toEqual(["8.33 ₪ ליחידה", "7.50 ₪ ליחידה"]);
  });
  it("follows the order menu's price, the one that is charged", () => {
    const variants = [size("a", "1 ליטר", 6500), size("b", "2 ליטר", 12000)];
    show({ variants }, { id: "p", in_stock: true, variants: [size("a", "1 ליטר", 6000), size("b", "2 ליטר", 10000)] });
    expect(each()).toEqual(["60 ₪ לליטר", "50 ₪ לליטר"]);
  });
  it("flavours, or a product already priced by weight: nothing", () => {
    show({ variants: [size("a", "תות", 1000), size("b", "וניל", 1000)] });
    expect(each()).toEqual([]);
    show({ price_unit: "kg", variants: [size("a", "1 קילו", 1000), size("b", "2 קילו", 1000)] });
    expect(each()).toEqual([]);
  });
});
