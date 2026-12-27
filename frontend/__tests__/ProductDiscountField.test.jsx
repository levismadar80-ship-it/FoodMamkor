// One place for a discount on a product (27/12/2026): nothing set, one set, a
// sale over a set deal; closed and open; and what is left for the business.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

vi.mock("@/lib/api", () => ({ default: { put: vi.fn(), delete: vi.fn() } }));
import he from "@/messages/he.json";
import ProductDiscountField from "@/components/dashboard/ProductDiscountField";
import { unitCostAgorot } from "@/components/dashboard/ProductCostFields";
import { leftAfterDiscount } from "@/lib/discount-margin";

const t = he.settings.products.discount;
const SALE = { price_agorot: 2200, regular_agorot: 3000, ends_at: "2099-01-03T21:59:00Z" };
const DEAL = { multi_buy_qty: 3, multi_buy_price_agorot: 7500, multi_buy: null };
const product = (over = {}) => ({ id: "p1", price_min: 30, price_max: null, price_unit: "unit", variants: [], sale: null, sale_opens_at: null, ...over });
const field = (over = {}, cost = 1300, onAddCost = vi.fn()) => render(
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    <ProductDiscountField product={product(over)} cost={cost} onAddCost={onAddCost} onSaved={vi.fn()} />
  </NextIntlClientProvider>,
);
const open = () => fireEvent.click(screen.getByTestId("product-discount-open"));
// The accessible name of a choice is its label and then its hint.
const choice = (label) => screen.getByRole("radio", { name: (name) => name.startsWith(label) });
const pick = (label) => {
  open();
  fireEvent.click(choice(label));
};
const type = (id, value) => fireEvent.change(screen.getByTestId(id), { target: { value } });
const text = (id) => screen.getByTestId(id).textContent.replaceAll("\u00A0", " ");

describe("one way to add a discount", () => {
  it("closed: one button and no choice", () => {
    field();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("open: three choices, no form until one is picked; «ביטול» closes", () => {
    field();
    open();
    expect(screen.getAllByRole("radio")).toHaveLength(3);
    expect(screen.queryByTestId("product-sale-form")).toBeNull();
    fireEvent.click(screen.getByTestId("product-discount-cancel"));
    expect(screen.getByTestId("product-discount-open")).toBeInTheDocument();
  });

  it("another choice swaps the form", () => {
    field();
    pick(t.sale_label);
    expect(screen.getByTestId("product-sale-form")).toBeInTheDocument();
    fireEvent.click(choice(t.percent_label));
    expect(screen.queryByTestId("product-sale-form")).toBeNull();
    expect(screen.getByTestId("product-percent-form")).toBeInTheDocument();
  });

  it.each(["kg", "100g"])("sold by %s: the quantity choices are closed and say why", (price_unit) => {
    field({ price_unit });
    open();
    expect(choice(t.set_label)).toBeDisabled();
    expect(choice(t.percent_label)).toBeDisabled();
    expect(choice(t.sale_label)).toBeEnabled();
    expect(screen.getAllByText(t.weighed)).toHaveLength(2);
  });

  it.each([["a sale", { sale: SALE }], ["a deal", DEAL], ["both", { ...DEAL, sale: SALE }]])("with %s set there is no second one to add", (_, over) => {
    field(over);
    expect(screen.queryByTestId("product-discount-open")).toBeNull();
    expect(Boolean(screen.queryByTestId("product-sale-running"))).toBe("sale" in over);
    expect(Boolean(screen.queryByTestId("product-multi-buy-set"))).toBe("multi_buy_qty" in over);
  });
});

describe("what is left for the business", () => {
  it("a sale: per unit, next to what is left today", () => {
    field();
    pick(t.sale_label);
    expect(screen.queryByTestId("discount-left")).toBeNull(); // no price yet
    type("product-sale-price-input", "25");
    expect(text("discount-left")).toBe("נשאר לכם מכל יחידה, אחרי העלות: 12 ₪, במקום 17 ₪");
  });

  it("3 for a price: counted for one unit", () => {
    field();
    pick(t.set_label);
    type("product-multi-buy-price-input", "75");
    expect(text("discount-left")).toContain("12 ₪, במקום 17 ₪");
  });

  it("percent: the deepest step counts", () => {
    field();
    pick(t.percent_label);
    fireEvent.click(screen.getByTestId("product-percent-add"));
    fireEvent.change(screen.getAllByTestId("product-percent-value")[1], { target: { value: "20" } });
    expect(text("discount-left")).toContain("בהנחה של 20% נשאר לכם מכל יחידה, אחרי העלות: 11 ₪");
  });

  it.each(["10", "13"])("a price of %s warns, and the save stays open", (price) => {
    field();
    pick(t.sale_label);
    type("product-sale-price-input", price);
    expect(text("discount-loss")).toBe(price === "13" ? t.nothing_left : "במחיר הזה אתם מפסידים 3 ₪ על כל יחידה");
    expect(screen.getByTestId("product-sale-save")).toBeEnabled();
  });

  it("no cost: says what is missing and leads to the field", () => {
    const onAddCost = vi.fn();
    field({}, null, onAddCost);
    pick(t.sale_label);
    fireEvent.click(screen.getByTestId("discount-add-cost"));
    expect(onAddCost).toHaveBeenCalled();
  });

  it("a price that is not lower shows nothing", () => {
    expect(leftAfterDiscount(3000, 3000, 1300)).toBeNull();
    expect(leftAfterDiscount(3000, NaN, 1300)).toBeNull();
  });

  it.each([[{}, null], [{ cost_materials: "10" }, 1000], [{ cost_materials: "10", cost_labour: "3" }, 1300], [{ cost_materials: "abc" }, null], [{ cost_labour: "0" }, 0]])("the cost typed in the form: %j", (form, agorot) => {
    expect(unitCostAgorot(form)).toBe(agorot);
  });
});
