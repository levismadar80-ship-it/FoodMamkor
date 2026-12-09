/**
 * MEH-3926 + MEH-3943 — on the admin edit page, every product of a live page
 * (an owned one included) gets «מחיר» and «הסתרה מהעמוד».
 *
 * Contract:
 *   - Owned page (AdminProductImagesPanel): 1 and many rows each carry both
 *     controls; a hidden product (from `hidden_products`) is listed, marked,
 *     with «החזרה לעמוד».
 *   - Hide: PUT …/hidden {hidden:true}; the row is marked only after the
 *     server answered; a server error keeps it unmarked and says so.
 *   - Price: closed → open shows «מ-» / «עד» prefilled; «שמירה» PUTs the
 *     numbers; «בלי מחיר» PUTs nulls; «עד» without «מ-» never reaches the server.
 *   - DraftProductsPanel: hide only on a live page, never on a draft.
 *   - The owner's dashboard row says the team hid it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import AdminProductImagesPanel from "@/components/admin/AdminProductImagesPanel";
import DraftProductsPanel from "@/components/admin/DraftProductsPanel";

// The «מבית» picker in each row reads its suggestions as the admin.
const adminAuth = { user: { role: "admin" }, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => adminAuth }));

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn(), patch: vi.fn() },
}));

const T = he.admin.producers.draft_products;
const F = he.settings.products.form;
const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );

const bread = { id: "b5e1c2d3-4f5a-4b6c-8d7e-9f0a1b2c3d4e", name: "לחם מחמצת", price_min: "32.00", price_max: null, price_unit: "unit" };
const addon = { id: "c6f2d3e4-5a6b-4c7d-8e9f-0a1b2c3d4e5f", name: "תוספת ללחם", price_min: "5.00", price_max: null, price_unit: "unit" };
const HIDDEN_AT = "2026-12-09T21:00:00Z";

beforeEach(() => vi.clearAllMocks());

describe("owned page rows", () => {
  it("1 row: price and hide controls", () => {
    wrap(<AdminProductImagesPanel producerId="p-1" initialProducts={[bread]} />);
    const row = screen.getByTestId("admin-product-images-row");
    expect(within(row).getByTestId("admin-product-price")).toHaveTextContent(T.price);
    expect(within(row).getByTestId("admin-product-hide")).toHaveTextContent(T.hide);
    expect(within(row).queryByTestId("admin-product-hidden-badge")).not.toBeInTheDocument();
  });

  it("many rows, one hidden: it is listed, marked, with «החזרה לעמוד»", () => {
    wrap(
      <AdminProductImagesPanel
        producerId="p-1"
        initialProducts={[bread, { ...addon, hidden_by_admin_at: HIDDEN_AT }]}
      />,
    );
    const rows = screen.getAllByTestId("admin-product-images-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByTestId("admin-product-hide")).toBeInTheDocument();
    expect(within(rows[1]).getByTestId("admin-product-hidden-badge")).toHaveTextContent(T.hidden_badge);
    expect(within(rows[1]).getByTestId("admin-product-show")).toHaveTextContent(T.show);
  });

  it("hide: PUT {hidden:true}, the row is marked after the answer", async () => {
    api.put.mockResolvedValueOnce({ data: { ...addon, hidden_by_admin_at: HIDDEN_AT } });
    wrap(<AdminProductImagesPanel producerId="p-1" initialProducts={[addon]} />);
    fireEvent.click(screen.getByTestId("admin-product-hide"));
    await screen.findByTestId("admin-product-hidden-badge");
    expect(api.put).toHaveBeenCalledWith(`/admin/producers/p-1/products/${addon.id}/hidden`, { hidden: true });
    expect(screen.getByTestId("admin-product-show")).toBeInTheDocument();
  });

  it("show again: PUT {hidden:false}, the mark goes", async () => {
    api.put.mockResolvedValueOnce({ data: { ...addon, hidden_by_admin_at: null } });
    wrap(<AdminProductImagesPanel producerId="p-1" initialProducts={[{ ...addon, hidden_by_admin_at: HIDDEN_AT }]} />);
    fireEvent.click(screen.getByTestId("admin-product-show"));
    await screen.findByTestId("admin-product-hide");
    expect(api.put).toHaveBeenCalledWith(`/admin/producers/p-1/products/${addon.id}/hidden`, { hidden: false });
    expect(screen.queryByTestId("admin-product-hidden-badge")).not.toBeInTheDocument();
  });

  it("hide fails: the row stays unmarked and the error shows", async () => {
    api.put.mockRejectedValueOnce({ response: { status: 500, data: {} } });
    wrap(<AdminProductImagesPanel producerId="p-1" initialProducts={[addon]} />);
    fireEvent.click(screen.getByTestId("admin-product-hide"));
    await screen.findByTestId("admin-product-hide-error");
    expect(screen.queryByTestId("admin-product-hidden-badge")).not.toBeInTheDocument();
  });
});

describe("price editor", () => {
  it("closed → open prefilled; save sends the numbers and closes", async () => {
    api.put.mockResolvedValueOnce({ data: { ...bread, price_min: "40.00", price_max: null } });
    wrap(<AdminProductImagesPanel producerId="p-1" initialProducts={[bread]} />);
    expect(screen.queryByTestId("admin-product-price-form")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("admin-product-price"));
    const min = screen.getByLabelText(new RegExp(F.price_min_label));
    expect(min).toHaveValue(32);
    fireEvent.change(min, { target: { value: "40" } });
    fireEvent.click(screen.getByTestId("admin-product-price-save"));
    await waitFor(() => expect(screen.queryByTestId("admin-product-price-form")).not.toBeInTheDocument());
    expect(api.put).toHaveBeenCalledWith(`/admin/producers/p-1/products/${bread.id}/price`, {
      price_min: 40,
      price_max: null,
    });
    expect(screen.getByTestId("admin-product-images-row")).toHaveTextContent("40");
  });

  it("«בלי מחיר» sends nulls", async () => {
    api.put.mockResolvedValueOnce({ data: { ...bread, price_min: null, price_max: null } });
    wrap(<AdminProductImagesPanel producerId="p-1" initialProducts={[bread]} />);
    fireEvent.click(screen.getByTestId("admin-product-price"));
    fireEvent.click(screen.getByTestId("admin-product-price-clear"));
    await waitFor(() => expect(api.put).toHaveBeenCalledTimes(1));
    expect(api.put).toHaveBeenCalledWith(`/admin/producers/p-1/products/${bread.id}/price`, {
      price_min: null,
      price_max: null,
    });
  });

  it("«עד» without «מ-» never reaches the server", () => {
    wrap(<AdminProductImagesPanel producerId="p-1" initialProducts={[{ ...bread, price_min: null }]} />);
    fireEvent.click(screen.getByTestId("admin-product-price"));
    fireEvent.change(screen.getByLabelText(new RegExp(F.price_max_label)), { target: { value: "30" } });
    fireEvent.click(screen.getByTestId("admin-product-price-save"));
    expect(api.put).not.toHaveBeenCalled();
    expect(screen.getByTestId("admin-product-price-form")).toBeInTheDocument();
  });
});

describe("ownerless panel", () => {
  it("live page: hide is offered; draft page: it is not", () => {
    const { unmount } = wrap(<DraftProductsPanel producerId="d-1" initialProducts={[bread]} live />);
    expect(screen.getByTestId("admin-product-hide")).toBeInTheDocument();
    expect(screen.getByTestId("admin-product-price")).toBeInTheDocument();
    unmount();
    wrap(<DraftProductsPanel producerId="d-1" initialProducts={[bread]} />);
    expect(screen.queryByTestId("admin-product-hide")).not.toBeInTheDocument();
    expect(screen.getByTestId("admin-product-price")).toBeInTheDocument();
  });
});
