import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import AdminProductPriceButton from "@/components/admin/AdminProductPriceButton";
import ProductsSection from "@/components/ProductsSection";
import ProductDiscountField from "@/components/dashboard/ProductDiscountField";
import ProductVariantsField from "@/components/dashboard/ProductVariantsField";
import api from "@/lib/api";
import { priceJumps } from "@/lib/price-jump";
import { pickDiscount } from "./helpers/discount-choice";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const P = he.settings.products;
const NAME = "ריבת משמש";
const product = { id: 3, name: NAME, price_min: 80, price_max: null, price_unit: "unit", image_url: null };
const wrap = (node) => render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{node}</NextIntlClientProvider>);
/** The sums of a text, with no spaces and no direction marks. */
const sums = (text) => text.replace(/[^\d₪]/g, "").split("₪").filter(Boolean).map((sum) => `${sum}₪`);
const priceField = () => screen.getByLabelText(new RegExp(`^${P.form.price_min_label}`));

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
  fireEvent.change(priceField(), { target: { value: price } });
  fireEvent.click(screen.getByRole("button", { name: P.save_edit_cta }));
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
    expect(priceField()).toHaveValue(8);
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

describe("a discount that leaves a price far from today's", () => {
  const sized = [
    { id: "a", name: "קטנה", price_agorot: 4500, in_stock: true },
    { id: "b", name: "גדולה", price_agorot: 9000, in_stock: true },
  ];
  /** @param {any[]} variants @param {string} kind @param {Record<string, string>} typed @param {string} save */
  const discount = (variants, kind, typed, save) => {
    const shown = { ...product, id: "p", variants, sale: null, sale_opens_at: null };
    wrap(<ProductDiscountField cost={null} onAddCost={() => {}} product={shown} onSaved={() => {}} />);
    pickDiscount(kind);
    Object.entries(typed).forEach(([id, value]) => fireEvent.change(screen.getByTestId(id), { target: { value } }));
    fireEvent.click(screen.getByTestId(save));
  };
  const SALE = ["product-sale-price-input", "product-sale-save"];
  const SET = ["product-multi-buy-price-input", "product-multi-buy-save"];
  const PERCENT = ["product-percent-value", "product-percent-save"];

  it.each([
    ["a sale at 7 instead of 70", [], "sale", SALE, "7", ["80₪", "7₪"]],
    ["three for 20 instead of 200", [], "set", SET, "20", ["240₪", "20₪"]],
    ["90 percent instead of 9", [], "percent", PERCENT, "90", ["80₪", "8₪"]],
  ])("%s: asked, and saved only on yes", async (_name, variants, kind, [field, save], typed, both) => {
    discount(variants, kind, { [field]: typed }, save);
    const ask = await screen.findByRole("dialog");
    expect(sums(within(ask).getByText(/המחיר היה/).textContent)).toEqual(both);
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByTestId("price-jump-yes"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
  });

  it("a percent off sizes with prices of their own: each size is listed", async () => {
    discount(sized, "sale", { [SALE[0]]: "90" }, SALE[1]);
    expect(within(await screen.findByRole("dialog")).getAllByRole("listitem")).toHaveLength(2);
  });

  it("an ordinary sale is saved with no question", async () => {
    discount([], "sale", { [SALE[0]]: "70" }, SALE[1]);
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the admin's price button", () => {
  it("asks before it changes a business's price", async () => {
    wrap(<AdminProductPriceButton producerId="b" product={{ ...product, id: "p" }} onSaved={() => {}} />);
    fireEvent.click(screen.getByTestId("admin-product-price"));
    fireEvent.change(priceField(), { target: { value: "8" } });
    fireEvent.submit(screen.getByTestId("admin-product-price-form"));
    fireEvent.click(await screen.findByTestId("price-jump-no"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.put).not.toHaveBeenCalled();
  });
});
