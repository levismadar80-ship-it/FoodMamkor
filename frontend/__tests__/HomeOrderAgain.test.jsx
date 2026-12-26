// MEH-4697 — the home page's «להזמין שוב» shelf and «הזמנה פעילה» bar:
// shelf 0 / 1 / many / loading, the tap that fills the cart, the pre-paint
// key, and the bar 0 / 1 / many.
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { render, screen, fireEvent, within, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

const push = vi.fn();
vi.mock("next-intl", () => {
  const t = (key, values) => (values ? `${key}:${JSON.stringify(values)}` : key);
  t.has = (key) => key.startsWith("my_orders.status.");
  return { useTranslations: () => t, useLocale: () => "he" };
});
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => createElement("a", { href, ...rest }, children),
  useRouter: () => ({ push }),
}));
vi.mock("@/components/ui/ProductThumb", () => ({ default: () => <span data-testid="thumb" /> }));
const stash = vi.fn(() => true);
vi.mock("@/lib/order-again", () => ({ stashOrderAgain: (...a) => stash(...a) }));

import { HomeOrderAgainShelf, HomeActiveOrderBar, ORDER_AGAIN_PREPAINT_SCRIPT, BAR_CLEARANCE_VAR } from "@/app/[locale]/home/HomeOrderAgain";
import { ORDER_AGAIN_HINT_KEY } from "@/lib/use-home-orders";

const order = (over = {}) => ({
  id: "o1",
  producer_id: "11111111-1111-4111-8111-111111111111",
  producer_name: "מאפיית רוח השדה",
  producer_image_url: null,
  status: "handed",
  fulfilment: "pickup",
  slot_start: "2026-12-18T10:00:00Z",
  slot_end: "2026-12-18T11:00:00Z",
  items: [
    { product_id: "p1", variant_id: null, name: "לחם כוסמין", qty: 1 },
    { product_id: "p2", variant_id: null, name: "חלה", qty: 2 },
    { product_id: "p3", variant_id: null, name: "עוגיות", qty: 1 },
  ],
  ...over,
});

beforeEach(() => {
  push.mockClear();
  stash.mockClear();
});

describe("HomeOrderAgainShelf", () => {
  it("0 orders, loaded → draws nothing and holds no space", () => {
    render(<HomeOrderAgainShelf items={[]} />);
    expect(screen.queryByTestId("home-order-again")).toBeNull();
    expect(screen.queryByTestId("home-order-again-placeholder")).toBeNull();
  });

  it("0 orders, still loading for a browser that had a shelf → card frames", () => {
    render(<HomeOrderAgainShelf items={[]} reserve />);
    const ph = screen.getByTestId("home-order-again-placeholder");
    expect(ph.getAttribute("aria-busy")).toBe("true");
    expect(ph.hidden).toBe(false);
    expect(screen.queryAllByTestId("home-order-again-card")).toHaveLength(0);
  });

  it("before hydration the frames are hidden until the pre-paint script shows them", () => {
    render(<HomeOrderAgainShelf items={[]} hydrated={false} />);
    expect(screen.getByTestId("home-order-again-placeholder").hidden).toBe(true);
    expect(renderToString(<HomeOrderAgainShelf items={[]} hydrated={false} />)).toContain(`<script>${ORDER_AGAIN_PREPAINT_SCRIPT}</script>`);
  });

  it("the pre-paint script reads the key the hook writes", () => {
    expect(ORDER_AGAIN_PREPAINT_SCRIPT).toContain(`localStorage.getItem("${ORDER_AGAIN_HINT_KEY}")==="1"`);
  });

  it("1 order → one card: business, «X ועוד N», the link to every order", () => {
    render(<HomeOrderAgainShelf items={[order()]} />);
    const card = screen.getByTestId("home-order-again-card");
    expect(within(card).getByText("מאפיית רוח השדה")).toBeTruthy();
    expect(within(card).getByText('my_orders.items_more:{"name":"לחם כוסמין","count":2}')).toBeTruthy();
    expect(screen.getByTestId("home-order-again-all").getAttribute("href")).toBe("/my-orders");
  });

  it("many orders → a card each", () => {
    render(<HomeOrderAgainShelf items={[order(), order({ id: "o2", producer_id: "b2", producer_name: "משק ברק" })]} />);
    expect(screen.getAllByTestId("home-order-again-card")).toHaveLength(2);
  });

  it("«להזמין שוב» puts the order's lines in the cart and opens the business page", () => {
    const o = order();
    render(<HomeOrderAgainShelf items={[o]} />);
    fireEvent.click(screen.getByTestId("home-order-again-button"));
    expect(stash).toHaveBeenCalledWith(o.producer_id, o.items);
    expect(push).toHaveBeenCalledWith(`/producer/${o.producer_id}`);
  });
});

describe("HomeActiveOrderBar", () => {
  it("0 running orders → no bar", () => {
    render(<HomeActiveOrderBar orders={[]} />);
    expect(screen.queryByTestId("home-active-order-bar")).toBeNull();
  });

  it("a parcel says the day it goes out, not a pickup with hours (MEH-4293)", () => {
    render(<HomeActiveOrderBar orders={[order({ status: "confirmed", fulfilment: "shipping" })]} />);
    const bar = screen.getByTestId("home-active-order-bar").textContent;
    expect(bar).toContain("order_status.when_shipping");
    expect(bar).not.toContain("when_pickup");
  });

  it("1 running order → label, business, status and hand-over, linking to its page", () => {
    render(<HomeActiveOrderBar orders={[order({ status: "confirmed" })]} />);
    const bar = screen.getByTestId("home-active-order-bar");
    expect(bar.getAttribute("href")).toBe("/order/o1");
    expect(bar.textContent).toContain("home.active_order.label · ");
    expect(bar.textContent).toContain("מאפיית רוח השדה");
    expect(bar.textContent).toContain("my_orders.status.confirmed");
    expect(bar.textContent).toContain("order_status.when_pickup_no_address");
    expect(bar.textContent).toContain("home.active_order.details");
  });

  it("a delivery reads as a delivery, and a day order without an hour yet says so", () => {
    const { rerender } = render(<HomeActiveOrderBar orders={[order({ status: "pending", fulfilment: "delivery" })]} />);
    expect(screen.getByTestId("home-active-order-bar").textContent).toContain("order_status.when_delivery");
    rerender(<HomeActiveOrderBar orders={[order({ status: "confirmed", time_coordinated: true })]} />);
    expect(screen.getByTestId("home-active-order-bar").textContent).toContain("order_status.when_day");
  });

  it("many running orders → a count, linking to «ההזמנות שלי»", () => {
    render(<HomeActiveOrderBar orders={[order({ status: "confirmed" }), order({ id: "o2", status: "pending" })]} />);
    const bar = screen.getByTestId("home-active-order-bar");
    expect(bar.getAttribute("href")).toBe("/my-orders");
    expect(bar.textContent).toContain('home.active_order.many:{"count":2}');
    expect(bar.textContent).toContain("home.active_order.all");
  });
  it("while shown it tells BackToTop its height; gone → the room is given back", () => {
    const { rerender } = render(<HomeActiveOrderBar orders={[order({ status: "confirmed" })]} />);
    expect(document.documentElement.style.getPropertyValue(BAR_CLEARANCE_VAR)).toMatch(/^\d+px$/);
    rerender(<HomeActiveOrderBar orders={[]} />);
    expect(document.documentElement.style.getPropertyValue(BAR_CLEARANCE_VAR)).toBe("");
  });

  it("steps aside while the site footer is on screen, so its links are never under the bar", () => {
    /** @type {((entries: any[]) => void) | undefined} */
    let fire;
    const original = window.IntersectionObserver;
    window.IntersectionObserver = /** @type {any} */ (class {
      constructor(cb) { fire = cb; }
      observe() {}
      disconnect() {}
    });
    const footer = document.createElement("footer");
    footer.dataset.siteFooter = "";
    document.body.append(footer);
    try {
      render(<HomeActiveOrderBar orders={[order({ status: "confirmed" })]} />);
      expect(screen.getByTestId("home-active-order-bar")).toBeTruthy();
      // A fast scroll queues two entries in one call; only the last is current (MEH-4711).
      act(() => fire?.([{ isIntersecting: false }, { isIntersecting: true }]));
      expect(screen.queryByTestId("home-active-order-bar")).toBeNull();
      expect(document.documentElement.style.getPropertyValue(BAR_CLEARANCE_VAR)).toBe("");
      act(() => fire?.([{ isIntersecting: true }, { isIntersecting: false }]));
      expect(screen.getByTestId("home-active-order-bar")).toBeTruthy();
    } finally {
      footer.remove();
      window.IntersectionObserver = original;
    }
  });
});
