import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import ProductsSection from "@/components/ProductsSection";
import ProductVariantsField from "@/components/dashboard/ProductVariantsField";
import api from "@/lib/api";
import { priceJumps } from "@/lib/price-jump";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const P = he.settings.products;
const NAME = "ריבת משמש";
const product = { id: 3, name: NAME, price_min: 80, price_max: null, price_unit: "unit", image_url: null };
const wrap = (node) => render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{node}</NextIntlClientProvider>);
/** The sums of a text, with no spaces and no direction marks. */
const sums = (text) => (text.replace(/[^\d₪]/g, "").match(/\d+₪/g) ?? []);

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [product] });
  api.put.mockImplementation((_url, body) => Promise.resolve({ data: { ...product, ...body } }));
});

describe("which prices are far from today's", () => {
  it.each([
    [80, 8, true], [8, 80, true], [30, 90, true], [30, 89, false], [30, 36, false], [80, 80, false],
    [null, 8, false], [0, 8, false], [80, null, false], ["80.00", "8", true],
  ])("%s to %s: %s", (before, after, far) => {
    expect(priceJumps([{ before, after }])).toHaveLength(far ? 1 : 0);
  });
});

/** Opens the product's form, types a price and presses save. */
async function savePrice(price) {
  wrap(<ProductsSection />);
  const menu = await screen.findByRole("button", { name: he.dashboard.producer.questions.menu_aria.replace("{item}", NAME) });
  fireEvent.click(menu);
  fireEvent.click(screen.getByRole("menuitem", { name: he.dashboard.producer.nav.edit }));
  const field = document.getElementById("edit-product-3-price-min");
  fireEvent.change(field, { target: { value: price } });
  fireEvent.submit(field.closest("form"));
}

describe("a product's price (MEH-4821)", () => {
  it("80 that became 8: both are shown, and nothing is saved before the answer", async () => {
    await savePrice("8");
    const ask = await screen.findByRole("dialog");
    expect(sums(ask.textContent)).toEqual(["80₪", "8₪"]);
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByTestId("price-jump-yes"));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/producers/me/products/3", expect.objectContaining({ price_min: 8 })));
  });

  it("fixing it saves nothing and keeps what she typed", async () => {
    await savePrice("8");
    fireEvent.click(await screen.findByTestId("price-jump-no"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.put).not.toHaveBeenCalled();
    expect(document.getElementById("edit-product-3-price-min").value).toBe("8");
  });

  it("an ordinary change is saved with no question", async () => {
    await savePrice("90");
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the prices of a product's choices", () => {
  const variants = [
    { id: "a", name: "קטנה", price_agorot: 4500, in_stock: true },
    { id: "b", name: "גדולה", price_agorot: 9000, in_stock: true },
  ];
  /** @param {string[]} prices */
  const save = (prices) => {
    api.put.mockResolvedValue({ data: { variants } });
    wrap(<ProductVariantsField productId="p" variants={variants} onSaved={() => {}} />);
    screen.getAllByLabelText(he.product_variants.price_label).forEach((field, i) => fireEvent.change(field, { target: { value: prices[i] } }));
    fireEvent.click(screen.getByTestId("product-variant-save"));
  };

  it("one far: its name and both prices", async () => {
    save(["4.5", "95"]);
    const ask = await screen.findByRole("dialog");
    expect(ask).toHaveTextContent("קטנה");
    expect(ask).not.toHaveTextContent("גדולה");
    expect(api.put).not.toHaveBeenCalled();
  });

  it("two far: both are listed, and yes saves", async () => {
    save(["450", "9"]);
    const ask = await screen.findByRole("dialog");
    expect(within(ask).getAllByRole("listitem")).toHaveLength(2);
    fireEvent.click(within(ask).getByTestId("price-jump-yes"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
  });

  it("none far: saved with no question", async () => {
    save(["50", "95"]);
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
