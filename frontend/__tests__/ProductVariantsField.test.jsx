import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

// MEH-3617 — the owner's «אפשרויות» block and the JSON-LD offers per variant.

vi.mock("next-intl", async (importOriginal) => ({ ...(await importOriginal()), useTranslations: () => (key) => key }));
vi.mock("@/lib/api", () => ({ default: { put: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn() } }));
vi.mock("@phosphor-icons/react", async (importOriginal) => ({ ...(await importOriginal()), ArrowUp: () => <span />, ArrowDown: () => <span />, Trash: () => <span /> }));

import api from "@/lib/api";
import ProductVariantsField, { MAX_VARIANTS, bodyFrom, hasBadPrice, rowsAfterSave, rowsFrom, variantCostId } from "@/components/dashboard/ProductVariantsField";
import { buildJsonLd } from "@/lib/seo";

const S = "05000000-0000-4000-8000-000000000005";
const L = "06000000-0000-4000-8000-000000000006";
const P = "0a000000-0000-4000-8000-00000000000a";

beforeEach(() => api.put.mockReset());

describe("ProductVariantsField (MEH-3617)", () => {
  it("0 variants: only «הוספת אפשרות», no rows", () => {
    render(<ProductVariantsField productId={P} variants={[]} onSaved={() => {}} />);
    expect(screen.queryAllByTestId("product-variant-edit-row")).toHaveLength(0);
    expect(screen.getByTestId("product-variant-add")).toBeTruthy();
  });

  it("adds a row and saves the whole list in order, price in agorot", async () => {
    api.put.mockResolvedValue({ data: { variants: [{ id: S, name: "קטנה", price_agorot: 4500, in_stock: true }] } });
    const onSaved = vi.fn();
    render(<ProductVariantsField productId={P} variants={[]} onSaved={onSaved} />);
    fireEvent.click(screen.getByTestId("product-variant-add"));
    const [name, price] = screen.getAllByRole("textbox");
    fireEvent.change(name, { target: { value: " קטנה " } });
    fireEvent.change(price, { target: { value: "45" } });
    fireEvent.click(screen.getByTestId("product-variant-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.put).toHaveBeenCalledWith(`/products/${P}/variants`, {
      variants: [{ name: "קטנה", price_agorot: 4500, in_stock: true }],
      seen: { variants: [] },
    });
  });

  it("a second save starts from the rows the first one brought back (MEH-3625)", async () => {
    const opened = [{ id: S, name: "קטנה", price_agorot: 4500, in_stock: true }];
    const stored = [{ ...opened[0], in_stock: false }]; // marked out of stock by somebody else
    api.put.mockResolvedValue({ data: { variants: stored } });
    const onSaved = vi.fn();
    render(<ProductVariantsField productId={P} variants={opened} onSaved={onSaved} />);
    fireEvent.click(screen.getByTestId("product-variant-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId("product-variant-save"));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(2));
    const [, second] = api.put.mock.calls[1];
    expect(second.variants[0].in_stock).toBe(false);
    expect(second.seen).toEqual({ variants: stored });
  });

  describe("what each option costs the owner", () => {
    const one = { id: S, name: "קטנה", price_agorot: 4500, in_stock: true };
    const costOf = (i) => screen.queryAllByLabelText(/^cost_label/)[i];

    it("the admin's editor has no cost field and sends none", () => {
      render(<ProductVariantsField productId={P} variants={[one]} onSaved={() => {}} />);
      expect(costOf(0)).toBeUndefined();
      fireEvent.click(screen.getByTestId("product-variant-save"));
      expect(api.put.mock.calls[0][1].variants[0]).not.toHaveProperty("cost_agorot");
    });

    it("the owner's: saved in agorot, blank clears it, and the profit shows as she types", () => {
      render(<ProductVariantsField productId={P} variants={[{ ...one, cost_agorot: 1250 }, { id: L, name: "גדולה", price_agorot: null, cost_agorot: null, in_stock: true }]} withCost productPrice={7000} onSaved={() => {}} />);
      expect(costOf(0).value).toBe("12.50");
      expect([0, 1].map((i) => costOf(i).id)).toEqual([S, L].map((id) => variantCostId(P, id))); // the reminder jumps to it by id
      expect(screen.getAllByTestId("option-left")).toHaveLength(1);
      fireEvent.change(costOf(1), { target: { value: "70" } }); // sold at the product's price
      expect(screen.getByTestId("option-loss").textContent).toBe("cost_nothing");
      fireEvent.change(costOf(0), { target: { value: "" } });
      fireEvent.click(screen.getByTestId("product-variant-save"));
      expect(api.put.mock.calls[0][1].variants.map((v) => v.cost_agorot)).toEqual([null, 7000]);
    });

    it("a cost that is not a number is not sent", () => {
      render(<ProductVariantsField productId={P} variants={[one]} withCost onSaved={() => {}} />);
      fireEvent.change(costOf(0), { target: { value: "abc" } });
      fireEvent.click(screen.getByTestId("product-variant-save"));
      expect(api.put).not.toHaveBeenCalled();
      expect(screen.getByText("cost_invalid")).toBeTruthy();
    });
  });

  it("many: moves a row down and keeps the ids", () => {
    const variants = [
      { id: S, name: "קטנה", price_agorot: null, in_stock: true },
      { id: L, name: "גדולה", price_agorot: 7000, in_stock: false },
    ];
    render(<ProductVariantsField productId={P} variants={variants} onSaved={() => {}} />);
    fireEvent.click(screen.getAllByLabelText("move_down")[0]);
    fireEvent.click(screen.getByTestId("product-variant-save"));
    expect(api.put.mock.calls[0][1].variants.map((v) => v.id)).toEqual([L, S]);
  });

  it("shows the server's Hebrew sentence on a refused save", async () => {
    api.put.mockRejectedValueOnce({ response: { status: 409, data: { detail: "אפשר להוסיף עד 10 אפשרויות למוצר אחד." } } });
    const onSaved = vi.fn();
    render(<ProductVariantsField productId={P} variants={[{ id: S, name: "x", in_stock: true }]} onSaved={onSaved} />);
    fireEvent.click(screen.getByTestId("product-variant-save"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(await screen.findByText("אפשר להוסיף עד 10 אפשרויות למוצר אחד.")).toBeTruthy();
  });

  it("a price that is not a number in 1..10,000 is refused before any request", () => {
    expect(hasBadPrice([{ key: "a", id: null, name: "x", price: "abc", in_stock: true }])).toBe(true);
    expect(hasBadPrice([{ key: "a", id: null, name: "x", price: "0", in_stock: true }])).toBe(true);
    expect(hasBadPrice([{ key: "a", id: null, name: "x", price: "10001", in_stock: true }])).toBe(true);
    expect(hasBadPrice([{ key: "a", id: null, name: "x", price: "12,5", in_stock: true }])).toBe(false);
    expect(hasBadPrice([{ key: "a", id: null, name: "x", price: "", in_stock: true }])).toBe(false);
    expect(bodyFrom([{ key: "a", id: null, name: "x", price: "12,5", in_stock: true }]).variants[0].price_agorot).toBe(1250);
    render(<ProductVariantsField productId={P} variants={[{ id: S, name: "x", price_agorot: null, in_stock: true }]} onSaved={() => {}} />);
    fireEvent.change(screen.getByLabelText("price_label"), { target: { value: "abc" } });
    fireEvent.click(screen.getByTestId("product-variant-save"));
    expect(screen.getByText("price_invalid")).toBeTruthy();
    expect(api.put).not.toHaveBeenCalled();
  });

  it("at the cap, «הוספת אפשרות» gives way to the cap line", () => {
    const variants = Array.from({ length: MAX_VARIANTS }, (_, i) => ({ id: `v${i}`, name: `n${i}`, in_stock: true }));
    render(<ProductVariantsField productId={P} variants={variants} onSaved={() => {}} />);
    expect(screen.queryByTestId("product-variant-add")).toBeNull();
    expect(screen.getByTestId("product-variant-cap")).toBeTruthy();
  });

  // MEH-4467 (R7): she typed while the save was on its way.
  it("after a save, rows typed meanwhile stay, and a new row sent gets its stored id", () => {
    const sent = [{ key: "new-1", id: null, name: "קטנה", price: "45", in_stock: true }];
    const now = [{ ...sent[0], name: "קטנה מאוד" }, { key: "new-2", id: null, name: "", price: "", in_stock: true }];
    const stored = [{ id: S, name: "קטנה", price_agorot: 4500, in_stock: true }];
    expect(rowsAfterSave(now, { sent, stored })).toEqual([{ ...now[0], id: S }, now[1]]);
    expect(rowsAfterSave(sent, { sent, stored })).toEqual(rowsFrom(stored));
  });

  // MEH-4467: another window added a size during her save: the stored list
  // wins, or her next save would delete that size with no conflict.
  it("after a save that came back with a size she never saw, the stored rows win", () => {
    const sent = [{ key: "new-1", id: null, name: "קטנה", price: "45", in_stock: true }];
    const now = [{ ...sent[0], name: "קטנה מאוד" }];
    const stored = [{ id: S, name: "קטנה", price_agorot: 4500, in_stock: true }, { id: L, name: "גדולה", price_agorot: 9000, in_stock: true }];
    expect(rowsAfterSave(now, { sent, stored })).toEqual(rowsFrom(stored));
  });

  it("bodyFrom drops a blank row; an empty price is null", () => {
    const rows = [...rowsFrom([{ id: S, name: "a", price_agorot: 1250, in_stock: true }]), { key: "n", id: null, name: "  ", price: "", in_stock: true }];
    expect(bodyFrom(rows)).toEqual({ variants: [{ id: S, name: "a", price_agorot: 1250, in_stock: true }] });
    expect(rowsFrom([{ id: S, name: "a", price_agorot: 1250, in_stock: true }])[0].price).toBe("12.5");
  });
});

describe("JSON-LD offers per variant (MEH-3617)", () => {
  const producer = (variants) => ({
    id: 42,
    slug: "s",
    name: "מאפייה",
    city: "חיפה",
    products: [{ id: P, name: "עוגה", price_min: 60, price_max: 60, variants }],
  });
  const offers = (p) => {
    const graph = buildJsonLd(p)["@graph"] ?? [buildJsonLd(p)];
    return graph.find((n) => n.hasOfferCatalog).hasOfferCatalog.itemListElement;
  };

  it("0 or 1 variant: one offer for the product, as before", () => {
    expect(offers(producer([]))).toHaveLength(1);
    expect(offers(producer([{ id: S, name: "x", price_agorot: 100, in_stock: true }]))).toHaveLength(1);
  });

  it("many: one offer per variant, at its own price or the product's", () => {
    const list = offers(producer([
      { id: S, name: "קטנה", price_agorot: 4000, in_stock: true },
      { id: L, name: "גדולה", price_agorot: null, in_stock: false },
    ]));
    expect(list.map((o) => o.itemOffered.name)).toEqual(["עוגה · קטנה", "עוגה · גדולה"]);
    expect(list.map((o) => o.priceSpecification.minPrice)).toEqual(["40", "60"]);
    expect(list[1].availability).toBe("https://schema.org/OutOfStock");
  });

  it("MEH-3973: no price anywhere → a bare Product, but an out-of-stock variant stays an Offer", () => {
    const p = producer([
      { id: S, name: "קטנה", price_agorot: null, in_stock: true },
      { id: L, name: "גדולה", price_agorot: null, in_stock: false },
    ]);
    p.products[0].price_min = null;
    p.products[0].price_max = null;
    const [small, large] = offers(p);
    expect(small["@type"]).toBe("Product");
    expect(small.name).toBe("עוגה · קטנה");
    expect(large["@type"]).toBe("Offer");
    expect(large.priceSpecification).toBeUndefined();
    expect(large.availability).toBe("https://schema.org/OutOfStock");
  });
});
