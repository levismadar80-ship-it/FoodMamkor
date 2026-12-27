/**
 * Saved cart (buyer order journey research 30/11/2026, gap 2): the picks on a
 * business page survive a reload, the way Wolt's saved basket does. Cells: a
 * reload with 0 / 1 / many picks, a product that sold out since, a cart older
 * than a week, a broken entry, «להזמין שוב» over a saved cart, the owner's
 * preview, and two businesses side by side.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Activity } from "react";
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const { menuRead, preview } = vi.hoisted(() => ({ menuRead: vi.fn(), preview: { on: false } }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/order-cart", async (actual) => ({
  ...(await actual()),
  loadOrderMenu: (id) => menuRead(id),
  loadOwnerMenuPreview: () => menuRead("preview"),
}));
vi.mock("@/lib/preview-mode", async (actual) => ({ ...(await actual()), useOwnerOrderMenu: () => preview.on }));

import { clearSavedCart, readSavedCart, saveCart, SAVED_CART_MAX_AGE_MS } from "@/lib/order-cart-saved";
import { showToast } from "@/lib/toast";
import { stashOrderAgain } from "@/lib/order-again";
import { useOrderCart } from "@/lib/use-order-cart";

const SHOP = "1a000000-0000-4000-8000-000000000001";
const OTHER = "1a000000-0000-4000-8000-000000000009";
const BREAD = "2b000000-0000-4000-8000-000000000002";
const CHEESE = "3c000000-0000-4000-8000-000000000003";
const JAM = "5e000000-0000-4000-8000-000000000005";

const product = (id, name, over = {}) => ({
  id,
  name,
  in_stock: true,
  variants: [],
  price_min_agorot: 2800,
  price_max_agorot: 2800,
  ...over,
});
const bread = product(BREAD, "חלה");
const cheese = product(CHEESE, "גבינה");
const jam = product(JAM, "ריבה");

const wrapper = ({ children }) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    {children}
  </NextIntlClientProvider>
);
const takes = (id = SHOP) => ({ id, takes_site_orders: true });
const open = (id = SHOP) => renderHook(() => useOrderCart(takes(id)), { wrapper });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  menuRead.mockReset();
  preview.on = false;
});
afterEach(() => vi.useRealTimers());

describe("a reload keeps the cart", () => {
  it("one pick: picked, page left, page opened again → the pick is back", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread, cheese] });
    const first = open();
    await waitFor(() => expect(first.result.current.menu).not.toBeNull());
    act(() => first.result.current.change(BREAD, 2));
    first.unmount();

    const second = open();
    await waitFor(() => expect(second.result.current.count).toBe(2));
    expect(second.result.current.picks).toEqual({ [BREAD]: 2 });
  });

  it("many picks come back, each with its quantity", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread, cheese, jam] });
    saveCart(SHOP, { [BREAD]: 1, [CHEESE]: 3, [JAM]: 2 });
    const { result } = open();
    await waitFor(() => expect(result.current.count).toBe(6));
  });

  it("no picks: the page opens empty and nothing is stored", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    const { result } = open();
    await waitFor(() => expect(result.current.menu).not.toBeNull());
    expect(result.current.count).toBe(0);
    expect(localStorage.getItem(`meh_cart_${SHOP}`)).toBeNull();
  });

  it("emptying the cart removes the saved entry", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    saveCart(SHOP, { [BREAD]: 1 });
    const { result } = open();
    await waitFor(() => expect(result.current.count).toBe(1));
    act(() => result.current.change(BREAD, 0));
    await waitFor(() => expect(localStorage.getItem(`meh_cart_${SHOP}`)).toBeNull());
  });

  it("a product that left the menu since is dropped on restore", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    saveCart(SHOP, { [BREAD]: 1, [CHEESE]: 2 });
    const { result } = open();
    await waitFor(() => expect(result.current.menu).not.toBeNull());
    expect(result.current.picks).toEqual({ [BREAD]: 1 });
  });

  it("each business keeps its own cart", async () => {
    menuRead.mockImplementation((id) => Promise.resolve({ producer_id: id, products: [bread, cheese] }));
    saveCart(SHOP, { [BREAD]: 1 });
    saveCart(OTHER, { [CHEESE]: 4 });
    const { result } = open(OTHER);
    await waitFor(() => expect(result.current.count).toBe(4));
    expect(result.current.picks).toEqual({ [CHEESE]: 4 });
  });

  it("«להזמין שוב» starts from that order, not from the saved cart", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread, cheese] });
    saveCart(SHOP, { [CHEESE]: 5 });
    stashOrderAgain(SHOP, [{ product_id: BREAD, variant_id: null, name: "חלה", variant_name: null, qty: 2 }]);
    const { result } = open();
    await waitFor(() => expect(result.current.count).toBe(2));
    expect(result.current.picks).toEqual({ [BREAD]: 2 });
    expect(readSavedCart(SHOP)).toEqual({ [BREAD]: 2 });
  });

  it("a product sold out today drops from the cart but stays saved for its return", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    saveCart(SHOP, { [BREAD]: 1, [CHEESE]: 2 });
    const { result } = open();
    await waitFor(() => expect(result.current.menu).not.toBeNull());
    expect(result.current.picks).toEqual({ [BREAD]: 1 });
    expect(readSavedCart(SHOP)).toEqual({ [BREAD]: 1, [CHEESE]: 2 });
  });

  it("switching business in the same hook shows the new business's own cart", async () => {
    menuRead.mockImplementation((id) => Promise.resolve({ producer_id: id, products: [bread, cheese] }));
    saveCart(OTHER, { [CHEESE]: 4 });
    const { result, rerender } = renderHook(({ id }) => useOrderCart(takes(id)), { wrapper, initialProps: { id: SHOP } });
    await waitFor(() => expect(result.current.menu?.producer_id).toBe(SHOP));
    act(() => result.current.change(BREAD, 2));
    rerender({ id: OTHER });
    await waitFor(() => expect(result.current.menu?.producer_id).toBe(OTHER));
    expect(result.current.picks).toEqual({ [CHEESE]: 4 });
    expect(readSavedCart(SHOP)).toEqual({ [BREAD]: 2 });
    expect(readSavedCart(OTHER)).toEqual({ [CHEESE]: 4 });
  });

  it("reading the menu again keeps the picks in hand, not the stored ones", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread, cheese] });
    saveCart(SHOP, { [BREAD]: 1 });
    const { result } = open();
    await waitFor(() => expect(result.current.count).toBe(1));
    act(() => result.current.change(CHEESE, 3));
    act(() => result.current.reload());
    await waitFor(() => expect(menuRead).toHaveBeenCalledTimes(2));
    expect(result.current.picks).toEqual({ [BREAD]: 1, [CHEESE]: 3 });
    expect(readSavedCart(SHOP)).toEqual({ [BREAD]: 1, [CHEESE]: 3 });
  });

  it("«להזמין שוב» with nothing orderable keeps the saved cart", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [cheese] });
    saveCart(SHOP, { [CHEESE]: 2 });
    stashOrderAgain(SHOP, [{ product_id: BREAD, variant_id: null, name: "חלה", variant_name: null, qty: 2 }]);
    const { result } = open();
    await waitFor(() => expect(result.current.count).toBe(2));
    expect(result.current.picks).toEqual({ [CHEESE]: 2 });
  });

  it("the owner's preview neither reads nor writes a saved cart", async () => {
    preview.on = true;
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    saveCart(SHOP, { [BREAD]: 3 });
    const { result } = open();
    await waitFor(() => expect(result.current.menu).not.toBeNull());
    expect(result.current.count).toBe(0);
    act(() => result.current.change(BREAD, 1));
    expect(readSavedCart(SHOP)).toEqual({ [BREAD]: 3 });
  });
});

describe("the stored entry", () => {
  it("older than a week is ignored and removed", () => {
    const now = Date.now();
    saveCart(SHOP, { [BREAD]: 1 }, now - SAVED_CART_MAX_AGE_MS - 1);
    expect(readSavedCart(SHOP, now)).toBeNull();
    expect(localStorage.getItem(`meh_cart_${SHOP}`)).toBeNull();
  });

  it("just under a week is still read", () => {
    const now = Date.now();
    saveCart(SHOP, { [BREAD]: 1 }, now - SAVED_CART_MAX_AGE_MS + 1000);
    expect(readSavedCart(SHOP, now)).toEqual({ [BREAD]: 1 });
  });

  it("broken JSON or bad quantities read as nothing", () => {
    localStorage.setItem(`meh_cart_${SHOP}`, "{not json");
    expect(readSavedCart(SHOP)).toBeNull();
    localStorage.setItem(`meh_cart_${SHOP}`, JSON.stringify({ at: Date.now(), picks: { [BREAD]: 0, [CHEESE]: "x" } }));
    expect(readSavedCart(SHOP)).toBeNull();
  });

  it("blocked storage (private mode, quota): the cart still works for this visit", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });
    try {
      const { result } = open();
      await waitFor(() => expect(result.current.menu).not.toBeNull());
      act(() => result.current.change(BREAD, 2));
      expect(result.current.picks).toEqual({ [BREAD]: 2 });
      expect(setItem).toHaveBeenCalled();
      expect(localStorage.getItem(`meh_cart_${SHOP}`)).toBeNull();
    } finally {
      setItem.mockRestore();
    }
  });

  it("holds only keys and quantities, and clearSavedCart removes it", () => {
    saveCart(SHOP, { [BREAD]: 2 });
    expect(Object.keys(JSON.parse(localStorage.getItem(`meh_cart_${SHOP}`))).sort()).toEqual(["at", "picks"]);
    clearSavedCart(SHOP);
    expect(readSavedCart(SHOP)).toBeNull();
  });
});

// MEH-4452: until the menu read ends, a business that takes orders is
// `pending`. The business page used it to hold «אפשר להזמין באתר» from the
// first frame (line removed 22/12); the manual order page
// (ManualOrderClient.jsx) still waits on it.
describe("pending — the menu read has not ended yet", () => {
  it("takes orders: pending until the read ends, with a menu or without", async () => {
    let answer;
    menuRead.mockReturnValue(new Promise((r) => { answer = r; }));
    const cart = open();
    expect(cart.result.current.pending).toBe(true);
    await act(async () => answer(null));
    expect(cart.result.current.pending).toBe(false);
    expect(cart.result.current.menu).toBeNull();
  });

  it("takes no orders: never pending, and nothing is read", () => {
    const cart = renderHook(() => useOrderCart({ id: SHOP, takes_site_orders: false }), { wrapper });
    expect(cart.result.current.pending).toBe(false);
    expect(menuRead).not.toHaveBeenCalled();
  });

  it("follows the other tab: the cart it sent is empty here too (MEH-4467)", async () => {
    saveCart(SHOP, { [BREAD]: 2 });
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread, cheese] });
    const view = open();
    await waitFor(() => expect(view.result.current.count).toBe(2));
    const otherTab = (key) => act(() => window.dispatchEvent(new StorageEvent("storage", { key })));
    clearSavedCart(SHOP);
    otherTab(`meh_cart_${OTHER}`);
    expect(view.result.current.count).toBe(2);
    otherTab(`meh_cart_${SHOP}`);
    expect(view.result.current.count).toBe(0);
    saveCart(SHOP, { [CHEESE]: 3 });
    otherTab(`meh_cart_${SHOP}`);
    expect(view.result.current.picks).toEqual({ [CHEESE]: 3 });
  });

  it("Back to a page kept alive after the order was sent: the cart is empty (MEH-4467)", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread, cheese] });
    let cart = null;
    function Page() {
      cart = useOrderCart(takes(SHOP));
      return null;
    }
    const page = (mode) => <Activity mode={mode}><Page /></Activity>;
    const view = render(page("visible"), { wrapper });
    await waitFor(() => expect(cart.menu).toBeTruthy());
    act(() => cart.change(BREAD, 2));
    expect(cart.count).toBe(2);
    view.rerender(page("hidden"));
    clearSavedCart(SHOP); // what OrderSheet does once the server answered
    view.rerender(page("visible"));
    await waitFor(() => expect(cart.count).toBe(0));
  });
});

// MEH-4467: matrix — nothing / one / many changed, gone or repriced, told once.
describe("what changed in the saved cart since the last visit", () => {
  const visit = async (products) => {
    showToast.info.mockClear();
    menuRead.mockResolvedValue({ producer_id: SHOP, products });
    const view = open();
    await waitFor(() => expect(view.result.current.menu).not.toBeNull());
    return view;
  };
  const said = () => showToast.info.mock.calls.map(([text]) => text.replace(/[\u2066-\u2069]/g, ""));
  const fill = async (picks, products) => {
    const view = await visit(products);
    for (const [key, qty] of Object.entries(picks)) act(() => view.result.current.change(key, qty));
    view.unmount();
  };

  it("nothing changed: nothing is said", async () => {
    await fill({ [BREAD]: 2 }, [bread]);
    await visit([bread]);
    expect(said()).toEqual([]);
  });

  it("a product that left the menu is named once, and not again on the next visit", async () => {
    await fill({ [BREAD]: 1, [CHEESE]: 2 }, [bread, cheese]);
    (await visit([bread])).unmount();
    expect(said()).toEqual(["לא זמין כרגע, ולכן ירד מהעגלה: גבינה."]);
    (await visit([bread])).unmount();
    expect(said()).toEqual([]);
    const { result } = await visit([bread, cheese]);
    expect(said()).toEqual([]);
    expect(result.current.picks).toEqual({ [BREAD]: 1, [CHEESE]: 2 });
  });

  it("a new price is said once, and many changes fit in one message", async () => {
    await fill({ [BREAD]: 1, [CHEESE]: 2, [JAM]: 1 }, [bread, cheese, jam]);
    const dearer = [product(BREAD, "חלה", { price_min_agorot: 3000, price_max_agorot: 3000 }), product(JAM, "ריבה", { price_min_agorot: 2550, price_max_agorot: 2550 })];
    (await visit(dearer)).unmount();
    expect(said()).toEqual(["לא זמין כרגע, ולכן ירד מהעגלה: גבינה. המחיר השתנה מאז הביקור הקודם: חלה (עכשיו 30 ₪), ריבה (עכשיו 25.50 ₪)."]);
    await visit(dearer);
    expect(said()).toEqual([]);
  });

  it("a cart saved before the snapshot: a sold-out product is named from the menu, one that left it is not guessed", async () => {
    saveCart(SHOP, { [BREAD]: 1, [CHEESE]: 2, [JAM]: 1 });
    await visit([bread, product(CHEESE, "גבינה", { in_stock: false })]);
    expect(said()).toEqual(["לא זמין כרגע, ולכן ירד מהעגלה: גבינה."]);
  });

  it("«להזמין שוב» says its own message only", async () => {
    await fill({ [CHEESE]: 2 }, [bread, cheese]);
    stashOrderAgain(SHOP, [{ product_id: BREAD, variant_id: null, name: "חלה", variant_name: null, qty: 2 }]);
    await visit([bread]);
    expect(said()).toEqual([]);
    expect(showToast.success).toHaveBeenCalled();
  });

  it("another writer (a search result) keeps what she saw of the other lines", async () => {
    await fill({ [BREAD]: 1 }, [bread, cheese]);
    saveCart(SHOP, { [BREAD]: 1, [CHEESE]: 1 });
    await visit([product(BREAD, "חלה", { price_min_agorot: 3000, price_max_agorot: 3000 }), cheese]);
    expect(said()).toEqual(["המחיר השתנה מאז הביקור הקודם: חלה (עכשיו 30 ₪)."]);
  });
});
