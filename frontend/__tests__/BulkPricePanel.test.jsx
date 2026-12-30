// MEH-4467 — «שינוי מחיר לכמה מוצרים»: nothing is saved before the new prices
// were shown, and the save sends back what was shown.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import BulkPricePanel, { changeOf } from "@/components/dashboard/BulkPricePanel";

vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), put: vi.fn() } }));

const T = he.settings.products.bulk_price;
const BREAD = { id: "p1", name: "לחם", price_min: "27.00", variants: [] };
const CAKE = { id: "p2", name: "עוגה", price_min: "100.00", price_max: "150.00", variants: [{ id: "v", name: "גדולה", price_agorot: 18000, in_stock: true }] };
const ASK = { id: "p3", name: "מגש אירוח", price_min: null, variants: [] };
const step = (before, after, more = {}) => ({ name: null, up_to: false, before_agorot: before, after_agorot: after, ...more });
const row = (id, prices, more = {}) => ({ product_id: id, prices, problem: null, ends_sale: false, hides_deal: false, ...more });

function open(products = [BREAD, CAKE, ASK], onProductsChange = vi.fn()) {
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <BulkPricePanel products={products} onProductsChange={onProductsChange} />
    </NextIntlClientProvider>,
  );
  const link = screen.queryByTestId("bulk-price-open");
  if (link) fireEvent.click(link);
  return onProductsChange;
}
const box = (name) => within(screen.getAllByTestId("bulk-price-row").find((li) => li.textContent.startsWith(name))).getByRole("checkbox");
const type = (value) => fireEvent.change(screen.getByTestId("bulk-price-amount"), { target: { value } });
const press = (id) => fireEvent.click(screen.getByTestId(id));

beforeEach(() => vi.resetAllMocks());

describe("BulkPricePanel", () => {
  it("reads what was typed as the server takes it", () => {
    expect(changeOf("percent", "5")).toEqual({ percent: 5 });
    expect(changeOf("percent", "5%")).toEqual({ percent: 5 });
    for (const bad of ["", "0", "91", "2.5", "-5", "חמש"]) expect(changeOf("percent", bad)).toBeNull();
    expect(changeOf("amount", "1.99")).toEqual({ amount_agorot: 199 });
    expect(changeOf("amount", "2,50")).toEqual({ amount_agorot: 250 });
    for (const bad of ["", "0", "-3", "10001", "אבג"]) expect(changeOf("amount", bad)).toBeNull();
  });

  it("is not offered for fewer than two products", () => {
    open([BREAD]);
    expect(screen.queryByTestId("bulk-price")).toBeNull();
  });

  it("asks for a product and an amount before anything is sent", () => {
    open();
    press("bulk-price-show");
    expect(screen.getByText(T.pick_one)).toBeInTheDocument();
    expect(screen.getByText("צריך לכתוב מספר שלם, מ-1 עד 90")).toBeInTheDocument();
    expect(screen.getByTestId("bulk-price-amount")).toHaveFocus();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("a product with no price cannot be marked, and «כל המוצרים» leaves it out", () => {
    open();
    expect(box("מגש אירוח")).toBeDisabled();
    press("bulk-price-all");
    expect([box("לחם").checked, box("עוגה").checked, box("מגש אירוח").checked]).toEqual([true, true, false]);
    press("bulk-price-all");
    expect(box("לחם").checked).toBe(false);
  });

  it("shows every new price, saves what was shown and closes", async () => {
    const change = open();
    api.post.mockResolvedValue({ data: { seen: "abc", rows: [
      row("p1", [step(2700, 2970)], { ends_sale: true }),
      row("p2", [step(10000, 11000), step(15000, 16500, { up_to: true }), step(18000, 19800, { name: "גדולה" })]),
    ] } });
    press("bulk-price-all");
    type("10");
    press("bulk-price-show");
    const rows = await screen.findAllByTestId("bulk-price-preview-row");
    expect(api.post).toHaveBeenCalledWith("/producers/me/product-prices/preview", { product_ids: ["p1", "p2"], direction: "up", percent: 10 });
    expect(rows[0].textContent).toMatch(/29\.70.*היום.*27/);
    expect(rows[0].textContent).toContain(T.ends_sale);
    expect(rows[1].textContent).toMatch(/110–165.*היום.*100–150.*גדולה: .*198.*180/);
    expect(screen.getByText("אחרי השמירה ישתנה בחנות המחיר של שני מוצרים.")).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();

    api.put.mockResolvedValue({ data: [{ ...BREAD, price_min: "29.70" }] });
    press("bulk-price-save");
    await waitFor(() => expect(change).toHaveBeenCalled());
    expect(api.put).toHaveBeenCalledWith("/producers/me/product-prices", { product_ids: ["p1", "p2"], direction: "up", percent: 10, seen: "abc" });
    expect(change.mock.calls[0][0].map((p) => p.price_min)).toEqual(["29.70", "100.00", null]);
    expect(await screen.findByTestId("bulk-price-open")).toHaveFocus();
  });

  it("nothing to change: says why and offers no save; going back keeps the marks", async () => {
    open();
    api.post.mockResolvedValue({ data: { seen: "x", rows: [row("p1", [step(2700, -300)], { problem: "out_of_range" })] } });
    fireEvent.click(box("לחם"));
    fireEvent.click(screen.getByRole("radio", { name: T.down }));
    fireEvent.click(screen.getByRole("radio", { name: T.by_amount }));
    type("30");
    press("bulk-price-show");
    expect(await screen.findByText("לא ישתנה, כי מחיר צריך להיות בין 1 ל-10,000 ₪.")).toBeInTheDocument();
    expect(api.post.mock.calls[0][1]).toEqual({ product_ids: ["p1"], direction: "down", amount_agorot: 3000 });
    expect(screen.queryByTestId("bulk-price-save")).toBeNull();
    press("bulk-price-back");
    expect(box("לחם").checked).toBe(true);
    expect(screen.getByTestId("bulk-price-amount").value).toBe("30");
  });

  it("a price that changed meanwhile is shown again before it is saved", async () => {
    const change = open();
    api.post.mockResolvedValueOnce({ data: { seen: "old", rows: [row("p1", [step(2700, 2970)])] } });
    fireEvent.click(box("לחם"));
    type("10");
    press("bulk-price-show");
    await screen.findByTestId("bulk-price-save");
    api.put.mockRejectedValueOnce({ response: { status: 409, data: { detail: { code: "product_prices_changed", message: he.error.api.product_prices_changed, params: {} } } } });
    api.post.mockResolvedValueOnce({ data: { seen: "new", rows: [row("p1", [step(3000, 3300)])] } });
    press("bulk-price-save");
    expect(await screen.findByText(he.error.api.product_prices_changed)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("bulk-price-preview-row").textContent).toContain("33"));
    expect(change).not.toHaveBeenCalled();
    api.put.mockResolvedValue({ data: [] });
    press("bulk-price-save");
    await waitFor(() => expect(api.put).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ seen: "new" })));
  });

  it("a product deleted while its new price is shown takes the preview away", async () => {
    const ui = (products) => (
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <BulkPricePanel products={products} onProductsChange={vi.fn()} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(ui([BREAD, CAKE, ASK]));
    press("bulk-price-open");
    press("bulk-price-all");
    type("10");
    api.post.mockResolvedValue({ data: { seen: "x", rows: [row("p1", [step(2700, 2970)]), row("p2", [step(10000, 11000)])] } });
    press("bulk-price-show");
    await screen.findByTestId("bulk-price-save");
    rerender(ui([CAKE, ASK]));
    expect(screen.queryByTestId("bulk-price-save")).toBeNull();
    expect(box("עוגה").checked).toBe(true);
  });
});
