/**
 * MEH-4554 — the admin fixes a product's sizes from the business's edit page.
 *
 * Contract:
 *   - The «אפשרויות» button shows on every product row of both admin
 *     panels: DraftProductsPanel (ownerless page) and
 *     AdminProductImagesPanel (owned page).
 *   - Closed by default; opens the owner's editor inline; closes again.
 *     (0 / 1 / many) × (closed / open), and unsaved rows survive a close.
 *   - The label counts the sizes: 0 → no count, 1 and many → «(n)».
 *   - Saving PUTs the whole list to /products/{id}/variants and the new
 *     count shows on the button, on both panels. A failed save shows the
 *     server's detail and keeps the old count.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import AdminProductSizesButton from "@/components/admin/AdminProductSizesButton";
import DraftProductsPanel from "@/components/admin/DraftProductsPanel";
import AdminProductImagesPanel from "@/components/admin/AdminProductImagesPanel";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useParams: () => ({ id: "p-9" }),
}));
// One stable object, as in AdminDraftProducts.test.jsx.
const adminAuth = { user: { role: "admin" }, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => adminAuth }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn(), patch: vi.fn() },
}));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn() } }));

const V = he.product_variants;
const PID = "0a000000-0000-4000-8000-00000000000a";
const SMALL = { id: "05000000-0000-4000-8000-000000000005", name: "מארז 6 יח'", price_agorot: 5000, in_stock: true };
const BIG = { id: "06000000-0000-4000-8000-000000000006", name: "מארז 8 יח'", price_agorot: 6000, in_stock: true };

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  vi.mocked(api.put).mockReset();
});

describe("AdminProductSizesButton (MEH-4554)", () => {
  const open = () => {
    const btn = screen.getByTestId("admin-product-sizes");
    fireEvent.click(btn);
    return btn;
  };
  const editor = () => screen.getByTestId("admin-product-sizes-editor");

  it("0 sizes: closed, the label has no count; open shows an empty editor", () => {
    wrap(<AdminProductSizesButton product={{ id: PID, name: "מאפינס", variants: [] }} onSaved={() => {}} />);
    const btn = screen.getByTestId("admin-product-sizes");
    expect(btn.textContent).toBe(V.list_title);
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(btn.getAttribute("aria-label")).toBe(`${V.list_title}: מאפינס`);
    expect(editor().hidden).toBe(true);
    open();
    expect(editor().hidden).toBe(false);
    expect(within(editor()).queryAllByTestId("product-variant-edit-row")).toHaveLength(0);
  });

  it("1 size: «(1)» closed, one row open", () => {
    wrap(<AdminProductSizesButton product={{ id: PID, name: "מאפינס", variants: [SMALL] }} onSaved={() => {}} />);
    expect(screen.getByTestId("admin-product-sizes").textContent).toBe(`${V.list_title} (1)`);
    expect(editor().hidden).toBe(true);
    open();
    expect(within(editor()).getAllByTestId("product-variant-edit-row")).toHaveLength(1);
  });

  it("many sizes: «(2)» and the count in the accessible name; open, then closed again", () => {
    wrap(<AdminProductSizesButton product={{ id: PID, name: "מאפינס", variants: [SMALL, BIG] }} onSaved={() => {}} />);
    const btn = open();
    expect(btn.textContent).toBe(`${V.list_title} (2)`);
    expect(btn.getAttribute("aria-label")).toBe(`${V.list_title} (2): מאפינס`);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(btn.getAttribute("aria-controls")).toBe(editor().id);
    expect(within(editor()).getAllByTestId("product-variant-edit-row")).toHaveLength(2);
    fireEvent.click(btn);
    expect(editor().hidden).toBe(true);
  });

  it("a row typed and not saved survives closing and reopening", () => {
    wrap(<AdminProductSizesButton product={{ id: PID, name: "מאפינס", variants: [] }} onSaved={() => {}} />);
    const btn = open();
    fireEvent.click(within(editor()).getByTestId("product-variant-add"));
    fireEvent.change(within(editor()).getAllByRole("textbox")[0], { target: { value: "קטנה" } });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(within(editor()).getAllByRole("textbox")[0].value).toBe("קטנה");
  });
});

describe("the admin panels carry the sizes button (MEH-4554)", () => {
  const product = { id: PID, name: "מאפינס", price_min: "50.00", price_max: null, price_unit: "יחידה", variants: [] };

  it("ownerless page: saving the sizes PUTs the list and updates the row", async () => {
    vi.mocked(api.put).mockResolvedValue({ data: { variants: [SMALL, BIG] } });
    wrap(<DraftProductsPanel producerId="p-9" initialProducts={[product]} live />);
    const row = screen.getByTestId("draft-product-row");
    fireEvent.click(within(row).getByTestId("admin-product-sizes"));
    fireEvent.click(within(row).getByTestId("product-variant-add"));
    fireEvent.click(within(row).getByTestId("product-variant-add"));
    const boxes = within(row).getAllByRole("textbox").filter((b) => b.closest("[data-testid='product-variant-edit-row']"));
    fireEvent.change(boxes[0], { target: { value: SMALL.name } });
    fireEvent.change(boxes[1], { target: { value: "50" } });
    fireEvent.change(boxes[2], { target: { value: BIG.name } });
    fireEvent.change(boxes[3], { target: { value: "60" } });
    fireEvent.click(within(row).getByTestId("product-variant-save"));
    await waitFor(() =>
      expect(within(row).getByTestId("admin-product-sizes").textContent).toBe(`${V.list_title} (2)`),
    );
    expect(api.put).toHaveBeenCalledWith(`/products/${PID}/variants`, {
      seen: { variants: [] },
      variants: [
        { name: SMALL.name, price_agorot: 5000, in_stock: true },
        { name: BIG.name, price_agorot: 6000, in_stock: true },
      ],
    });
  });

  it("owned page: each row has the button, and a save updates that row only", async () => {
    vi.mocked(api.put).mockResolvedValue({ data: { variants: [SMALL] } });
    const other = { ...product, id: "0b000000-0000-4000-8000-00000000000b", name: "עוגיות" };
    wrap(<AdminProductImagesPanel producerId="p-9" initialProducts={[product, other]} />);
    const rows = screen.getAllByTestId("admin-product-images-row");
    expect(rows).toHaveLength(2);
    rows.forEach((r) => expect(within(r).getByTestId("admin-product-sizes")).toBeTruthy());
    fireEvent.click(within(rows[0]).getByTestId("admin-product-sizes"));
    fireEvent.click(within(rows[0]).getByTestId("product-variant-add"));
    fireEvent.change(within(rows[0]).getAllByRole("textbox")[0], { target: { value: SMALL.name } });
    fireEvent.click(within(rows[0]).getByTestId("product-variant-save"));
    await waitFor(() =>
      expect(within(rows[0]).getByTestId("admin-product-sizes").textContent).toBe(`${V.list_title} (1)`),
    );
    expect(within(rows[1]).getByTestId("admin-product-sizes").textContent).toBe(V.list_title);
  });

  it("a failed save shows the server's detail and keeps the old count", async () => {
    vi.mocked(api.put).mockRejectedValue({ response: { data: { detail: "מוצר לא נמצא" } } });
    wrap(<DraftProductsPanel producerId="p-9" initialProducts={[{ ...product, variants: [SMALL] }]} live />);
    const row = screen.getByTestId("draft-product-row");
    fireEvent.click(within(row).getByTestId("admin-product-sizes"));
    fireEvent.click(within(row).getByTestId("product-variant-save"));
    await waitFor(() => expect(within(row).getByText("מוצר לא נמצא")).toBeTruthy());
    expect(within(row).getByTestId("admin-product-sizes").textContent).toBe(`${V.list_title} (1)`);
  });
});
