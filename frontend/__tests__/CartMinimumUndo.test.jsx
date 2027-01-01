/**
 * 23/12/2026 (Sapir): the bar that fills to the business's minimum order, and
 * «ביטול» after a product was taken out of /cart. Real he.json.
 * Cells: no minimum / below it / already at it / reached while looking / back
 * under it; a removed line: first of many, the last one, another tab changed
 * the cart meanwhile, the line is back already, storage refuses.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/i18n/navigation", async () => {
  const { default: NextLink } = await import("next/link");
  return {
    Link: ({ prefetch: _p, ...rest }) => <NextLink prefetch={false} {...rest} />,
    useRouter: () => ({ push: vi.fn() }),
  };
});

import api from "@/lib/api";
import {
  GetOrderMenuProducersProducerIdOrderMenuGetResponse as MenuSchema,
  GetProducerProducersProducerIdGetResponse as BusinessSchema,
} from "@/lib/generated/api.zod";
import { PreviewModeProvider } from "@/lib/preview-mode";
import { readSavedCart, restoreCartLine, saveCart } from "@/lib/order-cart-saved";
import CartClient from "@/app/[locale]/cart/CartClient";
import MinOrderProgress from "@/components/public/MinOrderProgress";
import OrderBar from "@/components/public/OrderBar";
import Toaster from "@/components/Toaster";
import { closeToast, getToasts } from "@/lib/toast";
import { contractRow, uuidFor } from "./helpers/contract-row";

const BAKERY = uuidFor("bakery");
const [BREAD, CAKE, ROLL] = ["bread", "cake", "roll"].map(uuidFor);
const REACHED = he.producer.detail.order_cart.min_reached;

const product = (id, name) => ({
  id, name, image_url: null, price_min_agorot: 2000, price_max_agorot: 2000, price_unit: "unit",
  price_is_estimate: false, in_stock: true, contains_alcohol: false, variants: [], option_groups: [],
});

const withText = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>
);

afterEach(() => act(() => getToasts().forEach((t) => closeToast(t.key))));

describe("the bar to the minimum order", () => {
  const bar = (total, props = {}) => withText(<MinOrderProgress total={total} minimum={10000} shortText="חסר" {...props} />);
  const fill = () => screen.getByTestId("min-order-fill").style.transform;

  it.each([
    ["no minimum", 4000, { minimum: null }],
    ["a cart that is already at it", 10000, {}],
  ])("draws nothing: %s", (_name, total, props) => {
    render(bar(total, props));
    expect(screen.queryByTestId("min-order")).toBeNull();
  });

  it("fills with the cart, says when it is reached, and goes back under it", () => {
    const { rerender } = render(bar(4000));
    expect(fill()).toBe("scaleX(0.4)");
    expect(screen.getByRole("status").textContent).toBe("");
    rerender(bar(12000));
    expect(fill()).toBe("scaleX(1)");
    expect(screen.getByRole("status").textContent).toBe(REACHED);
    expect(screen.queryByTestId("cart-min-short")).toBeNull();
    rerender(bar(9000));
    expect(fill()).toBe("scaleX(0.9)");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("over a page it leaves a moment after it was reached; in the cart it stays", () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(<>{bar(4000)}{bar(4000, { leaves: true })}</>);
      rerender(<>{bar(10000)}{bar(10000, { leaves: true })}</>);
      expect(screen.getAllByTestId("min-order")).toHaveLength(2);
      act(() => vi.advanceTimersByTime(3000));
      expect(screen.getAllByTestId("min-order")).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("the order bar of a business with a minimum shows it", () => {
    const orderBar = (minimum) => withText(
      <OrderBar producer={{ id: "p", name: "מאפייה" }} count={1} totalAgorot={4000} minimumAgorot={minimum} onOpen={() => {}} />,
    );
    const { rerender } = render(orderBar(10000));
    expect(screen.getByTestId("min-order").textContent).toContain("60");
    rerender(orderBar(null));
    expect(screen.queryByTestId("min-order")).toBeNull();
    rerender(<PreviewModeProvider ownerOrderMenu manualOrder>{orderBar(10000)}</PreviewModeProvider>);
    expect(screen.getByTestId("order-bar-open")).toBeTruthy();
    expect(screen.queryByTestId("min-order")).toBeNull();
  });
});

describe("«ביטול» after a product left the cart", () => {
  beforeEach(() => {
    localStorage.clear();
    const reads = {
      [`/producers/${BAKERY}`]: contractRow(BusinessSchema, { id: BAKERY, name: "המאפייה של רותי", slug: "rutis-bakery" }),
      [`/producers/${BAKERY}/order-menu`]: contractRow(MenuSchema, {
        producer_id: BAKERY, slots: [], stock: [], pickup_points: [], min_order_agorot: null,
        products: [product(BREAD, "חלה"), product(CAKE, "עוגה"), product(ROLL, "לחמנייה")],
      }),
    };
    vi.mocked(api.get).mockImplementation(async (path) => ({ data: reads[path] }));
  });
  const show = (picks) => {
    saveCart(BAKERY, picks);
    const cache = new Map();
    const page = (inCart) => <SWRConfig value={{ provider: () => cache, dedupingInterval: 0 }}>{withText(<>{inCart && <CartClient />}<Toaster /></>)}</SWRConfig>;
    const { rerender } = render(page(true));
    return { leave: () => rerender(page(false)) };
  };
  const lines = () => Object.entries(readSavedCart(BAKERY) ?? {});
  /** Take the nth line out, whatever its quantity. */
  const takeOut = async (n) => {
    const row = within((await screen.findAllByTestId("order-sheet-line"))[n]);
    for (let left = Number(row.getByTestId("order-qty").textContent); left > 0; left -= 1) fireEvent.click(row.getByTestId("order-minus"));
  };

  // An iPhone gives a tapped button no focus (lib/opener.js).
  it.each([["focused", true], ["tapped on an iPhone", false]])("puts the line back in its place, and focus goes to the next line meanwhile (%s)", async (_name, focused) => {
    show({ [BREAD]: 1, [CAKE]: 3 });
    const bin = (await screen.findAllByTestId("order-minus"))[0];
    if (focused) bin.focus();
    fireEvent.click(bin);
    expect(lines()).toEqual([[CAKE, 3]]);
    expect(await screen.findByText(he.cart.line_removed)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("order-minus")).toHaveFocus());
    fireEvent.click(screen.getByRole("button", { name: he.common.undo }));
    expect(lines()).toEqual([[BREAD, 1], [CAKE, 3]]);
    await waitFor(() => expect(screen.getAllByTestId("order-sheet-line")).toHaveLength(2));
    expect(screen.queryByText(he.cart.line_removed)).toBeNull();
    // …and to the line that came back, not to the page's <body>.
    await waitFor(() => expect(screen.getAllByTestId("order-minus")[0]).toHaveFocus());
  });

  it("the offer ends when the page is left, or the whole cart is emptied", async () => {
    const { leave } = show({ [BREAD]: 1, [CAKE]: 1, [ROLL]: 1 });
    await takeOut(0);
    expect(await screen.findByTestId("toast-action")).toBeTruthy();
    fireEvent.click(screen.getByTestId("cart-clear"));
    fireEvent.click(await screen.findByRole("button", { name: he.cart.clear_confirm_yes }));
    await waitFor(() => expect(screen.queryByTestId("toast-action")).toBeNull());
    expect(lines()).toEqual([]);
    act(() => { saveCart(BAKERY, { [BREAD]: 1, [CAKE]: 1 }); });
    await takeOut(0);
    expect(await screen.findByTestId("toast-action")).toBeTruthy();
    leave();
    expect(screen.queryByTestId("toast-action")).toBeNull();
  });

  it("a lower quantity that is not a removal offers nothing", async () => {
    show({ [BREAD]: 2 });
    fireEvent.click(await screen.findByTestId("order-minus"));
    expect(lines()).toEqual([[BREAD, 1]]);
    expect(screen.queryByText(he.cart.line_removed)).toBeNull();
  });

  it("the last line too: the cart is gone, and comes back", async () => {
    show({ [BREAD]: 1 });
    await takeOut(0);
    expect(await screen.findByText(he.cart.empty_title)).toBeTruthy();
    fireEvent.click(screen.getByTestId("toast-action"));
    expect(await screen.findByTestId("cart-business")).toBeTruthy();
    expect(lines()).toEqual([[BREAD, 1]]);
  });

  it("keeps what another tab did to the cart meanwhile", async () => {
    show({ [BREAD]: 1, [CAKE]: 1 });
    await takeOut(0);
    act(() => { saveCart(BAKERY, { [CAKE]: 4, [ROLL]: 2 }); });
    fireEvent.click(await screen.findByTestId("toast-action"));
    expect(lines()).toEqual([[BREAD, 1], [CAKE, 4], [ROLL, 2]]);
  });

  it("a line that is back already keeps its quantity", () => {
    saveCart(BAKERY, { [BREAD]: 5 });
    expect(restoreCartLine(BAKERY, { key: BREAD, qty: 1, at: 0 })).toBe(true);
    expect(lines()).toEqual([[BREAD, 5]]);
  });

  it("says so when the browser refuses to save the undo", async () => {
    show({ [BREAD]: 1, [CAKE]: 1 });
    await takeOut(0);
    const fault = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("no", "QuotaExceededError"); });
    fireEvent.click(await screen.findByTestId("toast-action"));
    expect(await screen.findByText(he.error.generic)).toBeTruthy();
    fault.mockRestore();
  });

  it("the lines below slide up, and nothing moves under reduced motion", async () => {
    const moved = [];
    Element.prototype.animate = function animate() { if (["UL", "LI"].includes(this.tagName)) moved.push(this); return { finished: Promise.resolve(), cancel() {} }; };
    Range.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 8, height: 20 });
    let y = 0;
    const box = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ top: (y += 10), left: 0, width: 10, height: y }));
    try {
      show({ [BREAD]: 1, [CAKE]: 1, [ROLL]: 1 });
      await screen.findAllByTestId("order-sheet-line");
      expect(moved).toHaveLength(0);
      await takeOut(0);
      await waitFor(() => expect(moved.length).toBeGreaterThan(0));
      const before = moved.length;
      window.matchMedia = vi.fn().mockImplementation((q) => ({ matches: q.includes("reduced-motion"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
      await takeOut(0);
      expect(moved).toHaveLength(before);
    } finally {
      delete Element.prototype.animate;
      delete Range.prototype.getBoundingClientRect;
      box.mockRestore();
    }
  });
});
