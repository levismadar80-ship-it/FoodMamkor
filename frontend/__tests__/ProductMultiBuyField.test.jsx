// «3 ב-100» (26/12): on the page, in the order totals and in the owner's editor.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/lib/api", () => ({ default: { put: vi.fn(), delete: vi.fn() } }));

vi.mock("@/lib/offer-undo", () => ({ offerUndo: vi.fn() }));

import api from "@/lib/api";
import { offerUndo } from "@/lib/offer-undo";
import ProductPrice from "@/components/ProductPrice";
import ProductDiscountField from "@/components/dashboard/ProductDiscountField";
import { OrderTotals } from "@/components/public/OrderSheetSummary";

const ID = "0a000000-0000-4000-8000-00000000000a";
const t = he.settings.products.multi_buy;
const product = (over = {}) => ({
  id: ID, price_min: 40, price_max: null, price_unit: "unit", variants: [], sale: null,
  multi_buy_qty: null, multi_buy_price_agorot: null, ...over,
});
// What the owner stored, and what the server applies (ProductOut.multi_buy).
const DEAL = { multi_buy_qty: 3, multi_buy_price_agorot: 10000, multi_buy: { qty: 3, price_agorot: 10000 } };
const wrap = (node) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{node}</NextIntlClientProvider>);
const text = (el) => el.textContent.replaceAll("\u00A0", " ");

/** «להוסיף הנחה», then one of the choices. */
const pick = (kind) => {
  fireEvent.click(screen.getByTestId("product-discount-open"));
  fireEvent.click(document.getElementById(`discount-${ID}-${kind}`));
};

beforeEach(() => {
  api.put.mockReset();
  api.delete.mockReset();
});

describe("ProductPrice with a quantity deal", () => {
  it("shows the deal after the price", () => {
    wrap(<ProductPrice product={product({ multi_buy: { qty: 3, price_agorot: 10000 } })} />);
    expect(text(screen.getByTestId("product-price-multi-buy"))).toBe("3 ב-100 ₪");
  });

  it("shows nothing without one", () => {
    wrap(<ProductPrice product={product()} />);
    expect(screen.queryByTestId("product-price-multi-buy")).toBeNull();
  });
});

describe("OrderTotals with a quantity deal", () => {
  const QUOTE = { subtotal_agorot: 10000, delivery_fee_agorot: 3000, total_agorot: 13000, has_estimate: false, deal_saving_agorot: 2000 };

  it("a delivery: products before the deal, the saving, then the total", () => {
    wrap(<OrderTotals quote={QUOTE} delivery />);
    expect(text(screen.getByTestId("order-sheet-subtotal"))).toBe("120 ₪");
    expect(text(screen.getByTestId("order-total-deal-saving"))).toBe("−20 ₪");
    expect(text(screen.getByTestId("order-sheet-total"))).toBe("130 ₪");
  });

  it("no saving, no row", () => {
    wrap(<OrderTotals quote={{ ...QUOTE, deal_saving_agorot: 0 }} delivery={false} />);
    expect(screen.queryByTestId("order-total-deal-saving")).toBeNull();
  });
});

describe("the owner's quantity deal", () => {
  it("sends the quantity and the price in agorot", async () => {
    const saved = product(DEAL);
    api.put.mockResolvedValue({ data: saved });
    const onSaved = vi.fn();
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product()} onSaved={onSaved} />);
    pick("set");
    expect(screen.getByTestId("product-multi-buy-qty-input").value).toBe("3");
    fireEvent.change(screen.getByTestId("product-multi-buy-price-input"), { target: { value: "100" } });
    fireEvent.click(screen.getByTestId("product-multi-buy-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    expect(api.put).toHaveBeenCalledWith(`/producers/me/products/${ID}/multi-buy`, { qty: 3, price_agorot: 10000 });
  });

  it.each([["1", "100", "qty_invalid"], ["21", "100", "qty_invalid"], ["2.5", "100", "qty_invalid"], ["3", "", "invalid"], ["3", "abc", "invalid"]])("qty «%s», price «%s»: nothing is sent", (qty, price, key) => {
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product()} onSaved={() => {}} />);
    pick("set");
    fireEvent.change(screen.getByTestId("product-multi-buy-qty-input"), { target: { value: qty } });
    fireEvent.change(screen.getByTestId("product-multi-buy-price-input"), { target: { value: price } });
    fireEvent.click(screen.getByTestId("product-multi-buy-save"));
    expect(screen.getByText(t[key])).toBeTruthy();
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("product-multi-buy-price-input"), { target: { value: "90" } });
    expect(screen.queryByText(he.settings.products.multi_buy[key])).toBeNull();
  });

  it.each([
    [409, "המחיר לכמות צריך להיות נמוך", "המחיר לכמות צריך להיות נמוך"],
    [500, "boom", t.save_failed],
  ])("a %s on save", async (status, detail, shown) => {
    api.put.mockRejectedValue({ response: { status, data: { detail } } });
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product()} onSaved={() => {}} />);
    pick("set");
    fireEvent.change(screen.getByTestId("product-multi-buy-price-input"), { target: { value: "130" } });
    fireEvent.click(screen.getByTestId("product-multi-buy-save"));
    expect(await screen.findByText(shown)).toBeTruthy();
  });

  it("«ביטול» closes the form", () => {
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product()} onSaved={() => {}} />);
    pick("set");
    fireEvent.click(screen.getByTestId("product-multi-buy-cancel"));
    expect(screen.queryByTestId("product-multi-buy-form")).toBeNull();
  });

  it("a set deal: the line, and «להסיר» removes it", async () => {
    const saved = product();
    api.delete.mockResolvedValue({ data: saved });
    const onSaved = vi.fn();
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product(DEAL)} onSaved={onSaved} />);
    expect(text(screen.getByTestId("product-multi-buy-set"))).toContain("3 ב-100 ₪");
    expect(screen.queryByTestId("product-multi-buy-paused")).toBeNull();
    fireEvent.click(screen.getByTestId("product-multi-buy-remove"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    expect(api.delete).toHaveBeenCalledWith(`/producers/me/products/${ID}/multi-buy`);
    // «ביטול» saves the same deal again.
    const { message, undo } = offerUndo.mock.calls[0][0];
    expect(message).toBe(t.removed);
    api.put.mockResolvedValue({ data: product(DEAL) });
    await undo();
    expect(api.put).toHaveBeenCalledWith(`/producers/me/products/${ID}/multi-buy`, { qty: 3, price_agorot: 10000 });
    expect(onSaved).toHaveBeenLastCalledWith(product(DEAL));
  });

  it("a failed removal says so", async () => {
    api.delete.mockRejectedValue(new Error("network"));
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product(DEAL)} onSaved={() => {}} />);
    fireEvent.click(screen.getByTestId("product-multi-buy-remove"));
    expect(await screen.findByText(t.remove_failed)).toBeTruthy();
  });

  it("during a sale the deal is kept and marked as not applying", () => {
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product({ ...DEAL, sale: { price_agorot: 3500, regular_agorot: 4000, ends_at: "2099-01-03T21:59:00Z" } })} onSaved={() => {}} />);
    expect(screen.getByTestId("product-multi-buy-paused").textContent).toBe(t.paused);
  });

  it("a stored deal the server no longer applies (the price dropped) says so", () => {
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product({ ...DEAL, price_min: 30, multi_buy: null })} onSaved={() => {}} />);
    expect(screen.getByTestId("product-multi-buy-paused").textContent).toBe(t.stale);
    expect(screen.getByTestId("product-multi-buy-remove")).toBeTruthy();
  });

  it.each([
    ["a price range", { price_max: 60 }],
    ["an option with no exact price", { price_max: 99, variants: [{ id: "a", name: "קטנה", price_agorot: 3000 }, { id: "b", name: "גדולה", price_agorot: null }] }],
    ["no price", { price_min: null }],
  ])("%s: only the line that says why", (_, over) => {
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={product(over)} onSaved={() => {}} />);
    expect(screen.getByTestId("product-discount-note").textContent).toBe(he.settings.products.discount.not_eligible);
    expect(screen.queryByTestId("product-discount-open")).toBeNull();
  });
});
