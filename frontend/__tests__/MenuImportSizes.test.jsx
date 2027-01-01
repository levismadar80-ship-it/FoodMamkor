/**
 * MEH-4554 — a menu product sold in sizes (yamit-desserts, live 10/12:
 * «מארז 6 יח' 50 · מארז 8 יח' 60»). Cells: 0 sizes (no list, nothing sent),
 * 2 sizes (list with prices, both sent), 3 → 2 (price follows the sizes
 * left), 2 → 1 (no choice left: the size left is the product price). Rendered with the real he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import MenuImport from "@/components/MenuImport";
import { heFmt } from "./helpers/he-format";

/** The file field of the menu row, which opens first (MEH-4821). */
function menuFile() {
  if (!screen.queryByTestId("menu-panel")) fireEvent.click(screen.getByTestId("menu-entry"));
  return screen.getByTestId("menu-file-input");
}

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/menu-image", () => ({ shrinkMenuImage: async (f) => f }));

const M = he.settings.products.menu_import;
// The count strings are ICU plurals; format them with next-intl itself.
const tMenu = createTranslator({ locale: "he", messages: he, namespace: "settings.products.menu_import" });
const icu = (key, count) => tMenu(key, { count });
const V = he.product_variants;
const SIZES = [{ name: "מארז 6 יח'", price: "50.00" }, { name: "מארז 8 יח'", price: "60.00" }];
const row = (extra = {}) => ({ name: "מארז מקרונים", description: null, section: null, price_min: "50.00",
  price_max: "60.00", price_unit: "unit", uncertain: [], variants: [], ...extra });

async function readMenu(rows) {
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <MenuImport productCount={0} onPublished={vi.fn()} hidden={false} />
    </NextIntlClientProvider>,
  );
  api.post.mockResolvedValueOnce({ data: { rows } });
  const file = new File(["x"], "menu.jpg", { type: "image/jpeg" });
  fireEvent.change(menuFile(), { target: { files: [file] } });
  await screen.findByTestId("menu-review");
}

async function publish() {
  api.post.mockResolvedValueOnce({ data: { created: 1, skipped_duplicates: [] } });
  fireEvent.click(screen.getByRole("button", { name: icu("publish", 1) }));
  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
  return api.post.mock.calls[1][1].products[0];
}

beforeEach(() => vi.clearAllMocks());

describe("menu sizes", () => {
  it("no sizes: no list, and the row is sent without variants", async () => {
    await readMenu([row()]);
    expect(screen.queryByTestId("menu-row-sizes")).toBeNull();
    expect(await publish()).not.toHaveProperty("variants");
  });

  it("two sizes: both shown with their price, both sent", async () => {
    await readMenu([row({ variants: SIZES })]);
    const list = screen.getByTestId("menu-row-sizes");
    expect(list).toHaveTextContent(V.list_title);
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(list).toHaveTextContent("מארז 8 יח'");
    expect(list).toHaveTextContent("60");
    expect((await publish()).variants).toEqual([
      { name: "מארז 6 יח'", price: 50 }, { name: "מארז 8 יח'", price: 60 }]);
  });

  it("three sizes, one removed: it is not sent and the price follows the rest", async () => {
    const three = [...SIZES, { name: "מארז 12 יח'", price: "85.00" }];
    await readMenu([row({ price_max: "85.00", variants: three })]);
    fireEvent.click(screen.getByRole("button", { name: heFmt(V.remove, { name: "מארז 12 יח'" }) }));
    expect(within(screen.getByTestId("menu-row-sizes")).getAllByRole("listitem")).toHaveLength(2);
    const sent = await publish();
    expect(sent.variants).toEqual([{ name: "מארז 6 יח'", price: 50 }, { name: "מארז 8 יח'", price: 60 }]);
    expect([sent.price_min, sent.price_max]).toEqual([50, 60]);
  });

  it("two sizes, one removed: no choice is left, the size left is the product price", async () => {
    await readMenu([row({ variants: SIZES })]);
    fireEvent.click(screen.getByRole("button", { name: heFmt(V.remove, { name: "מארז 6 יח'" }) }));
    expect(screen.queryByTestId("menu-row-sizes")).toBeNull();
    const sent = await publish();
    expect(sent).not.toHaveProperty("variants");
    expect([sent.price_min, sent.price_max]).toEqual([60, null]);
  });
});
