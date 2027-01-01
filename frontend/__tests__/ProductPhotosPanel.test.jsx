/**
 * MEH-4467 — the products without a photo, at the top of the owner's products
 * card. Cells: 0 / 1 / 2 / many missing, each closed and open, plus a photo
 * that goes in, one that fails, and a product customers don't see.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";

vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const P = he.settings.products;
const T = P.photos;
const URL_NEW = "https://res.cloudinary.com/x/new.jpg";
const product = (id, extra = {}) => ({ id, name: `מוצר ${id}`, price_min: 20, price_max: null, image_url: null, ...extra });

async function renderWith(products, props = {}) {
  api.get.mockResolvedValue({ data: products });
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProductsSection {...props} />
    </NextIntlClientProvider>,
  );
  await screen.findByRole("button", { name: P.add_cta });
}
const panel = () => screen.queryByTestId("product-photos");
const rows = () => screen.queryAllByTestId("product-photos-row");
const pick = (name) =>
  fireEvent.change(screen.getByLabelText(`${he.producer.posts.image_cta}: ${name}`), { target: { files: [new File(["x"], "p.png", { type: "image/png" })] } });

beforeEach(() => vi.clearAllMocks());

describe("ProductPhotosPanel", () => {
  it.each([
    [1, "למוצר אחד עוד אין תמונה."],
    [2, "לשני מוצרים עוד אין תמונה."],
    [4, "ל-4 מוצרים עוד אין תמונה."],
  ])("%i missing: closed says how many, open lists them", async (n, line) => {
    await renderWith([product(99, { image_url: URL_NEW }), ...Array.from({ length: n }, (_, i) => product(i + 1))]);
    expect(within(panel()).getByText(line)).toBeInTheDocument();
    expect(rows()).toHaveLength(0);
    fireEvent.click(within(panel()).getByRole("button", { name: T.open }));
    expect(rows()).toHaveLength(n);
    fireEvent.click(within(panel()).getByRole("button", { name: he.common.aria.close }));
    expect(rows()).toHaveLength(0);
  });

  it("nothing missing: not shown", async () => {
    await renderWith([product(1, { image_url: URL_NEW })]);
    expect(panel()).toBeNull();
  });

  it("nothing missing, opened by the link: says every product has a photo", async () => {
    await renderWith([product(1, { image_url: URL_NEW })], { photosAsked: true });
    expect(within(panel()).getByText(T.all_done)).toBeInTheDocument();
  });

  it("opened by the link on a live shop: the list, and that a photo shows at once", async () => {
    await renderWith([product(1), product(2)], { photosAsked: true, live: true });
    expect(rows()).toHaveLength(2);
    expect(screen.getByTestId("product-photos-count")).toHaveTextContent(T.live_note);
  });

  it("a shop that is not public yet makes no such promise", async () => {
    await renderWith([product(1)], { photosAsked: true });
    expect(screen.getByTestId("product-photos-count")).not.toHaveTextContent(T.live_note);
  });

  it("does not ask for a photo of a product customers don't see", async () => {
    await renderWith([product(1, { hidden_by_admin_at: "2026-12-01T00:00:00Z" }), product(2, { available_until: "2020-01-01" })]);
    expect(panel()).toBeNull();
  });

  it("a photo goes in: saved alone, the row stays with «החלפה»", async () => {
    await renderWith([product(1), product(2)], { photosAsked: true });
    api.post.mockResolvedValueOnce({ data: { url: URL_NEW } });
    api.put.mockResolvedValueOnce({ data: product(1, { image_url: URL_NEW }) });
    pick("מוצר 1");
    expect(await screen.findByLabelText(`${T.replace}: מוצר 1`)).toBeInTheDocument();
    expect(api.put).toHaveBeenCalledWith("/producers/me/products/1", { image_url: URL_NEW, seen: { image_url: null } });
    expect(rows()).toHaveLength(2);
    expect(screen.getByTestId("product-photos-count")).toHaveTextContent("למוצר אחד עוד אין תמונה.");
  });

  it("the save fails: the row says so and can be tried again", async () => {
    await renderWith([product(1)], { photosAsked: true });
    api.post.mockResolvedValueOnce({ data: { url: URL_NEW } });
    api.put.mockRejectedValueOnce(new Error("boom"));
    pick("מוצר 1");
    expect(await screen.findByText(P.errors.upload_failed_fallback)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(`${he.producer.posts.image_cta}: מוצר 1`)).toBeEnabled());
  });

  it("steps aside while a product form is open", async () => {
    await renderWith([product(1)], { photosAsked: true });
    fireEvent.click(screen.getByRole("button", { name: P.add_cta }));
    expect(panel()).not.toBeVisible();
  });
});
