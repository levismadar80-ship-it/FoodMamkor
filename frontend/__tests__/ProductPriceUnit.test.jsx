/**
 * MEH-2936 — what a product's price is per (unit / kg / 100g / bottle / box).
 * Cells: the owner picks it (add form, edit form pre-filled, edit form
 * changed), the public price shows it (unit = nothing, bottle, range + kg,
 * unknown value = nothing, no numeric price = nothing), and every unit has a
 * Hebrew and an English label.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";
import { openMoreDetails } from "./helpers/product-more";
import ProductPrice from "@/components/ProductPrice";
import NameUnitPrice from "@/components/public/NameUnitPrice";
import { PRICE_UNITS } from "@/lib/product-price";
import { clientMessagesFor } from "@/lib/client-messages";

// MEH-4281: the reach line reads its own API under AuthProvider; its own test is AlertReachLine.test.jsx.
vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const P = he.settings.products;
const U = he.price_unit;

const withIntl = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
    {ui}
  </NextIntlClientProvider>
);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("labels", () => {
  it("every unit has a Hebrew and an English label", () => {
    // MEH-3474: pack; MEH-4423: jar, liter, tray, pan, loaf, person.
    expect(PRICE_UNITS).toEqual(["unit", "kg", "100g", "bottle", "box", "pack", "jar", "liter", "tray", "pan", "loaf", "person"]);
    for (const u of PRICE_UNITS) {
      expect(he.price_unit[u], u).toBeTruthy();
      expect(en.price_unit[u], u).toBeTruthy();
    }
    expect(U.bottle).toBe("לבקבוק");
    expect(U.box).toBe("לארגז");
    expect(U.pack).toBe("למארז");
    expect(U.loaf).toBe("לכיכר");
    expect(U.jar).toBe("לצנצנת");
    expect(en.price_unit.pack).toBe("per pack");
  });
});

describe("public price", () => {
  const renderPrice = (product) => render(withIntl(<p data-testid="price"><ProductPrice product={product} /></p>));

  it("per unit shows the price alone, as before", () => {
    renderPrice({ price_min: 40, price_max: null, price_unit: "unit" });
    expect(screen.getByTestId("price").textContent).toBe("40\u00A0₪");
    expect(screen.queryByTestId("product-price-unit")).toBeNull();
  });

  it("per bottle adds «לבקבוק» outside the price span", () => {
    renderPrice({ price_min: 80, price_max: null, price_unit: "bottle" });
    const unit = screen.getByTestId("product-price-unit");
    expect(unit.textContent.trim()).toBe("לבקבוק");
    expect(screen.getByText("80 ₪").contains(unit)).toBe(false);
    const price = screen.getByTestId("price");
    expect(price.querySelector("[dir]")).toBeNull();
  });

  it("per pack (MEH-3474) adds «למארז»", () => {
    renderPrice({ price_min: 79, price_max: null, price_unit: "pack" });
    expect(screen.getByTestId("product-price-unit").textContent.trim()).toBe("למארז");
    expect(screen.getByText("79 ₪")).toBeInTheDocument();
  });

  it("a range per kg keeps the range and adds «לק״ג»", () => {
    renderPrice({ price_min: 35, price_max: 60, price_unit: "kg" });
    expect(screen.getByTestId("price").textContent).toContain("\u206635–60\u2069\u00A0₪");
    expect(screen.getByTestId("product-price-unit").textContent.trim()).toBe(U.kg);
  });

  it("an unknown or missing unit prints no label", () => {
    renderPrice({ price_min: 40, price_unit: "crate" });
    expect(screen.queryByTestId("product-price-unit")).toBeNull();
  });

  // MEH-4088: each public page gets the root set plus its route's own
  // namespaces, so this renders with exactly what those pages receive.
  // Rendering with the full catalog would hide a label read from elsewhere.
  for (const route of ["producer/[id]", "[slug]", "[slug]/recipes/[recipe_id]"]) {
    it(`the label reaches a public page: ${route} ships it (review 19/11)`, () => {
      render(
        <NextIntlClientProvider locale="he" messages={clientMessagesFor(route, he)} onError={() => {}}>
          <p data-testid="price"><ProductPrice product={{ price_min: 80, price_unit: "bottle" }} /></p>
        </NextIntlClientProvider>,
      );
      expect(screen.getByTestId("product-price-unit").textContent.trim()).toBe("לבקבוק");
    });
  }

  it("no numeric price renders nothing", () => {
    renderPrice({ price_min: null, price_unit: "bottle" });
    expect(screen.getByTestId("price").textContent).toBe("");
  });
});

describe("owner form", () => {
  it("add form: defaults to per unit, sends the picked unit", async () => {
    api.get.mockResolvedValue({ data: [] });
    render(withIntl(<ProductsSection />));
    fireEvent.click(await screen.findByText(P.empty.cta));
    openMoreDetails(); // MEH-4007
    const select = document.getElementById("new-product-price-unit");
    expect(select).toHaveValue("unit");
    expect(screen.getByText(P.form.price_unit_label)).toBeInTheDocument();
    expect(screen.getByText(P.form.price_unit_hint.replace(/\u00A0/g, " "))).toBeInTheDocument();
    expect([...select.options].map((o) => o.value)).toEqual(PRICE_UNITS);
    fireEvent.change(document.getElementById("new-product-name"), { target: { value: "יין" } });
    fireEvent.change(document.getElementById("new-product-price-min"), { target: { value: "80" } });
    fireEvent.change(select, { target: { value: "bottle" } });
    api.post.mockResolvedValue({ data: { id: 1, name: "יין", price_min: 80, price_unit: "bottle" } });
    fireEvent.click(screen.getByText(P.add_submit_cta));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(
      "/producers/me/products",
      expect.objectContaining({ price_unit: "bottle" }),
      expect.anything(),
    ));
  });

  it("edit form: pre-fills the stored unit and saves a change", async () => {
    const product = { id: 7, name: "גבינה", price_min: 12, image_url: null, price_unit: "100g" };
    api.get.mockResolvedValue({ data: [product] });
    render(withIntl(<ProductsSection />));
    await screen.findByText("גבינה");
    fireEvent.click(screen.getByRole("button", { name: P.card.edit_aria_template.replace("{name}", "גבינה") }));
    openMoreDetails(); // MEH-4007
    const select = document.getElementById("edit-product-7-price-unit");
    expect(select).toHaveValue("100g");
    fireEvent.change(select, { target: { value: "kg" } });
    api.put.mockResolvedValue({ data: { ...product, price_unit: "kg" } });
    fireEvent.click(screen.getByText(P.save_edit_cta));
    expect(api.put).toHaveBeenCalledWith(
      "/producers/me/products/7",
      expect.objectContaining({ price_unit: "kg" }),
    );
  });

  it("the owner's own list shows the unit next to the price", async () => {
    api.get.mockResolvedValue({ data: [{ id: 3, name: "שמן זית", price_min: 90, image_url: null, price_unit: "bottle" }] });
    render(withIntl(<ProductsSection />));
    await screen.findByText("שמן זית");
    expect(screen.getByTestId("product-price-unit").textContent.trim()).toBe("לבקבוק");
  });
});

describe("the price per 100 grams from the product's own name (MEH-4467)", () => {
  const honey = { name: "דבש הדרים 500 גרם", price_min: 45, price_max: null, price_unit: "jar" };
  const shown = (/** @type {object} */ over) => {
    const { unmount } = render(withIntl(<NameUnitPrice product={{ ...honey, ...over }} />));
    const text = screen.queryByTestId("product-name-unit-price")?.textContent.replace(/\u00a0/g, " ") ?? null;
    unmount();
    return text;
  };

  it("one price: per 100 grams; during a sale, of the sale price", () => {
    expect(shown({})).toBe(`9 ₪ ${U["100g"]}`);
    const sale = { price_agorot: 4000, regular_agorot: 4500, ends_at: "2999-01-01T00:00:00Z" };
    expect(shown({ sale })).toBe(`8 ₪ ${U["100g"]}`);
  });

  it("nothing for a range, no price, a product by weight, or one with sizes", () => {
    expect(shown({ price_max: 60 })).toBeNull();
    expect(shown({ price_min: null })).toBeNull();
    for (const price_unit of PRICE_UNITS.filter((u) => !["unit", "bottle", "jar"].includes(u))) {
      expect(shown({ price_unit }), price_unit).toBeNull();
    }
    expect(shown({ variants: [{ id: "a", name: "קטן", in_stock: true }] })).toBeNull();
  });
});
