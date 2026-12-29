// The owner's percent discount from a quantity (27/12/2026): none, one step
// and several, open and closed, what is refused before a request, and removal.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

vi.mock("@/lib/api", () => ({ default: { put: vi.fn(), delete: vi.fn() } }));
import api from "@/lib/api";
import he from "@/messages/he.json";
import ProductDiscountField from "@/components/dashboard/ProductDiscountField";
import ProductPrice from "@/components/ProductPrice";
import { discountChoice, pickDiscount } from "./helpers/discount-choice";

const t = he.settings.products.multi_buy;
const STEPS = [{ min_qty: 5, percent: 10 }, { min_qty: 10, percent: 15 }];
const ROUTE = "/producers/me/products/p1/quantity-discounts";
const product = (over = {}) => ({ id: "p1", price_min: 40, price_max: null, price_unit: "unit", variants: [], sale: null, ...over });
const wrap = (node) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{node}</NextIntlClientProvider>);
const field = (over, onSaved = () => {}) => wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product(over)} onSaved={onSaved} />);
const type = (id, values) => screen.getAllByTestId(id).forEach((input, i) => fireEvent.change(input, { target: { value: values[i] } }));

beforeEach(() => vi.clearAllMocks());

describe("percent off from a quantity", () => {
  it("«ביטול» closes the form", () => {
    field();
    pickDiscount("percent");
    expect(screen.getAllByTestId("product-percent-row")).toHaveLength(1);
    expect(screen.queryByTestId("product-percent-drop")).toBeNull();
    fireEvent.click(screen.getByTestId("product-percent-cancel"));
    expect(screen.getByTestId("product-discount-open")).toBeTruthy();
  });

  describe("options with prices of their own", () => {
    const variants = [{ id: "a", name: "קטנה", price_agorot: 2000 }, { id: "b", name: "גדולה", price_agorot: null }];
    const plain = (el) => el.textContent.replace(/[\u200e\u200f\u2066-\u2069]/g, "").replace(/\u00a0/g, " ");

    it("the set is closed, and the percent shows each option's price after it", async () => {
      field({ variants });
      pickDiscount("percent");
      expect(discountChoice("sale")).toBeEnabled();
      expect(discountChoice("set")).toBeDisabled();
      expect(screen.getAllByText(he.settings.products.discount.one_price)).toHaveLength(1);
      const lines = within(screen.getByTestId("discount-sizes")).getAllByRole("listitem").map(plain);
      expect(lines).toEqual(["קטנה: 18 ₪ במקום 20 ₪", "גדולה: 36 ₪ במקום 40 ₪"]);
      expect(screen.getByTestId("discount-no-cost")).toBeTruthy(); // neither option has a cost
      expect(screen.queryByTestId("option-left")).toBeNull();
      type("product-percent-value", [""]);
      await waitFor(() => expect(screen.queryByTestId("discount-sizes")).toBeNull());
    });

    it("flavours at the product's price: a sale price that is not lower says nothing", async () => {
      const flavour = { ...variants[0], price_agorot: null, cost_agorot: 1500 };
      wrap(<ProductDiscountField cost={null} onAddCost={() => {}} onSaved={() => {}} product={product({ price_min: "40", price_max: "40", variants: [flavour] })} />);
      pickDiscount("sale");
      type("product-sale-price-input", ["50"]);
      await new Promise((done) => setTimeout(done, 700)); // past the wait for a finished number
      expect(screen.queryByTestId("option-left")).toBeNull();
      type("product-sale-price-input", ["30"]);
      expect((await screen.findByTestId("option-left", {}, { timeout: 2000 })).textContent.replace(/\s/g, " ")).toContain("15 ₪");
    });

    it("an option with a cost shows what is earned on it, or the loss; the product's own cost is never used", () => {
      wrap(<ProductDiscountField cost={900} onAddCost={() => {}} onSaved={() => {}}
        product={product({ variants: [{ ...variants[0], cost_agorot: 900 }, { ...variants[1], cost_agorot: 3700 }] })} />);
      pickDiscount("percent");
      const lines = within(screen.getByTestId("discount-sizes")).getAllByRole("listitem").map(plain);
      expect(lines[0]).toContain("הרווח שלכם אחרי העלות: 9 ₪"); // 20 ₪ less 10%, less 9 ₪
      expect(lines[1]).toContain("אתם מפסידים 1 ₪"); // 36 ₪ less 37 ₪
      expect(screen.queryByTestId("discount-no-cost")).toBeNull();
      expect(screen.queryByTestId("discount-left")).toBeNull();
    });

    it("sold by weight: only the sale is open", () => {
      field({ price_unit: "kg", variants });
      fireEvent.click(screen.getByTestId("product-discount-open"));
      expect(discountChoice("sale")).toBeEnabled();
      expect(discountChoice("set")).toBeDisabled();
      expect(discountChoice("percent")).toBeDisabled();
    });
  });

  it("two steps are saved lowest first", async () => {
    const onSaved = vi.fn();
    api.put.mockResolvedValue({ data: { id: "p1" } });
    field({}, onSaved);
    pickDiscount("percent");
    fireEvent.click(screen.getByTestId("product-percent-add"));
    type("product-percent-qty", ["5", "10"]);
    type("product-percent-value", ["10", "15"]);
    fireEvent.click(screen.getByTestId("product-percent-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ id: "p1" }));
    expect(api.put).toHaveBeenCalledWith(ROUTE, { steps: STEPS });
  });

  it("taking off the wrong step clears its error", () => {
    field();
    pickDiscount("percent");
    fireEvent.click(screen.getByTestId("product-percent-add"));
    type("product-percent-value", ["10", ""]);
    fireEvent.click(screen.getByTestId("product-percent-save"));
    expect(screen.getByText(t.percent_invalid)).toBeTruthy();
    fireEvent.click(screen.getAllByTestId("product-percent-drop")[1]);
    expect(screen.queryByText(t.percent_invalid)).toBeNull();
  });

  it("three steps at most, and a step can be taken off", () => {
    field();
    pickDiscount("percent");
    fireEvent.click(screen.getByTestId("product-percent-add"));
    fireEvent.click(screen.getByTestId("product-percent-add"));
    expect(screen.queryByTestId("product-percent-add")).toBeNull();
    const drops = screen.getAllByTestId("product-percent-drop");
    expect(drops[1].innerHTML).toContain("<svg"); // an icon to see, not only a name
    fireEvent.click(drops[1]);
    expect(screen.getAllByTestId("product-percent-row")).toHaveLength(2);
  });

  it.each([
    [["1", "10"], ["10", "15"], "percent_invalid"],
    [["5", "10"], ["10", ""], "percent_invalid"],
    [["5", "10"], ["10", "91"], "percent_invalid"],
    [["5", "10"], ["10.5", "15"], "percent_invalid"],
    [["5", "10"], ["5", "15"], "percent_rising"],
    [["5", "10"], ["10", "10"], "percent_rising"],
  ])("%j then %j: nothing is sent", (first, second, key) => {
    field();
    pickDiscount("percent");
    fireEvent.click(screen.getByTestId("product-percent-add"));
    type("product-percent-qty", [first[0], second[0]]);
    type("product-percent-value", [first[1], second[1]]);
    fireEvent.click(screen.getByTestId("product-percent-save"));
    expect(screen.getByText(t[key])).toBeTruthy();
    const wrong = screen.getAllByTestId("product-percent-qty").map((el) => el.getAttribute("aria-invalid") === "true");
    expect(wrong).toEqual(first[0] === "1" ? [true, false] : [false, true]);
    expect(api.put).not.toHaveBeenCalled();
  });

  it.each([
    [{ response: { status: 409, data: { detail: "אי אפשר למוצר הזה" } } }, "אי אפשר למוצר הזה"],
    [new Error("network"), t.save_failed],
  ])("a refusal keeps the form and says why", async (err, message) => {
    api.put.mockRejectedValue(err);
    field();
    pickDiscount("percent");
    fireEvent.click(screen.getByTestId("product-percent-save"));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByTestId("product-percent-form")).toBeTruthy();
  });

  it("set: a line for each step, and removal", async () => {
    const onSaved = vi.fn();
    api.delete.mockResolvedValue({ data: { id: "p1" } });
    field({ set_qty_discounts: STEPS, qty_discounts: STEPS }, onSaved);
    expect(screen.getByText("10% הנחה על 5 יחידות ומעלה")).toBeTruthy();
    expect(screen.getByText("15% הנחה על 10 יחידות ומעלה")).toBeTruthy();
    expect(screen.queryByTestId("product-percent-paused")).toBeNull();
    fireEvent.click(screen.getByTestId("product-percent-remove"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.delete).toHaveBeenCalledWith(ROUTE);
  });

  it.each([[{ sale: { price_agorot: 3500, regular_agorot: 4000, ends_at: "2099-01-03T21:59:00Z" } }, "paused"], [{}, "percent_stale"]])("set but not applied: says why (%j)", (over, key) => {
    field({ set_qty_discounts: STEPS, qty_discounts: null, ...over });
    expect(screen.getByTestId("product-percent-paused").textContent).toBe(t[key]);
  });

  it("the page: a line for each step under the price, none without", () => {
    const { unmount } = wrap(<ProductPrice product={product({ qty_discounts: STEPS })} />);
    expect(screen.getAllByTestId("product-price-qty-discount").map((el) => el.textContent.trim())).toEqual(["10% הנחה על 5 יחידות ומעלה", "15% הנחה על 10 יחידות ומעלה"]);
    unmount();
    wrap(<ProductPrice product={product()} />);
    expect(screen.queryByTestId("product-price-qty-discount")).toBeNull();
  });
});
