/**
 * MEH-4344 — the orders tab's products card for a business with many
 * products: one line per product (name, a short summary, «פתוח להזמנה באתר»),
 * the rest under «הגדרות», «בחירת כמה» with one bar for many products, and a
 * search from SEARCH_FROM products. Rendered with the real he.json.
 *
 * 5-state matrix: products 1 / 2 / 9 × «בחירת כמה» off / on, and ticked
 * 0 / 1 / all; «הגדרות» closed / open; search hit / no hit.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() } }));

import OrderProductsCard from "@/components/dashboard/orders/OrderProductsCard";
import { nameMatches } from "@/components/dashboard/orders/use-products-selection";
import api from "@/lib/api";

const T = he.dashboard.producer.orders.products;
const id = (n) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const NAMES = ["חלה", "עוגת שמרים", "בורקס", "לחם כוסמין", "פיתה", "עוגיות", "קרואסון", "חלת מתוקה", "מאפה גבינה"];

function product(n, over = {}) {
  return {
    id: id(n),
    name: NAMES[n],
    has_price: true,
    is_orderable: false,
    in_stock: true,
    price_unit: "unit",
    contains_alcohol: false,
    daily_limit: null,
    lead_days: null,
    restock_waiting: 0,
    variants: [],
    ...over,
  };
}
const list = (count) => Array.from({ length: count }, (_, n) => product(n));

const wrap = (node) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    {node}
  </NextIntlClientProvider>
);
const rows = () => screen.queryAllByTestId("order-product");
const enterSelect = () => fireEvent.click(screen.getByTestId("order-products-select-mode"));
const tick = (n) => fireEvent.click(screen.getByTestId(`order-product-select-${id(n)}`));

beforeEach(() => vi.clearAllMocks());

describe("one line per product", () => {
  it("shows the name, the summary and the ordering switch, with the rest folded under «הגדרות»", () => {
    render(wrap(<OrderProductsCard initial={[product(0, { in_stock: false, daily_limit: 20, lead_days: 2 })]} />));
    expect(screen.getByTestId("order-product-summary").textContent).toBe("אזל · עד 20 ליום · יומיים מראש");
    expect(screen.getByTestId(`orderable-${id(0)}`)).toBeTruthy();
    const settings = screen.getByTestId(`order-product-settings-${id(0)}`);
    expect(settings.open).toBe(false);
    expect(settings.contains(screen.getByTestId(`sold-out-${id(0)}`))).toBe(true);
    expect(settings.contains(screen.getByTestId(`lead-days-lead-${id(0)}`))).toBe(true);
  });

  it("says nothing beside the name when nothing is set", () => {
    render(wrap(<OrderProductsCard initial={[product(0)]} />));
    expect(screen.queryByTestId("order-product-summary")).toBeNull();
  });
});

describe("«בחירת כמה»", () => {
  it("is not offered for a single product, nor the search", () => {
    render(wrap(<OrderProductsCard initial={list(1)} />));
    expect(screen.queryByTestId("order-products-select-mode")).toBeNull();
    expect(screen.queryByTestId("order-products-search")).toBeNull();
  });

  it("shows no checkboxes until it is on, and nothing can be applied with none ticked", () => {
    render(wrap(<OrderProductsCard initial={list(2)} />));
    expect(screen.queryByTestId(`order-product-select-${id(0)}`)).toBeNull();
    enterSelect();
    expect(screen.getByTestId(`order-product-select-${id(0)}`)).toBeTruthy();
    expect(screen.getByTestId("products-bulk-count").textContent).toBe("בחרו מוצרים כדי לשנות כמה יחד");
    expect(screen.getByTestId("products-bulk_open").hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("products-bulk-lead").hasAttribute("disabled")).toBe(true);
  });

  it("opens the ticked product with one call and shows the list the server answered", async () => {
    api.patch.mockResolvedValue({ data: { products: [product(0, { is_orderable: true }), product(1)], needs_price: [] } });
    render(wrap(<OrderProductsCard initial={list(2)} />));
    enterSelect();
    tick(0);
    expect(screen.getByTestId("products-bulk-count").textContent).toBe("נבחר מוצר אחד");
    await act(async () => fireEvent.click(screen.getByTestId("products-bulk_open")));
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith("/producers/me/products/ordering", { product_ids: [id(0)], is_orderable: true });
    expect(screen.getByTestId(`orderable-${id(0)}`).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId(`orderable-${id(1)}`).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByTestId("products-bulk-saved").textContent).toBe("מוצר אחד עודכן");
  });

  it("ticks every product at once, marks them sold out, and clears the ticks again", async () => {
    api.patch.mockResolvedValue({ data: { products: list(3).map((p) => ({ ...p, in_stock: false })), needs_price: [] } });
    render(wrap(<OrderProductsCard initial={list(3)} />));
    enterSelect();
    fireEvent.click(screen.getByTestId("products-select-all"));
    expect(screen.getByTestId("products-bulk-count").textContent).toBe("נבחרו 3 מוצרים");
    await act(async () => fireEvent.click(screen.getByTestId("products-bulk_sold_out")));
    expect(api.patch).toHaveBeenCalledWith("/producers/me/products/ordering", { product_ids: [id(0), id(1), id(2)], in_stock: false });
    expect(screen.getAllByTestId("order-product-summary").map((n) => n.textContent)).toEqual(["אזל", "אזל", "אזל"]);
    expect(screen.getByTestId("products-select-all").textContent).toBe(he.settings.products.organize.clear_selection);
    fireEvent.click(screen.getByTestId("products-select-all"));
    expect(screen.getByTestId("products-bulk-count").textContent).toBe("בחרו מוצרים כדי לשנות כמה יחד");
  });

  it("sets how far ahead for the ticked products", async () => {
    api.patch.mockResolvedValue({ data: { products: [product(0, { lead_days: 3 }), product(1)], needs_price: [] } });
    render(wrap(<OrderProductsCard initial={list(2)} />));
    enterSelect();
    tick(0);
    await act(async () => fireEvent.change(screen.getByTestId("products-bulk-lead"), { target: { value: "3" } }));
    expect(api.patch).toHaveBeenCalledWith("/producers/me/products/ordering", { product_ids: [id(0)], lead_days: 3 });
    expect(screen.getByTestId("order-product-summary").textContent).toBe("3 ימים מראש");
  });

  it("says how many were not opened for lack of a price", async () => {
    api.patch.mockResolvedValue({
      data: { products: [product(0, { is_orderable: true }), product(1, { has_price: false })], needs_price: [id(1)] },
    });
    render(wrap(<OrderProductsCard initial={list(2)} />));
    enterSelect();
    tick(0);
    tick(1);
    await act(async () => fireEvent.click(screen.getByTestId("products-bulk_open")));
    expect(screen.getByTestId("products-bulk-needs-price").textContent).toContain("מוצר אחד לא נפתח כי אין לו מחיר");
    expect(screen.getByTestId("products-bulk-saved").textContent).toBe("מוצר אחד עודכן");
  });

  it("shows the server's Hebrew error and changes nothing", async () => {
    api.patch.mockRejectedValue({ response: { data: { detail: "אחד המוצרים לא נמצא" } } });
    render(wrap(<OrderProductsCard initial={list(2)} />));
    enterSelect();
    tick(0);
    await act(async () => fireEvent.click(screen.getByTestId("products-bulk_open")));
    expect(screen.getByText("אחד המוצרים לא נמצא")).toBeTruthy();
    expect(screen.getByTestId(`orderable-${id(0)}`).getAttribute("aria-checked")).toBe("false");
  });

  it("does not send a ticked product the search hides", async () => {
    api.patch.mockResolvedValue({ data: { products: list(9), needs_price: [] } });
    render(wrap(<OrderProductsCard initial={list(9)} />));
    enterSelect();
    tick(0); // חלה
    tick(1); // עוגת שמרים
    fireEvent.change(screen.getByLabelText(T.search_label), { target: { value: "עוגת" } });
    expect(screen.getByTestId("products-bulk-count").textContent).toBe("נבחר מוצר אחד");
    await act(async () => fireEvent.click(screen.getByTestId("products-bulk_sold_out")));
    expect(api.patch).toHaveBeenCalledWith("/producers/me/products/ordering", { product_ids: [id(1)], in_stock: false });
  });

  it("closing a product a draft was about to open wins over the draft's «שמירה»", async () => {
    api.patch.mockResolvedValue({ data: { products: list(2), needs_price: [] } });
    render(wrap(<OrderProductsCard initial={list(2)} draft={{ product_ids: [id(0)] }} />));
    expect(screen.getByTestId(`orderable-${id(0)}`).getAttribute("aria-checked")).toBe("true"); // waiting
    expect(screen.getByTestId("order-products-save")).toBeTruthy();
    enterSelect();
    tick(0);
    await act(async () => fireEvent.click(screen.getByTestId("products-bulk_close")));
    expect(screen.getByTestId(`orderable-${id(0)}`).getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByTestId("order-products-save")).toBeNull();
  });

  it("drops the ticks when she leaves it", () => {
    render(wrap(<OrderProductsCard initial={list(2)} />));
    enterSelect();
    tick(0);
    enterSelect(); // «סיום»
    expect(screen.queryByTestId("products-bulk-bar")).toBeNull();
    enterSelect();
    expect(screen.getByTestId("products-bulk-count").textContent).toBe("בחרו מוצרים כדי לשנות כמה יחד");
  });
});

describe("search", () => {
  it("is offered from 9 products and not at 8", () => {
    const { unmount } = render(wrap(<OrderProductsCard initial={list(8)} />));
    expect(screen.queryByTestId("order-products-search")).toBeNull();
    unmount();
    render(wrap(<OrderProductsCard initial={list(9)} />));
    expect(screen.getByLabelText(T.search_label)).toBeTruthy();
  });

  it("narrows the list, «בחירת הכל» ticks only what it shows, and says when nothing matches", () => {
    render(wrap(<OrderProductsCard initial={list(9)} />));
    fireEvent.change(screen.getByLabelText(T.search_label), { target: { value: "חלה" } });
    expect(rows().map((r) => r.querySelector("p").textContent)).toEqual(["חלה"]);
    enterSelect();
    fireEvent.click(screen.getByTestId("products-select-all"));
    expect(screen.getByTestId("products-bulk-count").textContent).toBe("נבחר מוצר אחד");
    fireEvent.change(screen.getByLabelText(T.search_label), { target: { value: "סושי" } });
    expect(rows()).toHaveLength(0);
    expect(screen.getByTestId("order-products-search-empty").textContent).toBe(T.search_empty);
  });

  it("matches inside the name, ignoring case and spaces around the text", () => {
    expect(nameMatches("Sourdough Bread", "  bread ")).toBe(true);
    expect(nameMatches("עוגת שמרים", "שמר")).toBe(true);
    expect(nameMatches("חלה", "פיתה")).toBe(false);
    expect(nameMatches("חלה", "")).toBe(true);
  });
});
