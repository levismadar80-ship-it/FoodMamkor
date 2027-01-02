/**
 * MEH-3430 — «העלאת תפריט». The matrix (5-state rule): products 0 / 2 / 3 →
 * strip, strip, button; review open with 1 row and with many; a row without a
 * price; the cap; a failed read; publish → the list reloads. Rendered with the
 * real he.json so the approved strings are read, not keys.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import MenuImport from "@/components/MenuImport";
import { shown } from "./helpers/shown-text";

const W = he.screenshot_import.ways;

/** The file field of the menu row, which opens first (MEH-4821). */
function menuFile() {
  if (!screen.queryByTestId("menu-panel")) fireEvent.click(screen.getByTestId("menu-entry"));
  return screen.getByTestId("menu-file-input");
}

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
// jsdom has no canvas: the helper returns the file untouched, as on a browser
// that cannot decode it.
vi.mock("@/lib/menu-image", () => ({ shrinkMenuImage: async (f) => f }));

const M = he.settings.products.menu_import;
// The count strings are ICU plurals; format them with next-intl itself.
const tMenu = createTranslator({ locale: "he", messages: he, namespace: "settings.products.menu_import" });
const icu = (key, count) => tMenu(key, { count });
// Prices arrive as strings: the API serialises Decimal ("32.00").
const row = (name, price = "30.00", extra = {}) => ({ name, description: null, section: null, price_min: price,
  price_max: null, price_unit: "unit", uncertain: [], ...extra });

const P = he.settings.products;

function mount(productCount = 0, hidden = false) {
  const onPublished = vi.fn();
  const ui = (h) => (
    <NextIntlClientProvider locale="he" messages={he}>
      <MenuImport productCount={productCount} onPublished={onPublished} hidden={h} />
    </NextIntlClientProvider>
  );
  const { rerender } = render(ui(hidden));
  onPublished.setHidden = (h) => rerender(ui(h));
  return onPublished;
}

async function upload(rows) {
  api.post.mockResolvedValueOnce({ data: { rows } });
  const file = new File(["x"], "menu.jpg", { type: "image/jpeg" });
  fireEvent.change(menuFile(), { target: { files: [file] } });
  if (rows.length) await screen.findByTestId("menu-review");
}

beforeEach(() => vi.clearAllMocks());

describe("MenuImport — where it shows (MEH-3430)", () => {
  it("0 products: the strip with its title, and the menu row closed", () => {
    mount(0);
    const strip = screen.getByTestId("menu-strip");
    expect(strip).toHaveTextContent(P.import_cta);
    // MEH-4821: one row for a photo, a PDF, an Excel file and a Google sheet.
    const entry = within(strip).getByTestId("menu-entry");
    expect(entry).toHaveTextContent(W.menu_title);
    expect(entry).toHaveTextContent(W.menu_body);
    expect(entry).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("list-sources")).toBeNull();
  });

  it("says where a file is sent above the buttons, since a picked file is sent at once", () => {
    mount(0);
    const notice = screen.getByTestId("menu-import-notice");
    expect(notice.compareDocumentPosition(screen.getAllByRole("button")[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("2 products: still the strip", () => {
    mount(2);
    expect(screen.getByTestId("menu-strip")).toBeInTheDocument();
  });

  it("3 products: the rows without the strip title", () => {
    mount(3);
    expect(screen.queryByTestId("menu-strip")).toBeNull();
    expect(screen.getByTestId("menu-button")).toHaveTextContent(W.menu_title);
  });
});

describe("MenuImport — review", () => {
  it("1 row found: the count line, one editable row, publish names the count", async () => {
    mount(0);
    await upload([row("לחם מחמצת", "32.00")]);
    expect(screen.getByText(icu("found", 1))).toBeInTheDocument();
    expect(screen.getAllByTestId("menu-row")).toHaveLength(1);
    expect(screen.getByDisplayValue("לחם מחמצת")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: icu("publish", 1) })).toBeEnabled();
  });

  it("many rows: each is a row, a removed one leaves the count", async () => {
    mount(0);
    await upload([row("א"), row("ב"), row("ג")]);
    expect(screen.getAllByTestId("menu-row")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "מחיקת ב" }));
    expect(screen.getAllByTestId("menu-row")).toHaveLength(2);
    expect(screen.getByRole("button", { name: icu("publish", 2) })).toBeInTheDocument();
  });

  it("a row the model was unsure of says «כדאי לבדוק»", async () => {
    mount(0);
    await upload([row("קציצות", "40.00", { uncertain: ["name"] })]);
    expect(within(screen.getByTestId("menu-row")).getByText(M.check)).toBeInTheDocument();
  });

  it("no price: the row says so and publish waits until one is typed", async () => {
    mount(0);
    await upload([row("תות שדה", null, { uncertain: ["price"] })]);
    expect(screen.getByTestId("menu-row-no-price")).toHaveTextContent(M.no_price);
    const publish = screen.getByRole("button", { name: icu("publish", 1) });
    expect(publish).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/מחיר מ-/, { selector: "input" }), { target: { value: "25" } });
    expect(publish).toBeEnabled();
    expect(screen.queryByTestId("menu-row-no-price")).toBeNull();
  });

  it("over 100 with what she has: the cap line, publish off until rows are removed", async () => {
    mount(99);
    await upload([row("א"), row("ב")]);
    expect(screen.getByTestId("menu-cap")).toHaveTextContent(M.cap);
    expect(screen.getByRole("button", { name: icu("publish", 2) })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "מחיקת ב" }));
    expect(screen.queryByTestId("menu-cap")).toBeNull();
  });

  it("publish sends the edited rows and reloads the list", async () => {
    const onPublished = mount(0);
    await upload([row("פטה", "18.00", { price_unit: "100g" })]);
    api.post.mockResolvedValueOnce({ data: { created: 1, skipped_duplicates: [] } });
    fireEvent.click(screen.getByRole("button", { name: icu("publish", 1) }));
    await waitFor(() => expect(onPublished).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenLastCalledWith("/producers/me/menu-import/publish", {
      products: [{ name: "פטה", description: null, price_min: 18, price_max: null, price_unit: "100g" }],
    });
    expect(screen.queryByTestId("menu-review")).toBeNull();
  });

  // MEH-3478: the heading a row sat under goes with it; the server makes it a group.
  it("publish carries each row's menu heading; a row with none sends none", async () => {
    mount(0);
    await upload([row("חלה", "20.00", { section: "לחמים" }), row("מיץ", "12.00")]);
    expect(screen.getByTestId("menu-sections-hint")).toHaveTextContent(M.sections_hint);
    api.post.mockResolvedValueOnce({ data: { created: 2, skipped_duplicates: [] } });
    fireEvent.click(screen.getByRole("button", { name: icu("publish", 2) }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
    const sent = api.post.mock.calls[1][1].products;
    expect(sent[0].section).toBe("לחמים");
    expect("section" in sent[1]).toBe(false);
  });

  it("a menu with no headings: no line about groups", async () => {
    mount(0);
    await upload([row("מיץ", "12.00")]);
    expect(screen.queryByTestId("menu-sections-hint")).toBeNull();
  });

  it("cancel closes the review and saves nothing", async () => {
    mount(0);
    await upload([row("א")]);
    fireEvent.click(screen.getByRole("button", { name: he.settings.products.cancel_edit_cta }));
    expect(screen.queryByTestId("menu-review")).toBeNull();
    expect(api.post).toHaveBeenCalledTimes(1); // the read only
  });
});

describe("MenuImport — a read that fails", () => {
  it("503 (no AI, or the model failed): the approved fallback line", async () => {
    mount(0);
    api.post.mockRejectedValueOnce({ response: { status: 503, data: { detail: "x" } } });
    fireEvent.change(menuFile(), {
      target: { files: [new File(["x"], "m.jpg", { type: "image/jpeg" })] },
    });
    expect(await screen.findByText(M.failed)).toBeInTheDocument();
  });

  it("nothing found: the same fallback, no empty review", async () => {
    mount(0);
    await upload([]);
    expect(await screen.findByText(M.failed)).toBeInTheDocument();
    expect(screen.queryByTestId("menu-review")).toBeNull();
  });

  it("an answer of an unknown shape: the fallback, not a crash", async () => {
    mount(0);
    api.post.mockResolvedValueOnce({ data: { rows: [{ price_min: 5 }] } });
    fireEvent.change(menuFile(), {
      target: { files: [new File(["x"], "m.jpg", { type: "image/jpeg" })] },
    });
    expect(await screen.findByText(M.failed)).toBeInTheDocument();
  });

  it("a wrong file type: the server's own Hebrew line", async () => {
    mount(3);
    const detail = "אפשר להעלות תמונות JPG/PNG/WebP או קובץ PDF";
    api.post.mockRejectedValueOnce({ response: { status: 415, data: { detail } } });
    fireEvent.change(menuFile(), {
      target: { files: [new File(["x"], "m.heic", { type: "image/heic" })] },
    });
    expect(await screen.findByText(detail)).toBeInTheDocument();
  });
});

describe("MenuImport — review findings (18/11)", () => {
  it("while the read runs: the button says «קוראים את התפריט…» and is off", async () => {
    mount(0);
    let finish;
    api.post.mockReturnValueOnce(new Promise((r) => { finish = r; }));
    fireEvent.change(menuFile(), {
      target: { files: [new File(["x"], "m.jpg", { type: "image/jpeg" })] },
    });
    const busy = await screen.findByRole("button", { name: new RegExp(M.reading) });
    expect(busy).toBeDisabled();
    finish({ data: { rows: [row("א")] } });
    await screen.findByTestId("menu-review");
  });

  it("a failed publish keeps the rows and says the save failed, not the read", async () => {
    mount(0);
    await upload([row("א")]);
    api.post.mockRejectedValueOnce({ response: { status: 500, data: {} } });
    fireEvent.click(screen.getByRole("button", { name: icu("publish", 1) }));
    expect(await screen.findByText(P.errors.save_failed)).toBeInTheDocument();
    expect(screen.queryByText(M.failed)).toBeNull();
    expect(screen.getAllByTestId("menu-row")).toHaveLength(1);
  });

  it("the cap 409 on publish shows the server's line", async () => {
    mount(0);
    await upload([row("א")]);
    const detail = "אפשר להוסיף עד 100 מוצרים.";
    api.post.mockRejectedValueOnce({ response: { status: 409, data: { detail } } });
    fireEvent.click(screen.getByRole("button", { name: icu("publish", 1) }));
    expect(await screen.findByText(detail)).toBeInTheDocument();
  });

  it("a price under 1 or a range that goes down blocks publish with the form's own line", async () => {
    mount(0);
    await upload([row("א", "0.50"), row("ב", "40.00", { price_max: "20.00" })]);
    const problems = screen.getAllByTestId("menu-row-problem").map((p) => p.textContent);
    expect(problems).toEqual([P.errors.price_min_too_low, P.errors.price_max_below_min].map(shown));
    expect(screen.getByRole("button", { name: icu("publish", 2) })).toBeDisabled();
  });

  it("a unit the model was unsure of is flagged", async () => {
    mount(0);
    await upload([row("גבינה", "80.00", { price_unit: "kg", uncertain: ["unit"] })]);
    expect(within(screen.getByTestId("menu-row")).getByText(M.check)).toBeInTheDocument();
  });

  it("a product form open: the strip steps aside, a review in progress stays", async () => {
    const ctl = mount(0, true);
    expect(screen.queryByTestId("menu-strip")).toBeNull();
    ctl.setHidden(false);
    await upload([row("א")]);
    ctl.setHidden(true);
    expect(screen.getByTestId("menu-review")).toBeInTheDocument();
  });
});

describe("MenuImport — a product list (MEH-4821)", () => {
  const L = he.screenshot_import;
  const SHEET = "https://docs.google.com/spreadsheets/d/x";
  const connect = vi.fn();
  function mountSheets() {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <MenuImport productCount={0} onPublished={vi.fn()} onConnectSheet={connect} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByTestId("menu-entry"));
  }
  const openLink = () => { if (!screen.queryByTestId("list-sheet-url")) fireEvent.click(screen.getByTestId("list-link-open")); };
  const readSheet = async (data) => {
    openLink();
    fireEvent.change(screen.getByTestId("list-sheet-url"), { target: { value: ` ${SHEET} ` } });
    api.post.mockResolvedValueOnce({ data });
    fireEvent.click(screen.getByTestId("list-sheet-read"));
  };

  it("open → closed; the file button takes Excel and CSV too", () => {
    mountSheets();
    expect(screen.getByTestId("menu-file-input").accept).toMatch(/\.xlsx.*\.csv/);
    fireEvent.click(screen.getByTestId("menu-entry"));
    expect(screen.queryByTestId("list-sources")).toBeNull();
  });

  it("the link field waits behind one press, and then has the focus", () => {
    mountSheets();
    expect(screen.queryByTestId("list-sheet-url")).toBeNull();
    openLink();
    expect(screen.queryByTestId("list-link-open")).toBeNull();
    expect(screen.getByTestId("list-sheet-url")).toHaveFocus();
  });

  it("no link: the field says so, takes the focus, and nothing is sent", () => {
    mountSheets();
    openLink();
    fireEvent.click(screen.getByTestId("list-sheet-read"));
    expect(screen.getByText(L.list_link_missing)).toBeInTheDocument();
    expect(screen.getByTestId("list-sheet-url")).toHaveFocus();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("a sheet: its trimmed link is sent, a sold-out row and the 100 cap are said, and connecting is offered after", async () => {
    mountSheets();
    await readSheet({ rows: [row("לחם", "30.00", { in_stock: false }), row("חלה")], rows_capped: true });
    await screen.findByTestId("menu-review");
    expect(api.post.mock.calls[0][1].get("sheet_url")).toBe(SHEET);
    expect(screen.getByTestId("menu-rows-capped")).toHaveTextContent(M.rows_capped);
    expect(screen.getAllByTestId("menu-row-sold-out")).toHaveLength(1);
    api.post.mockResolvedValueOnce({ data: { created: 2, updated: 0, skipped_duplicates: [] } });
    fireEvent.click(screen.getByRole("button", { name: icu("publish", 2) }));
    const offer = await screen.findByTestId("menu-connect-sheet");
    expect(api.post.mock.calls[1][1].products.map((p) => p.in_stock)).toEqual([false, undefined]);
    expect(screen.getByTestId("menu-done")).toHaveTextContent(M.sheet_offer_note);
    connect.mockResolvedValueOnce("הגיליון לא משותף");
    fireEvent.click(offer);
    expect(connect).toHaveBeenCalledWith(SHEET);
    expect(await screen.findByText("הגיליון לא משותף")).toBeInTheDocument();
    expect(screen.getByTestId("menu-connect-sheet")).toBeEnabled();
  });

  it("a sheet with no products: the list's own line, and the field stays", async () => {
    mountSheets();
    await readSheet({ rows: [] });
    expect(await screen.findByText(L.list_failed)).toBeInTheDocument();
    expect(screen.getByTestId("list-sheet-url")).toHaveValue(SHEET);
  });

  it("a file: no offer to connect a sheet after publishing", async () => {
    mountSheets();
    await upload([row("לחם")]);
    api.post.mockResolvedValueOnce({ data: { created: 1, updated: 0, skipped_duplicates: [] } });
    fireEvent.click(screen.getByRole("button", { name: icu("publish", 1) }));
    await screen.findByTestId("menu-done");
    expect(screen.queryByTestId("menu-connect-sheet")).toBeNull();
  });
});
