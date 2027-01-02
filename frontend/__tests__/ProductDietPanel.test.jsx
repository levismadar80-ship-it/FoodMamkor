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
  // Made-up products, in the shapes the live texts have.
  it.each([
    ["עוגיות אגוזים ללא גלוטן", "מארז של שמונה", ["gluten_free"]],
    ["סלסלת פיקניק טבעונית וללא לקטוז", "כריכים עם גבינה טבעונית וירקות", ["vegan", "lactose_free"]],
    ["כדורי תמרים", "ללא גלוטן וללא תוספת סוכר", ["gluten_free", "no_added_sugar"]],
    ["ריבת תותים", "בלי סוכר, שמן ושמרים", []],
    ["סירופ תמרים", "בלי תוספת סוכר, עם דבש", []],
    ["Brownies", "Gluten-free and vegan.", ["gluten_free", "vegan"]],
  ])("says it about the product: %s", (name, description, want) => {
    expect(codes(name, description)).toEqual(want);
  });

  it.each([
    ["עוגת שוקולד", "לא טבעוני"],
    ["עוגה לא טבעונית", ""],
    ["עוגת שוקולד", "לא לגמרי טבעונית"],
    ["Chocolate cake", "Not vegan"],
    ["Chocolate cake", "This one isn't gluten free"],
    ["עוגת שוקולד", "אפשר גם ללא גלוטן"],
    ["פיצה, אפשר ללא גלוטן", ""],
    ["פיצה", "ללא גלוטן לפי בקשה"],
    ["Pizza", "Gluten-free option available"],
    ["Pizza (vegan option)", ""],
    ["Pizza", "Can be made vegan"],
    ["Pizza", "Gluten free and vegan versions"],
    ["קיש ירקות", "עם גבינה טבעונית"],
    ["קיש עם גבינה טבעונית", ""],
    ["Quiche", "Made with vegan cheese"],
  ])("denied, an option or one part: %s, %s", (name, description) => {
    expect(codes(name, description)).toEqual([]);
  });

  it("does not read a tag from the ingredients", () => {
    expect(codes("עוגה", "", { ingredients: "שוקולד טבעוני, קמח ללא גלוטן, vegan butter" })).toEqual([]);
  });

  it.each([
    ["מיוצר בסביבה שאינה סטרילית מגלוטן", ""],
    ["", "עלול להכיל עקבות גלוטן"],
    ["מיוצר במטבח שעובד גם עם קמח רגיל", ""],
    ["Made in a shared kitchen", ""],
    ["May contain traces of nuts", ""],
  ])("a warning of traces keeps the allergy tags out, not the others: %s%s", (description, ingredients) => {
    expect(codes("עוגה טבעונית ללא גלוטן וללא לקטוז", description, { ingredients })).toEqual(["vegan"]);
  });

  it.each([
    ["עוגה ללא גלוטן", "הציפוי מכיל גלוטן", ""],
    ["עוגה ללא גלוטן", "", "קמח חיטה, ביצים"],
    ["לחם ללא גלוטן", "אפשר גם גרסה שאינה ללא גלוטן", ""],
    ["Cake, gluten free", "Regular and gluten free options", ""],
    ["עוגה ללא לקטוז", "הקרם מכיל לקטוז", ""],
    ["עוגיות ללא תוספת סוכר", "", "קמח, סילאן"],
  ])("a doubt elsewhere in the text keeps a medical tag out: %s, %s%s", (name, description, ingredients) => {
    expect(codes(name, description, { ingredients })).toEqual([]);
  });

  it.each([
    ["עוגיות ללא גלוטן", { may_contain: ["gluten", "sesame"] }, []],
    ["עוגיות ללא גלוטן", { allergens: ["gluten"] }, []],
    ["עוגיות ללא גלוטן", { allergens: ["tree_nuts"], may_contain: ["sesame"] }, ["gluten_free"]],
    ["גבינה ללא לקטוז", { may_contain: ["milk"] }, []],
    ["גבינה ללא לקטוז", { allergens: ["milk"] }, ["lactose_free"]],
    ["עוגה טבעונית", { allergens: ["eggs"] }, []],
    ["עוגה טבעונית", { may_contain: ["eggs"] }, ["vegan"]],
    ["קציצות צמחוניות", { allergens: ["fish"] }, []],
    ["קציצות צמחוניות", { allergens: ["milk"] }, ["vegetarian"]],
  ])("the allergens the owner ticked win over the words: %s %j", (name, ticked, codes) => {
    expect(dietOffers({ id: "p", name, ...ticked }).map((o) => o.code)).toEqual(codes);
  });

  it("a kitchen with no gluten is not a warning", () => {
    expect(codes("עוגה ללא גלוטן", "מיוצר במטבח ללא גלוטן")).toEqual(["gluten_free"]);
  });

  it("quotes nothing the name says, and the whole description for a medical tag", () => {
    const words = (name, description) => dietOffers({ id: 1, name, description })[0].words;
    expect(words("סלסלה ללא גלוטן", "לחמניות, שני מאפים ללא גלוטן")).toBe("");
    expect(words("סלסלה", "ללא גלוטן. נשמר שבוע.")).toBe("ללא גלוטן. נשמר שבוע.");
    expect(words("סלסלה", "טבעונית. נשמרת שבוע.")).toBe("טבעונית");
  });

  it("offers nothing that is ticked, and no «vegetarian» beside «vegan»", () => {
    expect(codes("עוגה טבעונית ללא גלוטן", "", { is_vegan: true, is_gluten_free: true })).toEqual([]);
    expect(codes("מרק צמחוני", "", { is_vegan: true })).toEqual([]);
    expect(codes("מרק צמחוני", "מרק טבעוני")).toEqual(["vegan"]);
    expect(codes("מרק צמחוני")).toEqual(["vegetarian"]);
    expect(codes("גרנולה ללא תוספת סוכר")).toEqual(["no_added_sugar"]);
  });

  it("quotes the words of the business, without a leading «ו»", () => {
    expect(dietOffers({ id: 1, name: "מארז", description: "צמחוני וללא תוספת סוכר" }).map((o) => o.words)).toEqual(["צמחוני", "צמחוני וללא תוספת סוכר"]);
    expect(dietOffers({ id: 1, name: "מרק", description: "חם וטבעוני" }).map((o) => o.words)).toEqual(["טבעוני"]);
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
const tickName = (id) => `סימון "טבעוני": עוגה ${id} טבעונית`;
const noName = (id) => `הסימון "טבעוני" לא מתאים: עוגה ${id} טבעונית`;

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe("ProductDietPanel", () => {
  it.each([
    [1, "אולי חסר סימון במוצר אחד."],
    [2, "אולי חסר סימון בשני מוצרים."],
    [4, "אולי חסר סימון ב-4 מוצרים."],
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

  it("a tag's meaning is said once, over all its products", async () => {
    await renderWith([cake(1, { name: "עוגה 1 טבעונית ללא גלוטן" }), cake(2), cake(3, { name: "עוגה", description: "טבעונית" })]);
    openIt();
    const vegan = within(screen.getByTestId("product-diet-tag-vegan"));
    expect(vegan.getAllByText(P.form.diet_def_vegan)).toHaveLength(1);
    expect(vegan.getAllByTestId("product-diet-row")).toHaveLength(3);
    expect(vegan.getByText("\"טבעונית\"")).toBeInTheDocument();
    expect(within(screen.getByTestId("product-diet-tag-gluten_free")).getAllByTestId("product-diet-row")).toHaveLength(1);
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
    // eslint-disable-next-line no-restricted-syntax -- a test reading what the tap stored, nothing on screen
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
