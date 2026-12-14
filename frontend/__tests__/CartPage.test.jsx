/**
 * MEH-4069 follow-up (14/12/2026) — «העגלות שלי»: the header's cart link and
 * the /cart page read every business cart saved in this browser.
 * Cells: 0 / 1 / many carts on the page; the badge at 0 and after a save in
 * this tab; «לרוקן» removes one card; a line that left the menu; a business
 * whose menu cannot be read (stopped taking orders); the − n + stepper saves
 * and − to 0 takes the cart out; the minimum line (below it, at it, none).
 * Real he.json.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, prefetch: _p, ...rest }) => <a href={href} {...rest}>{children}</a>,
  useRouter: () => ({ push: vi.fn() }),
}));

import api from "@/lib/api";
import {
  GetOrderMenuProducersProducerIdOrderMenuGetResponse as MenuSchema,
  GetProducerProducersProducerIdGetResponse as BusinessSchema,
} from "@/lib/generated/api.zod";
import { addToSavedCart, listSavedCarts, saveCart, SAVED_CART_MAX_AGE_MS } from "@/lib/order-cart-saved";
import CartClient from "@/app/[locale]/cart/CartClient";
import HeaderCartLink from "@/components/HeaderCartLink";
import { contractRow, uuidFor } from "./helpers/contract-row";

const BAKERY = uuidFor("bakery");
const DAIRY = uuidFor("dairy");
const CLOSED = uuidFor("closed");
const BREAD = uuidFor("bread");
const CHEESE = uuidFor("cheese");
const GONE = uuidFor("gone");

const product = (id, name, agorot) => ({
  id, name, image_url: null, price_min_agorot: agorot, price_max_agorot: agorot, price_unit: "unit",
  price_is_estimate: false, in_stock: true, contains_alcohol: false, variants: [], option_groups: [],
});
const menu = (producerId, products, minimum = null) =>
  contractRow(MenuSchema, { producer_id: producerId, products, slots: [], stock: [], pickup_points: [], min_order_agorot: minimum });
const business = (id, name, slug) => contractRow(BusinessSchema, { id, name, slug });

const READS = {
  [`/producers/${BAKERY}`]: business(BAKERY, "המאפייה של רותי", "rutis-bakery"),
  [`/producers/${BAKERY}/order-menu`]: menu(BAKERY, [product(BREAD, "חלה", 2800)]),
  [`/producers/${DAIRY}`]: business(DAIRY, "המחלבה בגליל", "galil-dairy"),
  [`/producers/${DAIRY}/order-menu`]: menu(DAIRY, [product(CHEESE, "גבינת עיזים", 4500)]),
  [`/producers/${CLOSED}`]: business(CLOSED, "משק סגור", "closed-farm"),
};

const show = (ui) =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>
    </SWRConfig>,
  );

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.get).mockReset();
  vi.mocked(api.get).mockImplementation(async (path) => {
    if (path in READS) return { data: READS[path] };
    throw Object.assign(new Error("404"), { response: { status: 404 } });
  });
});

describe("saved carts, all at once", () => {
  it("control: the fixtures parse as the contract's menu and business", () => {
    expect(MenuSchema.safeParse(READS[`/producers/${BAKERY}/order-menu`]).success).toBe(true);
    expect(BusinessSchema.safeParse(READS[`/producers/${BAKERY}`]).success).toBe(true);
  });

  it("lists every business's cart, the newest first, and drops one older than a week", () => {
    const now = Date.now();
    saveCart(BAKERY, { [BREAD]: 1 }, now - 1000);
    saveCart(DAIRY, { [CHEESE]: 2 }, now);
    saveCart(CLOSED, { [GONE]: 1 }, now - SAVED_CART_MAX_AGE_MS - 1);
    localStorage.setItem("unrelated", "x");
    expect(listSavedCarts(now).map((c) => c.producerId)).toEqual([DAIRY, BAKERY]);
    expect(localStorage.getItem(`meh_cart_${CLOSED}`)).toBeNull();
  });

  it("addToSavedCart adds to what is saved and keeps the per-line limit", () => {
    addToSavedCart(BAKERY, BREAD);
    addToSavedCart(BAKERY, BREAD, 2);
    expect(listSavedCarts()[0].picks).toEqual({ [BREAD]: 3 });
    const before = listSavedCarts()[0].picks;
    expect(addToSavedCart(BAKERY, BREAD, 10_000)).toEqual(before);
  });
});

describe("/cart", () => {
  it("the stepper saves the new quantity, and − to 0 takes the cart out", async () => {
    saveCart(BAKERY, { [BREAD]: 1 });
    show(<CartClient />);
    const card = await screen.findByTestId("cart-business");
    act(() => within(card).getByTestId("order-plus").click());
    await waitFor(() => expect(listSavedCarts()[0].picks).toEqual({ [BREAD]: 2 }));
    await waitFor(() => expect(within(card).getByTestId("order-qty").textContent).toBe("2"));
    act(() => within(card).getByTestId("order-minus").click());
    act(() => within(card).getByTestId("order-minus").click());
    await waitFor(() => expect(listSavedCarts()).toEqual([]));
    expect(await screen.findByText(he.cart.empty_title)).toBeTruthy();
  });

  it("the minimum: how much is missing below it, nothing once it is reached", async () => {
    READS[`/producers/${BAKERY}/order-menu`] = menu(BAKERY, [product(BREAD, "חלה", 2800)], 5000);
    try {
      saveCart(BAKERY, { [BREAD]: 1 });
      show(<CartClient />);
      const card = await screen.findByTestId("cart-business");
      expect((await within(card).findByTestId("cart-min-short")).textContent).toContain("22");
      act(() => within(card).getByTestId("order-plus").click());
      await waitFor(() => expect(within(card).queryByTestId("cart-min-short")).toBeNull());
    } finally {
      READS[`/producers/${BAKERY}/order-menu`] = menu(BAKERY, [product(BREAD, "חלה", 2800)]);
    }
  });

  it("0 carts: the empty state, with a way to the businesses", async () => {
    show(<CartClient />);
    expect(await screen.findByText(he.cart.empty_title)).toBeTruthy();
    expect(screen.getByRole("link", { name: he.my_orders.empty_cta }).getAttribute("href")).toBe("/producers");
    expect(screen.queryByTestId("cart-list")).toBeNull();
  });

  it("1 cart: its lines, total and «להמשך ההזמנה» to the business page", async () => {
    saveCart(BAKERY, { [BREAD]: 2 });
    show(<CartClient />);
    const card = await screen.findByTestId("cart-business");
    await within(card).findByText("חלה");
    expect(within(card).getByTestId("order-qty").textContent).toBe("2");
    expect(within(card).getByTestId("product-thumb")).toBeTruthy();
    expect(within(card).getByTestId("cart-total").textContent).toContain("56");
    expect(within(card).queryByTestId("cart-min-short")).toBeNull(); // no minimum set
    expect(within(card).getByTestId("cart-continue").getAttribute("href")).toBe("/rutis-bakery");
    expect(screen.queryByText(he.cart.empty_title)).toBeNull();
  });

  it("many carts: one card each; «לרוקן» removes that one only", async () => {
    saveCart(BAKERY, { [BREAD]: 1 }, Date.now() - 1000);
    saveCart(DAIRY, { [CHEESE]: 1 });
    show(<CartClient />);
    await waitFor(() => expect(screen.getAllByTestId("cart-business")).toHaveLength(2));
    const dairy = screen.getAllByTestId("cart-business")[0];
    expect(dairy.getAttribute("data-producer-id")).toBe(DAIRY);
    act(() => within(dairy).getByTestId("cart-clear").click());
    await waitFor(() => expect(screen.getAllByTestId("cart-business")).toHaveLength(1));
    expect(screen.getByTestId("cart-business").getAttribute("data-producer-id")).toBe(BAKERY);
  });

  it("a line that left the menu is left out, and the card says so", async () => {
    saveCart(BAKERY, { [BREAD]: 1, [GONE]: 3 });
    show(<CartClient />);
    const card = await screen.findByTestId("cart-business");
    await within(card).findByTestId("cart-some-gone");
    expect(within(card).getByTestId("cart-total").textContent).toContain("28");
  });

  it("a business that stopped taking orders: a line and «לרוקן», no «להמשך ההזמנה»", async () => {
    saveCart(CLOSED, { [GONE]: 1 });
    show(<CartClient />);
    const card = await screen.findByTestId("cart-business");
    expect((await within(card).findByTestId("cart-not-orderable")).textContent).toBe(he.cart.not_taking);
    expect(within(card).queryByTestId("cart-continue")).toBeNull();
    expect(within(card).getByTestId("cart-clear")).toBeTruthy();
  });
});

describe("the header's cart link", () => {
  it("is drawn with no carts, with no badge, and links to /cart", () => {
    show(<HeaderCartLink />);
    const link = screen.getByTestId("header-cart-link");
    expect(link.getAttribute("href")).toBe("/cart");
    expect(screen.queryByTestId("header-cart-count")).toBeNull();
  });

  it("counts the items of every cart, and follows a save made in this tab", async () => {
    saveCart(BAKERY, { [BREAD]: 2 });
    show(<HeaderCartLink />);
    expect((await screen.findByTestId("header-cart-count")).textContent).toBe("2");
    act(() => saveCart(DAIRY, { [CHEESE]: 3 }));
    await waitFor(() => expect(screen.getByTestId("header-cart-count").textContent).toBe("5"));
    expect(screen.getByTestId("header-cart-link").getAttribute("aria-label")).toBe("העגלות שלי, 5 פריטים");
  });
});
