/**
 * MEH-2109 — a cart link (`/<slug>?cart=<product>[~<variant>]:<qty>,…`) opens
 * the business page with the cart filled, the way Shopify's cart permalinks
 * do. An AI assistant that priced an order with the MCP tools hands it over;
 * she picks a time and sends on the site. Cells: the parser (none / one / many
 * lines, malformed, caps, duplicates), the address bar cleaned once, and the
 * fill against the live menu (all / some / none orderable, business not
 * taking orders, the link winning over a «להזמין שוב» stash).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const { toast, menuRead } = vi.hoisted(() => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
  menuRead: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: toast }));
vi.mock("@/lib/order-cart", async (actual) => ({ ...(await actual()), loadOrderMenu: (id) => menuRead(id) }));

import { CART_PARAM, parseCartParam, takeCartLink } from "@/lib/order-link";
import { stashOrderAgain, takeOrderAgain } from "@/lib/order-again";
import { MAX_LINES, MAX_QTY_PER_ITEM } from "@/lib/order-cart";
import { useOrderCart } from "@/lib/use-order-cart";

const SHOP = "1a000000-0000-4000-8000-000000000001";
const BREAD = "2b000000-0000-4000-8000-000000000002";
const CHEESE = "3c000000-0000-4000-8000-000000000003";
const BIG = "4d000000-0000-4000-8000-000000000004";

const product = (id, over = {}) => ({
  id,
  name: id,
  in_stock: true,
  variants: [],
  price_min_agorot: 2800,
  price_max_agorot: 2800,
  ...over,
});
const bread = product(BREAD);
const cheese = product(CHEESE, { variants: [{ id: BIG, name: "גדול", price_agorot: 5000, in_stock: true }] });

const wrapper = ({ children }) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    {children}
  </NextIntlClientProvider>
);

const openAt = (query) => window.history.replaceState(null, "", `/he/bakery${query}`);

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.clearAllMocks();
  openAt("");
});

describe("parseCartParam", () => {
  it("nothing, an empty value, or only broken lines: null", () => {
    expect(parseCartParam(null)).toBeNull();
    expect(parseCartParam("")).toBeNull();
    expect(parseCartParam("abc:2,<script>:1")).toBeNull();
  });

  it("one line: the product key and its quantity", () => {
    expect(parseCartParam(`${BREAD}:2`)).toEqual([{ key: BREAD, qty: 2 }]);
  });

  it("many lines, a variant joined with ~, upper case read as lower", () => {
    expect(parseCartParam(`${BREAD}:2,${CHEESE.toUpperCase()}~${BIG}:1`)).toEqual([
      { key: BREAD, qty: 2 },
      { key: `${CHEESE}~${BIG}`, qty: 1 },
    ]);
  });

  it("a broken line among good ones is dropped, never guessed", () => {
    expect(parseCartParam(`${BREAD}:2,${CHEESE}:,${CHEESE}`)).toEqual([{ key: BREAD, qty: 2 }]);
  });

  it("quantity 0 is dropped; past the cap is cut to it", () => {
    expect(parseCartParam(`${BREAD}:0`)).toBeNull();
    expect(parseCartParam(`${BREAD}:999`)).toEqual([{ key: BREAD, qty: MAX_QTY_PER_ITEM }]);
  });

  it("the same line twice is one line, at the higher quantity", () => {
    expect(parseCartParam(`${BREAD}:2,${BREAD}:5`)).toEqual([{ key: BREAD, qty: 5 }]);
  });

  it("never more lines than the cart holds", () => {
    const many = Array.from({ length: MAX_LINES + 5 }, (_, i) =>
      `${String(i).padStart(8, "0")}-0000-4000-8000-000000000000:1`,
    ).join(",");
    expect(parseCartParam(many)).toHaveLength(MAX_LINES);
  });
});

describe("takeCartLink", () => {
  it("reads the link once and leaves the rest of the address as it was", () => {
    openAt(`?utm=chat&${CART_PARAM}=${BREAD}:2#menu`);
    expect(takeCartLink()).toEqual([{ key: BREAD, qty: 2 }]);
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/he/bakery?utm=chat#menu");
    expect(takeCartLink()).toBeNull();
  });

  it("no link: null, and the address is not touched", () => {
    openAt("?utm=chat");
    expect(takeCartLink()).toBeNull();
    expect(window.location.search).toBe("?utm=chat");
  });
});

describe("the business page cart (useOrderCart) takes the link", () => {
  const takes = { id: SHOP, takes_site_orders: true };

  it("all orderable: the cart fills and the toast says so", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread, cheese] });
    openAt(`?cart=${BREAD}:2,${CHEESE}~${BIG}:1`);
    const { result } = renderHook(() => useOrderCart(takes), { wrapper });
    await waitFor(() => expect(result.current.count).toBe(3));
    expect(result.current.picks).toEqual({ [BREAD]: 2, [`${CHEESE}~${BIG}`]: 1 });
    expect(toast.success).toHaveBeenCalledWith("הוספנו להזמנה את הפריטים מהקישור");
    expect(window.location.search).toBe("");
  });

  it("some not on the menu: the rest is added and the toast says part is missing", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    openAt(`?cart=${BREAD}:2,${CHEESE}~${BIG}:1`);
    const { result } = renderHook(() => useOrderCart(takes), { wrapper });
    await waitFor(() => expect(result.current.count).toBe(2));
    expect(toast.info).toHaveBeenCalledWith("הוספנו את מה שאפשר להזמין עכשיו. חלק מהפריטים מהקישור לא זמינים כרגע");
  });

  it("nothing orderable: the cart stays empty and the toast says so", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [] });
    openAt(`?cart=${BREAD}:2`);
    const { result } = renderHook(() => useOrderCart(takes), { wrapper });
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith("הפריטים מהקישור לא זמינים כרגע"));
    expect(result.current.count).toBe(0);
  });

  it("the business is not taking site orders: no menu read, the toast says so", async () => {
    openAt(`?cart=${BREAD}:2`);
    renderHook(() => useOrderCart({ id: SHOP, takes_site_orders: false }), { wrapper });
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith("בית העסק לא מקבל כרגע הזמנות באתר"));
    expect(menuRead).not.toHaveBeenCalled();
  });

  it("a link and a «להזמין שוב» stash: the link fills the cart", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread, cheese] });
    stashOrderAgain(SHOP, [{ product_id: CHEESE, variant_id: BIG, name: "גבינה", variant_name: "גדול", qty: 4 }]);
    openAt(`?cart=${BREAD}:2`);
    const { result } = renderHook(() => useOrderCart(takes), { wrapper });
    await waitFor(() => expect(result.current.count).toBe(2));
    expect(result.current.picks).toEqual({ [BREAD]: 2 });
    expect(takeOrderAgain(SHOP)).not.toBeNull();
  });
});
