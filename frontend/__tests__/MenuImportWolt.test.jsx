/**
 * MEH-4590 — «ייבוא מאפליקציית הזמנות» and reading more than five files.
 * Matrix (5-state rule): the Wolt panel closed / open; a read that finds 0, 1
 * and many rows; rows repeated across reads merged; one read of three failing;
 * more than 20 files. Rendered with the real he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import MenuImport from "@/components/MenuImport";
import { mergeMenuRows, menuBatches } from "@/lib/menu-batches";

const W = he.screenshot_import.ways;

/** The file field of the menu row, which opens first (MEH-4821). */
function menuFile() {
  if (!screen.queryByTestId("menu-panel")) fireEvent.click(screen.getByTestId("menu-entry"));
  return screen.getByTestId("menu-file-input");
}

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/menu-image", () => ({ shrinkMenuImage: async (f) => f }));

const M = he.settings.products.menu_import;
const S = he.screenshot_import; // MEH-4590: shared with the signup opener
const tMenu = createTranslator({ locale: "he", messages: he, namespace: "settings.products.menu_import" });
const row = (name, price = "30.00") => ({ name, description: null, section: null, price_min: price,
  price_max: null, price_unit: "unit", uncertain: [], variants: [] });
const shots = (n) => Array.from({ length: n }, (_, i) => new File(["x"], `s${i}.png`, { type: "image/png" }));

function mount(productCount = 0) {
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <MenuImport productCount={productCount} onPublished={vi.fn()} />
    </NextIntlClientProvider>,
  );
}

function openWolt() {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${W.wolt_title}`) }));
  return screen.getByTestId("wolt-panel");
}

beforeEach(() => vi.clearAllMocks());

describe("«ייבוא מאפליקציית הזמנות» entry", () => {
  it("closed: one row beside the menu row, no panel, on the strip and on the button row", () => {
    mount(0);
    const btn = screen.getByRole("button", { name: new RegExp(`^${W.wolt_title}`) });
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("wolt-panel")).toBeNull();
    expect(within(screen.getByTestId("menu-strip")).getByRole("button", { name: new RegExp(`^${W.menu_title}`) })).toBeInTheDocument();
  });

  it("3+ products: the Wolt button sits on the button row too", () => {
    mount(5);
    expect(within(screen.getByTestId("menu-button")).getByRole("button", { name: new RegExp(`^${W.wolt_title}`) })).toBeInTheDocument();
  });

  it("open: says how to screenshot, picks images only, and has no link field", () => {
    mount(0);
    const panel = openWolt();
    expect(screen.getByRole("button", { name: new RegExp(`^${W.wolt_title}`) })).toHaveAttribute("aria-expanded", "true");
    expect(panel).toHaveTextContent(S.wolt_how);
    expect(within(panel).getByRole("button", { name: S.pick })).toBeInTheDocument();
    expect(screen.getByTestId("wolt-file-input")).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");
    // Our server never fetches Wolt: nothing on the screen takes a URL.
    expect(within(panel).queryByRole("textbox")).toBeNull();
  });

  it("open → closed again on a second click", () => {
    mount(0);
    openWolt();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${W.wolt_title}`) }));
    expect(screen.queryByTestId("wolt-panel")).toBeNull();
  });
});

describe("Wolt screenshots → review", () => {
  it("sends source=wolt with the screenshots, and the review shows the price and photo notes", async () => {
    mount(0);
    openWolt();
    api.post.mockResolvedValueOnce({ data: { rows: [row("פיצה מרגריטה", "58.00")] } });
    fireEvent.change(screen.getByTestId("wolt-file-input"), { target: { files: shots(3) } });
    await screen.findByTestId("menu-review");
    const fd = api.post.mock.calls[0][1];
    expect(fd.get("source")).toBe("wolt");
    expect(fd.getAll("files")).toHaveLength(3);
    const notes = screen.getByTestId("wolt-notes");
    expect(notes).toHaveTextContent(M.wolt_prices);
    expect(notes).toHaveTextContent(M.photos_note);
    expect(screen.getAllByTestId("menu-row")).toHaveLength(1);
  });

  it("a plain menu upload sends no source and shows no Wolt notes", async () => {
    mount(0);
    api.post.mockResolvedValueOnce({ data: { rows: [row("לחם")] } });
    fireEvent.change(menuFile(), { target: { files: shots(1) } });
    await screen.findByTestId("menu-review");
    expect(api.post.mock.calls[0][1].get("source")).toBeNull();
    expect(screen.queryByTestId("wolt-notes")).toBeNull();
  });

  it("0 rows: the read failed line, no review", async () => {
    mount(0);
    openWolt();
    api.post.mockResolvedValueOnce({ data: { rows: [] } });
    fireEvent.change(screen.getByTestId("wolt-file-input"), { target: { files: shots(2) } });
    expect(await screen.findByText(M.failed)).toBeInTheDocument();
    expect(screen.queryByTestId("menu-review")).toBeNull();
  });

  it("12 screenshots: three reads of 5/5/2, rows from all, a repeated product merged and counted", async () => {
    mount(0);
    openWolt();
    api.post
      .mockResolvedValueOnce({ data: { rows: [row("פיצה מרגריטה"), row("פוקאצ'ה")] } })
      .mockResolvedValueOnce({ data: { rows: [row("פיצה  מרגריטה"), row("סלט יווני")] } })
      .mockResolvedValueOnce({ data: { rows: [row("טירמיסו")] } });
    fireEvent.change(screen.getByTestId("wolt-file-input"), { target: { files: shots(12) } });
    await screen.findByTestId("menu-review");
    expect(api.post.mock.calls.map((c) => c[1].getAll("files").length)).toEqual([5, 5, 2]);
    expect(screen.getAllByTestId("menu-row")).toHaveLength(4);
    expect(screen.getByTestId("menu-merged")).toHaveTextContent(tMenu("merged", { count: 1 }));
    expect(screen.queryByTestId("menu-partial")).toBeNull();
  });

  it("one read of three fails: the rows of the other two stay, with the partial line", async () => {
    mount(0);
    openWolt();
    api.post
      .mockResolvedValueOnce({ data: { rows: [row("א1")] } })
      .mockRejectedValueOnce({ response: { status: 503 } })
      .mockResolvedValueOnce({ data: { rows: [row("ב2")] } });
    fireEvent.change(screen.getByTestId("wolt-file-input"), { target: { files: shots(11) } });
    await screen.findByTestId("menu-review");
    expect(screen.getAllByTestId("menu-row")).toHaveLength(2);
    expect(screen.getByTestId("menu-partial")).toHaveTextContent(M.partial);
  });

  it("25 files: only the first 20 are read (four reads), and the review says so", async () => {
    mount(0);
    openWolt();
    for (let i = 0; i < 4; i += 1) api.post.mockResolvedValueOnce({ data: { rows: [row(`מוצר ${i}`)] } });
    fireEvent.change(screen.getByTestId("wolt-file-input"), { target: { files: shots(25) } });
    await screen.findByTestId("menu-review");
    expect(api.post).toHaveBeenCalledTimes(4);
    expect(screen.getByTestId("menu-capped")).toHaveTextContent(M.capped);
  });
});

describe("diet labels written on the menu (MEH-4590)", () => {
  it("offers the labels unticked, only the one the owner ticks is published; a row with none shows no chips", async () => {
    mount(0);
    api.post
      .mockResolvedValueOnce({ data: { rows: [{ ...row("קציצות עדשים", "48.00"), diet: ["vegan", "gluten_free"] }, row("שקשוקה")] } })
      .mockResolvedValueOnce({ data: { created: 2, skipped_duplicates: [] } });
    fireEvent.change(menuFile(), { target: { files: shots(1) } });
    await screen.findByTestId("menu-review");
    const [lentils, shakshuka] = screen.getAllByTestId("menu-row");
    expect(within(shakshuka).queryByTestId("menu-row-diet")).toBeNull();
    const diet = within(lentils).getByTestId("menu-row-diet");
    const vegan = within(diet).getByRole("button", { name: he.settings.products.form.diet_vegan });
    const gluten = within(diet).getByRole("button", { name: he.settings.products.form.diet_gluten_free });
    expect(vegan).toHaveAttribute("aria-pressed", "false");
    expect(gluten).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(vegan);
    expect(vegan).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: tMenu("publish", { count: 2 }) }));
    await vi.waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    const [first, second] = api.post.mock.calls[1][1].products;
    expect(first).toMatchObject({ name: "קציצות עדשים", is_vegan: true });
    expect(first).not.toHaveProperty("is_gluten_free");
    expect(Object.keys(second).some((k) => k.startsWith("is_"))).toBe(false);
  });
});

describe("menu-batches", () => {
  it("a product cut off in one screenshot and whole in the next keeps the whole row and both copies' labels", () => {
    const cut = { name: "פיצה", price_min: null, uncertain: ["price"], diet: ["vegan"] };
    const whole = { name: "פיצה ", price_min: "58.00", uncertain: [], diet: [] };
    const { rows, merged } = mergeMenuRows([[cut], [whole]]);
    expect(merged).toBe(1);
    expect(rows).toEqual([{ ...whole, diet: ["vegan"] }]);
  });

  it("splits by five and stops at twenty", () => {
    expect(menuBatches(shots(0))).toEqual([]);
    expect(menuBatches(shots(1)).map((b) => b.length)).toEqual([1]);
    expect(menuBatches(shots(23)).map((b) => b.length)).toEqual([5, 5, 5, 5]);
  });

  it("merges by the server's name rule (spaces and case), keeping the first row read", () => {
    const { rows, merged } = mergeMenuRows([[{ name: "Bagel", p: 1 }], [{ name: " bagel ", p: 2 }, { name: "בייגל" }]]);
    expect(rows).toEqual([{ name: "Bagel", p: 1 }, { name: "בייגל" }]);
    expect(merged).toBe(1);
  });
});

describe("rows read at signup (MEH-4590)", () => {
  it("open in review with the Wolt prices line and the partial-read line the signup read reported", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <MenuImport productCount={0} onPublished={vi.fn()} initialRows={[row("חלה")]}
          initialSource="wolt" initialReadInfo={{ merged: 0, failed: true, capped: false }} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("menu-review")).toHaveTextContent(M.wolt_prices);
    expect(screen.getByTestId("menu-partial")).toHaveTextContent(tMenu("partial"));
    expect(screen.queryByTestId("menu-capped")).toBeNull();
  });

  it("rows from a site or a menu photo show neither line", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <MenuImport productCount={0} onPublished={vi.fn()} initialRows={[row("חלה")]} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("menu-review")).not.toHaveTextContent(M.wolt_prices);
    expect(screen.queryByTestId("menu-partial")).toBeNull();
  });
});
