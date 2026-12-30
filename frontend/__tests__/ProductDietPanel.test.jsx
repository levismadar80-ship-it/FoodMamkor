/**
 * MEH-4237 — diet tags a business wrote in a product's text and did not tick.
 * The texts of `dietOffers` are from live shops (30/12/2026). The panel: 0 / 1
 * / 2 / many offers, each closed and open; a tick, its undo, a failed save, an
 * offer turned down.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { dietOffers } from "@/lib/diet-from-text";
import { showToast } from "@/lib/toast";
import ProductsSection from "@/components/ProductsSection";

vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const codes = (name, description = "", extra = {}) => dietOffers({ id: 1, name, description, ...extra }).map((o) => o.code);

describe("dietOffers", () => {
  it.each([
    ["עוגיות שקדים ללא גלוטן", "מארז של 10–12 עוגיות", ["gluten_free"]],
    ["מעמולים ללא גלוטן", "מארז מעמולים טבעוניים. מיוצר בסביבה שאינה סטרילית מגלוטן", ["vegan"]],
    ["פרלינים עם פירות יער", "ללא סוכר וללא גלוטן מרכיבים: עיסת קקאו, מייפל", ["gluten_free"]],
    ["מארז רייאן, מארז פיקניק טבעוני וללא לקטוז", "קישים עם גבינה טבעונית וירקות", ["vegan", "lactose_free"]],
    ["גאודה קשיו מעושנת טבעונית", "", ["vegan"]],
    ["לחם מחמצת כוסמין", "בלי סוכר, שמן ושמרים", []],
    ["דבש טבעי, 250 גרם עד קילו", "בלי תוספת סוכר.", []],
  ])("live text: %s", (name, description, want) => {
    expect(codes(name, description)).toEqual(want);
  });

  it.each([
    ["עוגת שוקולד", "לא טבעוני"],
    ["עוגת שוקולד", "אפשר גם ללא גלוטן"],
    ["קיש ירקות", "עם גבינה טבעונית"],
    ["לחם", "מיוצר בסביבה שאינה סטרילית מגלוטן"],
    ["שוקולד", "דל פחמימות, אורגני"],
    ["עוגה לא טבעונית", ""],
    ["Chocolate cake", "Not vegan"],
  ])("not about the product: %s, %s", (name, description) => {
    expect(codes(name, description)).toEqual([]);
  });

  it.each([
    ["", "עלול להכיל עקבות גלוטן"],
    ["מיוצר במטבח שעובד גם עם קמח חיטה", ""],
    ["May contain traces of wheat", ""],
  ])("a warning about traces keeps the allergy tags out, not the others: %s%s", (description, ingredients) => {
    expect(codes("עוגה טבעונית ללא גלוטן וללא לקטוז", description, { ingredients })).toEqual(["vegan"]);
    expect(codes("עוגה טבעונית ללא גלוטן וללא לקטוז", "מיוצר במטבח ללא גלוטן")).toEqual(["gluten_free", "vegan", "lactose_free"]);
  });

  it("offers nothing that is ticked, and no «vegetarian» beside «vegan»", () => {
    expect(codes("עוגה טבעונית ללא גלוטן", "", { is_vegan: true, is_gluten_free: true })).toEqual([]);
    expect(codes("מרק צמחוני", "", { is_vegan: true })).toEqual([]);
    expect(codes("מרק צמחוני", "מרק טבעוני")).toEqual(["vegan"]);
    expect(codes("מרק צמחוני")).toEqual(["vegetarian"]);
    expect(codes("גרנולה ללא תוספת סוכר")).toEqual(["no_added_sugar"]);
  });

  it("quotes the words of the business, without a leading «ו»", () => {
    expect(dietOffers({ id: 1, name: "מארז טבעוני וללא לקטוז" }).map((o) => o.words)).toEqual(["טבעוני", "ללא לקטוז"]);
  });
});

const P = he.settings.products;
const T = P.diet_offers;
const cake = (id, extra = {}) => ({ id, name: `עוגה ${id} טבעונית`, description: "", price_min: 20, is_vegan: false, ...extra });

async function renderWith(products) {
  api.get.mockResolvedValue({ data: products });
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProductsSection />
    </NextIntlClientProvider>,
  );
  await screen.findByRole("button", { name: P.add_cta });
}
const panel = () => screen.queryByTestId("product-diet");
const rows = () => screen.queryAllByTestId("product-diet-row");
const openIt = () => fireEvent.click(within(panel()).getByRole("button", { name: T.open }));
const tickName = (id) => `סימון «טבעוני»: עוגה ${id} טבעונית`;
const noName = (id) => `הסימון «טבעוני» לא מתאים: עוגה ${id} טבעונית`;

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe("ProductDietPanel", () => {
  it.each([
    [1, "לפי מה שכתבתם, ייתכן שחסר סימון במוצר אחד."],
    [2, "לפי מה שכתבתם, ייתכן שחסר סימון בשני מוצרים."],
    [4, "לפי מה שכתבתם, ייתכן שחסר סימון ב-4 מוצרים."],
  ])("%i products: closed says how many, open lists them", async (n, line) => {
    await renderWith(Array.from({ length: n }, (_, i) => cake(i + 1)));
    expect(within(panel()).getByText(line)).toBeInTheDocument();
    expect(rows()).toHaveLength(0);
    openIt();
    expect(rows()).toHaveLength(n);
    fireEvent.click(within(panel()).getByRole("button", { name: he.common.aria.close }));
    expect(rows()).toHaveLength(0);
  });

  it("nothing to offer, or only on a product customers don't see: not shown", async () => {
    await renderWith([cake(1, { is_vegan: true }), cake(2, { hidden_by_admin_at: "2026-12-01T00:00:00Z" }), cake(3, { available_until: "2020-01-01" })]);
    expect(panel()).toBeNull();
  });

  it("a tick saves that tag alone, and «ביטול» unticks it", async () => {
    await renderWith([cake(1), cake(2)]);
    openIt();
    expect(api.put).not.toHaveBeenCalled();
    api.put.mockResolvedValueOnce({ data: cake(1, { is_vegan: true }) });
    fireEvent.click(screen.getByRole("button", { name: tickName(1) }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(api.put).toHaveBeenCalledWith("/producers/me/products/1", { is_vegan: true, seen: { is_vegan: false } });
    api.put.mockResolvedValueOnce({ data: cake(1) });
    showToast.success.mock.calls[0][1].action.onClick();
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(api.put).toHaveBeenLastCalledWith("/producers/me/products/1", { is_vegan: false, seen: { is_vegan: true } });
  });

  it("a failed save says so and the offer can be pressed again", async () => {
    await renderWith([cake(1)]);
    openIt();
    api.put.mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(screen.getByRole("button", { name: tickName(1) }));
    expect(await screen.findByText(P.errors.save_failed)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: tickName(1) })).toBeEnabled();
  });

  it("«לא מתאים» saves nothing on the product, stays away, and can be taken back", async () => {
    await renderWith([cake(1)]);
    openIt();
    fireEvent.click(screen.getByRole("button", { name: noName(1) }));
    expect(await screen.findByText(T.all_done)).toBeInTheDocument();
    expect(rows()).toHaveLength(0);
    expect(api.put).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("meh_diet_no")).toBe("1:vegan");
    showToast.success.mock.calls[0][1].action.onClick();
    await waitFor(() => expect(rows()).toHaveLength(1));
  });

  it("steps aside while a product form is open", async () => {
    await renderWith([cake(1)]);
    fireEvent.click(screen.getByRole("button", { name: P.add_cta }));
    expect(panel()).not.toBeVisible();
  });
});
