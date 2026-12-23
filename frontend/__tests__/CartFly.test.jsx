import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useEffect, useState } from "react";

import OrderStepper from "@/components/public/OrderStepper";
import he from "@/messages/he.json";

/**
 * The product's photo flies to the bag when it is added (Sapir 23/12/2026).
 * What is checked here is WHEN: only after an add that went through, only from
 * a row that asks for it, only to a bag the shopper can see, never under
 * reduced motion. How it looks is checked in a browser.
 */

let reduced;
/** @type {{ el: Element, land: () => void, flight: boolean }[]} */
let animations;
/** @type {Element | null} */
let onTop;

beforeEach(() => {
  reduced = false;
  animations = [];
  onTop = null;
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: query.includes("prefers-reduced-motion") ? reduced : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  Element.prototype.animate = function animate() {
    let land = () => {};
    const finished = new Promise((resolve) => {
      land = () => resolve(undefined);
    });
    animations.push({ el: this, land, flight: Boolean(this.closest("[data-cart-fly-layer]")) });
    return { finished, cancel: () => {} };
  };
  document.elementFromPoint = () => onTop;
});

afterEach(async () => {
  // The module keeps «one in the air»: land whatever a test left flying.
  await landAll();
  delete Element.prototype.animate;
  delete document.elementFromPoint;
});

const landAll = () => act(async () => animations.forEach((a) => a.land()));
const flights = () => animations.filter((a) => a.flight);
const pops = () => animations.filter((a) => a.el.matches('[data-testid="header-cart-count"]'));

function box(el, width) {
  el.getBoundingClientRect = () => ({ left: 10, top: 10, width, height: width });
}

function Row({ optIn = true, start = 0, refuse = false, photo = true, reach = () => {} }) {
  const [qty, setQty] = useState(start);
  useEffect(() => reach(setQty), [reach]);
  return (
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <a href="/cart" data-testid="header-cart-link" id="hidden-bag"><b data-testid="header-cart-count">1</b></a>
      <a href="/cart" data-testid="header-cart-link" id="bag"><b data-testid="header-cart-count">1</b></a>
      <div {...(optIn ? { "data-cart-fly": "" } : {})}>
        <div data-testid="product-thumb">{photo && <img alt="" src="/bread.jpg" />}</div>
        <OrderStepper
          product={{ id: "p1", name: "לחם", in_stock: true }}
          qty={qty}
          onChange={(_id, next) => { if (!refuse) setQty(next); }}
        />
      </div>
    </NextIntlClientProvider>
  );
}

function draw(props) {
  let outside;
  const reach = (set) => { outside = set; };
  const view = render(<Row {...props} reach={reach} />);
  box(view.container.querySelector("#hidden-bag"), 0);
  const bag = view.container.querySelector("#bag");
  box(bag, 44);
  onTop = bag;
  const img = view.container.querySelector("img");
  if (img) {
    Object.defineProperty(img, "complete", { value: true });
    Object.defineProperty(img, "naturalWidth", { value: 160 });
  }
  return { ...view, bag, outside };
}

describe("the photo flies to the bag", () => {
  it("on an add that went through, and the number jumps when it lands", async () => {
    const { bag } = draw();
    fireEvent.click(screen.getByTestId("order-add"));
    expect(flights()).toHaveLength(1);
    expect(flights()[0].el.getAttribute("src")).toContain("/bread.jpg");
    expect(pops()).toHaveLength(0);
    await landAll();
    expect(document.querySelector("[data-cart-fly-layer]").childElementCount).toBe(0);
    expect(pops().map((p) => bag.contains(p.el))).toEqual([true]);
  });

  it("on «+» too, one photo in the air at a time", async () => {
    draw({ start: 1 });
    fireEvent.click(screen.getByTestId("order-plus"));
    fireEvent.click(screen.getByTestId("order-plus"));
    expect(flights()).toHaveLength(1);
    expect(pops()).toHaveLength(1);
    await landAll();
    fireEvent.click(screen.getByTestId("order-plus"));
    expect(flights()).toHaveLength(2);
  });

  it("only the number jumps when the product has no photo", () => {
    draw({ photo: false });
    fireEvent.click(screen.getByTestId("order-add"));
    expect(flights()).toHaveLength(0);
    expect(pops()).toHaveLength(1);
  });

  it.each([
    ["a refused add (the cart is full)", { refuse: true }, "order-add"],
    ["«−»", { start: 2 }, "order-minus"],
    ["a row that did not ask for it (/cart, the owner's order)", { optIn: false }, "order-add"],
  ])("not on %s", (_name, props, press) => {
    draw(props);
    fireEvent.click(screen.getByTestId(press));
    expect(animations).toHaveLength(0);
  });

  it("not when the same quantity comes later from elsewhere (another tab)", () => {
    const now = vi.spyOn(performance, "now");
    const { outside } = draw({ refuse: true });
    now.mockReturnValue(1000);
    fireEvent.click(screen.getByTestId("order-add"));
    now.mockReturnValue(9000);
    act(() => outside(1));
    expect(screen.getByTestId("order-qty").textContent).toBe("1");
    expect(animations).toHaveLength(0);
    now.mockRestore();
  });

  it("not when an open sheet covers the bag", () => {
    draw();
    onTop = document.body;
    fireEvent.click(screen.getByTestId("order-add"));
    expect(animations).toHaveLength(0);
  });

  it("not under reduced motion", () => {
    draw();
    reduced = true;
    fireEvent.click(screen.getByTestId("order-add"));
    expect(animations).toHaveLength(0);
  });
});
