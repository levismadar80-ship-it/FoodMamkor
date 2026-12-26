/**
 * MEH-3430 — «העלאת תפריט» as mounted in the products card: the strip at 0
 * products, the button at 3, and it steps aside while the add-product form is
 * open (review 18/11: the placement was only tested on MenuImport alone).
 *
 * REUSES: __tests__/ProductsSectionEmptyState.test.jsx (render harness).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";
import { claimPendingImport, readPendingImport, savePendingImport } from "@/lib/signup-import";

// MEH-4281: the reach line reads its own API under AuthProvider; its own test is AlertReachLine.test.jsx.
vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/menu-image", () => ({ shrinkMenuImage: async (f) => f }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const P = he.settings.products;
const product = (id) => ({ id, name: `מוצר ${id}`, price_min: 10 });

function renderSection(props = {}) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProductsSection {...props} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe("ProductsSection × MenuImport (MEH-3430)", () => {
  it("0 products: the strip, and it steps aside while the add form is open", async () => {
    api.get.mockResolvedValue({ data: [] });
    renderSection();
    expect(await screen.findByTestId("menu-strip")).toBeInTheDocument();
    fireEvent.click(screen.getByText(P.empty.cta));
    expect(screen.queryByTestId("menu-strip")).toBeNull();
  });

  it("3 products: the button, not the strip", async () => {
    api.get.mockResolvedValue({ data: [product(1), product(2), product(3)] });
    renderSection();
    expect(await screen.findByTestId("menu-button")).toBeInTheDocument();
    expect(screen.queryByTestId("menu-strip")).toBeNull();
  });

  it("a failed product load: no menu entry point either", async () => {
    api.get.mockRejectedValue(new Error("down"));
    renderSection();
    expect(await screen.findByTestId("products-load-error")).toBeInTheDocument();
    expect(screen.queryByTestId("menu-strip")).toBeNull();
    expect(screen.queryByTestId("menu-button")).toBeNull();
  });

  // MEH-4590: publishing reloads the list. The reload used to unmount the
  // import with its result, so nobody read what was added.
  it("after a publish the result stays on screen while and after the list reloads", async () => {
    api.get.mockResolvedValue({ data: [product(1), product(2), product(3)] });
    const read = { name: "עוגת גבינה", description: null, section: null, price_min: "45.00", price_max: null,
      price_unit: "unit", uncertain: [], variants: [] };
    api.post
      .mockResolvedValueOnce({ data: { rows: [read], delivery: [] } })
      .mockResolvedValueOnce({ data: { created: 1, updated: 0, skipped_duplicates: [] } });
    renderSection();
    fireEvent.click(await screen.findByTestId("whatsapp-entry"));
    fireEvent.change(screen.getByTestId("whatsapp-file-input"), {
      target: { files: [new File(["x"], "a.png", { type: "image/png" })] },
    });
    await screen.findByTestId("menu-review");
    const reads = api.get.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /פרסום/ }));
    expect(await screen.findByTestId("menu-done")).toBeInTheDocument();
    await waitFor(() => expect(api.get.mock.calls.length).toBeGreaterThan(reads));
    await act(async () => {});
    expect(screen.getByTestId("menu-done")).toBeInTheDocument();
  });

  it("rows from signup: publishing them leaves the summary on the screen", async () => {
    localStorage.clear();
    savePendingImport({ rows: [{ name: "חלה", price_min: 20 }], consentedAt: "2026-12-21T08:00:00Z" });
    claimPendingImport("owner@example.com");
    api.get.mockResolvedValue({ data: [] });
    api.post.mockResolvedValue({ data: { created: 1, updated: 0, skipped_duplicates: [] } });
    renderSection({ accountEmail: "owner@example.com" });
    fireEvent.click(await screen.findByRole("button", { name: "פרסום מוצר אחד" }));
    expect(await screen.findByTestId("menu-done")).toBeInTheDocument();
    expect(readPendingImport()).toBeNull();
  });
});
