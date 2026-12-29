/**
 * Refs MEH-4467 — «ביטול» after deleting a product (Sapir 23/12).
 * The row goes at once; the DELETE leaves only when the toast closes, so
 * «ביטול» sends nothing. Leaving the screen, hiding the tab or saving another
 * product sends it early; a refused delete puts the row back and says so.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ProductsSection from "@/components/ProductsSection";
import Toaster from "@/components/Toaster";
import { UNDO_MS } from "@/lib/use-undo-delete";

vi.mock("@/components/producer/AlertReachLine", () => ({ default: () => null }));
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

// The import panel, reduced to the two calls it makes to the list.
const { reload, before } = vi.hoisted(() => ({ reload: { current: null }, before: { current: null } }));
vi.mock("@/components/CatalogSync", () => ({
  default: ({ onSynced, beforeWrite }) => {
    reload.current = onSynced;
    before.current = beforeWrite;
    return null;
  },
}));

const P = he.settings.products;
const rows = ["חלה", "לחם שיפון", "פוקצ'ה"].map((name, i) => ({ id: i + 1, name, price_min: 25, price_max: null, image_url: null }));
const names = () => screen.queryAllByTestId(/^product-row(-top)?$/).map((el) => rows.find((r) => el.textContent.includes(r.name)).name);
const tick = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

let view;
async function open() {
  view = render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ProductsSection />
      <Toaster />
    </NextIntlClientProvider>,
  );
  await tick();
}
function remove(name) {
  fireEvent.click(screen.getByRole("button", { name: he.dashboard.producer.questions.menu_aria.replace("{item}", name) }));
  fireEvent.click(screen.getByRole("menuitem", { name: P.delete_confirm.confirm }));
  fireEvent.click(screen.getByRole("button", { name: P.delete_confirm.confirm }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  api.get.mockImplementation((url) => Promise.resolve({ data: url === "/producers/me/products" ? rows : [] }));
  api.delete.mockResolvedValue({ status: 204 });
});
afterEach(async () => {
  view.unmount();
  await tick(20_000);
  vi.useRealTimers();
});

describe("undo a product delete", () => {
  it("the row goes at once, and «ביטול» brings it back to its place with nothing sent", async () => {
    await open();
    remove("לחם שיפון");
    expect(names()).toEqual(["חלה", "פוקצ'ה"]);
    expect(screen.getByText(P.toast_deleted)).toBeTruthy();
    fireEvent.click(screen.getByTestId("toast-action"));
    expect(names()).toEqual(["חלה", "לחם שיפון", "פוקצ'ה"]);
    expect(screen.queryByText(P.toast_deleted)).toBeNull();
    await tick(UNDO_MS * 2);
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("with no «ביטול» the DELETE leaves once, when the toast closes", async () => {
    await open();
    remove("חלה");
    await tick(UNDO_MS - 1);
    expect(api.delete).not.toHaveBeenCalled();
    await tick(1);
    expect(api.delete).toHaveBeenCalledTimes(1);
    expect(api.delete).toHaveBeenCalledWith("/producers/me/products/1", { keepalive: true });
    expect(screen.queryByText(P.toast_deleted)).toBeNull();
  });

  it("a second delete sends the first, and «ביטול» returns only the second", async () => {
    await open();
    remove("חלה");
    remove("פוקצ'ה");
    expect(api.delete.mock.calls.map((c) => c[0])).toEqual(["/producers/me/products/1"]);
    fireEvent.click(screen.getByTestId("toast-action"));
    expect(names()).toEqual(["לחם שיפון", "פוקצ'ה"]);
    await tick(UNDO_MS * 2);
    expect(api.delete).toHaveBeenCalledTimes(1);
  });

  it("a screen opened again waits for the delete on its way before it reads the list", async () => {
    let arrive;
    api.delete.mockReturnValue(new Promise((ok) => { arrive = ok; }));
    await open();
    remove("חלה");
    view.unmount();
    api.get.mockClear();
    await open();
    const lists = () => api.get.mock.calls.filter((c) => c[0] === "/producers/me/products").length;
    expect(lists()).toBe(0);
    await act(async () => { arrive(); });
    await tick();
    expect(lists()).toBe(1);
  });

  it("leaving the screen sends it", async () => {
    await open();
    remove("חלה");
    view.unmount();
    expect(api.delete).toHaveBeenCalledTimes(1);
  });

  it("hiding the tab sends it and takes «ביטול» away", async () => {
    await open();
    remove("חלה");
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(api.delete).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("toast-action")).toBeNull();
    hidden.mockRestore();
  });

  it("closing the tab (pagehide) sends it", async () => {
    await open();
    remove("חלה");
    act(() => { window.dispatchEvent(new Event("pagehide")); });
    expect(api.delete).toHaveBeenCalledTimes(1);
  });

  it("the focus moves to «ביטול המחיקה», and comes back to the products when the toast closes", async () => {
    await open();
    remove("חלה");
    await tick();
    expect(screen.getByTestId("toast-action")).toHaveFocus();
    await tick(UNDO_MS);
    expect(document.body).not.toHaveFocus();
  });

  it("deleted elsewhere already (404): the row stays gone and nothing complains", async () => {
    api.delete.mockRejectedValue({ response: { status: 404 } });
    await open();
    remove("חלה");
    await tick(UNDO_MS);
    expect(names()).toEqual(["לחם שיפון", "פוקצ'ה"]);
    expect(screen.queryByText(P.errors.delete_failed)).toBeNull();
  });

  it("with two on their way, a screen opened again waits for both", async () => {
    const arrive = [];
    api.delete.mockImplementation(() => new Promise((ok) => { arrive.push(ok); }));
    await open();
    remove("חלה");
    remove("לחם שיפון");
    view.unmount();
    api.get.mockClear();
    await open();
    const lists = () => api.get.mock.calls.filter((c) => c[0] === "/producers/me/products").length;
    await act(async () => { arrive[1](); });
    await tick();
    expect(lists()).toBe(0);
    await act(async () => { arrive[0](); });
    await tick();
    expect(lists()).toBe(1);
  });

  it("a list that arrives while the delete waits does not bring the row back, and «ביטול» does not double it", async () => {
    let answer;
    await open();
    // The catalog reloads the list: hold that answer, delete, then let it land.
    api.get.mockImplementation((url) => (url === "/producers/me/products" ? new Promise((ok) => { answer = ok; }) : Promise.resolve({ data: [] })));
    act(() => { reload.current(); });
    await tick();
    remove("חלה");
    await act(async () => { answer({ data: rows }); });
    await tick();
    expect(names()).toEqual(["לחם שיפון", "פוקצ'ה"]);
    fireEvent.click(screen.getByTestId("toast-action"));
    expect(names()).toEqual(["חלה", "לחם שיפון", "פוקצ'ה"]);
  });

  it("opening an import sends it first", async () => {
    await open();
    remove("חלה");
    act(() => { before.current(); });
    expect(api.delete).toHaveBeenCalledTimes(1);
  });

  it("a refused delete puts the row back and says it was not deleted", async () => {
    api.delete.mockRejectedValue(new Error("500"));
    await open();
    remove("חלה");
    await tick(UNDO_MS);
    expect(names()).toEqual(["חלה", "לחם שיפון", "פוקצ'ה"]);
    expect(screen.getByText(P.errors.delete_failed)).toBeTruthy();
  });

  it("deleting the same product again closes its «not deleted»; another product's stays", async () => {
    api.delete.mockRejectedValue(new Error("500"));
    await open();
    remove("חלה");
    await tick(UNDO_MS);
    remove("לחם שיפון");
    expect(screen.getByText(P.errors.delete_failed)).toBeTruthy();
    await tick();
    fireEvent.click(screen.getByTestId("toast-action"));
    remove("חלה");
    expect(screen.queryByText(P.errors.delete_failed)).toBeNull();
    expect(screen.getByText(P.toast_deleted)).toBeTruthy();
  });
});
