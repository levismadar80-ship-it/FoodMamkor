// One place for a discount on a product (27/12/2026): nothing set, one set, a
// sale over a set deal; closed and open; and what is left for the business.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

vi.mock("@/lib/api", () => ({ default: { put: vi.fn(), delete: vi.fn() } }));
import api from "@/lib/api";
import he from "@/messages/he.json";
import ProductDiscountField, { isPriceEdited } from "@/components/dashboard/ProductDiscountField";
import { unitCostAgorot } from "@/components/dashboard/ProductCostFields";
import { afterPercent, leftAfterDiscount } from "@/lib/discount-margin";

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
const text = async (id) => (await screen.findByTestId(id)).textContent.replaceAll("\u00A0", " ");

beforeEach(() => vi.clearAllMocks());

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

describe("moving through it", () => {
  it("focus: the first open choice, then back to the heading", () => {
    field({ sale_opens_at: "2099-01-10T08:00:00Z" });
    open();
    expect(choice(t.sale_label)).toBeDisabled();
    expect(choice(t.set_label)).toHaveFocus();
    fireEvent.click(screen.getByTestId("product-discount-cancel"));
    expect(screen.getByText(t.heading)).toHaveFocus();
  });

  it("nothing can be picked (weighed, before the 30 days): the reasons, no button", () => {
    field({ price_unit: "kg", sale_opens_at: "2099-01-10T08:00:00Z" });
    expect(screen.queryByTestId("product-discount-open")).toBeNull();
    expect(screen.getByText(t.weighed)).toBeInTheDocument();
    expect(screen.getByText(/10\.1/)).toBeInTheDocument();
  });

  it("while a save is on its way nothing else can be picked, saved or cancelled", async () => {
    let done;
    api.put.mockReturnValue(new Promise((resolve) => { done = resolve; }));
    field();
    pick(t.sale_label);
    type("product-sale-price-input", "25");
    fireEvent.click(screen.getByTestId("product-sale-save"));
    await waitFor(() => expect(choice(t.percent_label)).toBeDisabled());
    expect(screen.getByTestId("product-sale-cancel")).toBeDisabled();
    await act(async () => done({ data: product() }));
    expect(screen.getByTestId("product-discount-open")).toBeInTheDocument();
  });

  it("a sale that ended on an open page leaves the kept deal «paused», not «changed»", () => {
    field({ ...DEAL, sale: { ...SALE, ends_at: "2020-01-01T00:00:00Z" } });
    expect(screen.getByTestId("product-multi-buy-paused").textContent).toBe(he.settings.products.multi_buy.paused);
  });

  it.each([
    [{ price_min: "30", price_max: "", price_unit: "unit" }, false],
    [{ price_min: "40", price_max: "", price_unit: "unit" }, true],
    [{ price_min: "", price_max: "", price_unit: "unit" }, true],
    [{ price_min: "30", price_max: "35", price_unit: "unit" }, true],
    [{ price_min: "30", price_max: "", price_unit: "kg" }, true],
  ])("the form's price against the saved «30.00»: %j", (form, edited) => {
    expect(isPriceEdited(form, product({ price_min: "30.00" }))).toBe(edited);
  });
});

describe("what is left for the business", () => {
  it("a sale: per unit, next to what is left today", async () => {
    field();
    pick(t.sale_label);
    expect(screen.queryByTestId("discount-left")).toBeNull(); // no price yet
    type("product-sale-price-input", "25");
    expect(await text("discount-left")).toBe("נשאר לכם 12 ₪ מכל יחידה אחרי העלות, לעומת 17 ₪ במחיר הרגיל");
  });

  it("3 for a price: counted for one unit", async () => {
    field();
    pick(t.set_label);
    type("product-multi-buy-price-input", "75");
    expect(await text("discount-left")).toContain("נשאר לכם 12 ₪");
  });

  it("percent: the deepest step counts", async () => {
    field();
    pick(t.percent_label);
    fireEvent.click(screen.getByTestId("product-percent-add"));
    // The deeper one is typed first: the depth counts, not the row.
    ["20", "15"].forEach((value, i) => fireEvent.change(screen.getAllByTestId("product-percent-value")[i], { target: { value } }));
    expect(await text("discount-left")).toContain("בהנחה של 20% נשאר לכם 11 ₪");
  });

  it.each(["10", "13"])("a price of %s warns, and still saves", async (price) => {
    field();
    pick(t.sale_label);
    type("product-sale-price-input", price);
    expect(await text("discount-loss")).toBe(price === "13" ? t.nothing_left : "במחיר הזה אתם מפסידים 3 ₪ על כל יחידה");
    api.put.mockResolvedValue({ data: product() });
    fireEvent.click(screen.getByTestId("product-sale-save"));
    // A third of the price is also asked about (MEH-4821).
    if (price === "10") fireEvent.click(await screen.findByTestId("price-jump-yes"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
  });

  it("no cost: says what is missing and leads to the field", () => {
    const onAddCost = vi.fn();
    field({}, null, onAddCost);
    pick(t.sale_label);
    fireEvent.click(screen.getByTestId("discount-add-cost"));
    expect(onAddCost).toHaveBeenCalled();
  });

  it("a loss of part of an agora is a loss, and a percent is rounded as the server does", () => {
    expect(leftAfterDiscount(1500, 2999 / 3, 1000)).toEqual({ left: -1, before: 500 });
    expect(afterPercent(999, 15)).toBe(850);
  });

  it("a price that is not lower shows nothing", () => {
    expect(leftAfterDiscount(3000, 3000, 1300)).toBeNull();
    expect(leftAfterDiscount(3000, NaN, 1300)).toBeNull();
  });

  it.each([[{}, null], [{ cost_materials: "10" }, 1000], [{ cost_materials: "10", cost_labour: "3" }, 1300], [{ cost_materials: "abc" }, null], [{ cost_labour: "0" }, 0]])("the cost typed in the form: %j", (form, agorot) => {
    expect(unitCostAgorot(form)).toBe(agorot);
  });
});
