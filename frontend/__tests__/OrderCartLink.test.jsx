/**
 * MEH-2109 — a cart link (`/<slug>?cart=<product>[~<variant>]:<qty>,…`) opens
 * the business page with the cart filled, the way Shopify's cart permalinks
 * do. An AI assistant that priced an order with the MCP tools hands it over;
 * she picks a time and sends on the site. Cells: the parser (none / one / many
 * lines, malformed, caps, duplicates), the address bar cleaned once, and the
 * fill against the live menu (all / some / none orderable, business not
 * taking orders, the link winning over a «להזמין שוב» stash).
 */
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const { toast, menuRead } = vi.hoisted(() => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
  menuRead: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: toast }));
vi.mock("@/lib/order-cart", async (actual) => ({ ...(await actual()), loadOrderMenu: (id) => menuRead(id) }));

import { CART_PARAM, openOrderPath, parseCartParam, takeCartLink, takeOpenOrder } from "@/lib/order-link";
import { stashOrderAgain, takeOrderAgain } from "@/lib/order-again";
import { MAX_LINES, MAX_QTY_PER_ITEM } from "@/lib/order-cart";
import { saveCart } from "@/lib/order-cart-saved";
import { useOrderCart } from "@/lib/use-order-cart";
import useOrderSheetOpen from "@/lib/use-order-sheet-open";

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

  it("a dish's add-ons ride as the cart's own key (MEH-4467)", () => {
    const opt = "5e000000-0000-4000-8000-000000000005";
    const two = "6f000000-0000-4000-8000-000000000006";
    expect(parseCartParam(`${BREAD}~~${two}.${opt}:1,${CHEESE}~${BIG}~${opt}:2`)).toEqual([
      { key: `${BREAD}~~${opt}.${two}`, qty: 1 },
      { key: `${CHEESE}~${BIG}~${opt}`, qty: 2 },
    ]);
    expect(parseCartParam(`${BREAD}~~nope:1`)).toBeNull();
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
    expect(toast.success).toHaveBeenCalledWith("הוספנו לעגלה את הפריטים מהקישור");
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

  it("a saved cart is replaced by the link, not added to", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread, cheese] });
    saveCart(SHOP, { [`${CHEESE}~${BIG}`]: 3 });
    openAt(`?cart=${BREAD}:2`);
    const { result } = renderHook(() => useOrderCart(takes), { wrapper });
    await waitFor(() => expect(result.current.count).toBe(2));
    expect(result.current.picks).toEqual({ [BREAD]: 2 });
  });

  it("the menu read failed: the link stays in the address for a read that works", async () => {
    menuRead.mockResolvedValue(null);
    openAt(`?cart=${BREAD}:2`);
    renderHook(() => useOrderCart(takes), { wrapper });
    await waitFor(() => expect(menuRead).toHaveBeenCalled());
    await act(async () => {});
    expect(window.location.search).toBe(`?cart=${BREAD}:2`);
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("not taking orders: the address is cleaned too", async () => {
    openAt(`?cart=${BREAD}:2`);
    renderHook(() => useOrderCart({ id: SHOP, takes_site_orders: false }), { wrapper });
    await waitFor(() => expect(toast.info).toHaveBeenCalled());
    expect(window.location.search).toBe("");
  });

  it("in StrictMode (effects run twice): filled once, one toast", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    openAt(`?cart=${BREAD}:2`);
    const strict = ({ children }) => <StrictMode>{wrapper({ children })}</StrictMode>;
    const { result } = renderHook(() => useOrderCart(takes), { wrapper: strict });
    await waitFor(() => expect(result.current.count).toBe(2));
    await act(async () => {});
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it("a second render after the fill does not add the lines again", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    openAt(`?cart=${BREAD}:2`);
    const { result } = renderHook(() => useOrderCart(takes), { wrapper });
    await waitFor(() => expect(result.current.count).toBe(2));
    act(() => result.current.reload());
    await waitFor(() => expect(menuRead).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(result.current.count).toBe(2);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });
});

/**
 * MEH-4821: «להמשך ההזמנה» on /cart lands with the order sheet open. Cells:
 * cart restored / every line gone / menu read failed / no parameter / the
 * sheet closed and the menu read again.
 */
describe("«להמשך ההזמנה» opens the order sheet (?order=open)", () => {
  const takes = { id: SHOP, takes_site_orders: true };
  // What ProducerDetail does with the two hooks.
  const usePage = () => {
    const cart = useOrderCart(takes);
    const [open, setOpen] = useOrderSheetOpen(cart.count, cart.openRequests);
    return { cart, open, setOpen };
  };

  it("the link: the business page with the parameter, null without a page", () => {
    expect(openOrderPath("/rutis-bakery")).toBe("/rutis-bakery?order=open");
    expect(openOrderPath(null)).toBeNull();
  });

  it("read once, only that parameter leaves the address, another value opens nothing", () => {
    openAt("?utm=chat&order=open#menu");
    expect(takeOpenOrder()).toBe(true);
    expect(window.location.pathname + window.location.search + window.location.hash).toBe("/he/bakery?utm=chat#menu");
    expect(takeOpenOrder()).toBe(false);
    openAt("?order=5");
    expect(takeOpenOrder()).toBe(false);
  });

  it("the restored cart opens in the sheet, and the address is clean", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    saveCart(SHOP, { [BREAD]: 2 });
    openAt("?order=open");
    const { result } = renderHook(usePage, { wrapper });
    expect(result.current.open).toBe(false); // nothing to show before the menu
    await waitFor(() => expect(result.current.open).toBe(true));
    expect(result.current.cart.count).toBe(2);
    expect(window.location.search).toBe("");
  });

  it("closed by the buyer: a second menu read does not open it again", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    saveCart(SHOP, { [BREAD]: 2 });
    openAt("?order=open");
    const { result } = renderHook(usePage, { wrapper });
    await waitFor(() => expect(result.current.open).toBe(true));
    act(() => result.current.setOpen(false));
    act(() => result.current.cart.reload());
    await waitFor(() => expect(menuRead).toHaveBeenCalledTimes(2));
    await act(() => menuRead.mock.results[1].value);
    expect(result.current.open).toBe(false);
  });

  it("every line left the menu: no sheet, now or after a later «הוספה»", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    saveCart(SHOP, { [CHEESE]: 1 });
    openAt("?order=open");
    const { result } = renderHook(usePage, { wrapper });
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(result.current.cart.count).toBe(0);
    act(() => result.current.cart.change(BREAD, 1));
    expect(result.current.cart.count).toBe(1);
    expect(result.current.open).toBe(false);
  });

  it("back from /cart to the page kept behind it: the sheet shows the cart as /cart left it", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    saveCart(SHOP, { [BREAD]: 1 });
    const { result } = renderHook(usePage, { wrapper });
    await waitFor(() => expect(result.current.cart.count).toBe(1));
    saveCart(SHOP, { [BREAD]: 4 }); // on /cart, while this page is hidden
    openAt("?order=open");
    act(() => result.current.cart.reload()); // the page is shown again: its effects run again
    await waitFor(() => expect(result.current.open).toBe(true));
    expect(result.current.cart.picks).toEqual({ [BREAD]: 4 });
  });

  it("an old «להזמין שוב» left behind does not replace the cart she saw on /cart", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread, cheese] });
    stashOrderAgain(SHOP, [{ product_id: CHEESE, variant_id: BIG, name: "גבינה", qty: 1 }]);
    saveCart(SHOP, { [BREAD]: 4 });
    openAt("?order=open");
    const { result } = renderHook(usePage, { wrapper });
    await waitFor(() => expect(result.current.open).toBe(true));
    expect(result.current.cart.picks).toEqual({ [BREAD]: 4 });
    expect(takeOrderAgain(SHOP)).toBeNull(); // spent, so it does not come back later
  });

  it("no parameter: a restored cart shows the bar only", async () => {
    menuRead.mockResolvedValue({ producer_id: SHOP, products: [bread] });
    saveCart(SHOP, { [BREAD]: 2 });
    const { result } = renderHook(usePage, { wrapper });
    await waitFor(() => expect(result.current.cart.count).toBe(2));
    expect(result.current.open).toBe(false);
  });
});
