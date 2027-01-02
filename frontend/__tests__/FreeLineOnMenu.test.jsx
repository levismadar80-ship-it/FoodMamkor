// MEH-4821: a name typed as «פריט שלא בתפריט» that is on the menu after all.
// Cells: no match / one / many sizes; the name of a line already on the cart.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import FreeLines from "@/components/dashboard/orders/FreeLines";
import { menuMatches, menuRows } from "@/lib/menu-match";
import { MAX_LINES } from "@/lib/order-cart-picks";

const product = (id, name, over = {}) => ({ id, name, in_stock: true, price_max_agorot: 3800, variants: [], option_groups: [], ...over });
const MENU = [
  product("cake", "עוגת שמרים"),
  product("bread", "חלה", { variants: [{ id: "s", name: "קטנה", in_stock: true, price_agorot: 1500 }, { id: "l", name: "גדולה", in_stock: true, price_agorot: 2500 }, { id: "x", name: "ענקית", in_stock: false }] }),
  product("gone", "בייגל", { in_stock: false }),
  product("dish", "מגש", { option_groups: [{ min_select: 1 }] }),
];
function show(picks = {}) {
  const onChange = vi.fn();
  render(<NextIntlClientProvider locale="he" messages={he}><FreeLines lines={[]} products={MENU} picks={picks} onChange={onChange} /></NextIntlClientProvider>);
  fireEvent.click(screen.getByTestId("free-line-open"));
  return onChange;
}
const type = (id, value) => fireEvent.change(screen.getByTestId(id), { target: { value } });
const plain = (text) => text.replace(/[\u2060\u2066-\u2069]/g, "").replace(/\u00a0/g, " ");

describe("menuMatches", () => {
  const found = (name) => menuMatches(name, menuRows(MENU)).map((r) => r.key);
  it("takes the same name, whatever its spaces and quote marks, and never a part of it", () => {
    expect(found("  עוגת   שמרים ")).toEqual(["cake"]);
    expect(found('"עוגת שמרים"')).toEqual(["cake"]);
    expect(found("עוגת")).toEqual([]);
    expect(found("")).toEqual([]);
  });
  it("offers the sizes in stock, and nothing that one tap cannot add", () => {
    expect(found("חלה")).toHaveLength(2);
    expect(found("בייגל")).toEqual([]);
    expect(found("מגש")).toEqual([]);
  });
});

describe("the form", () => {
  it("no match: only says the item stays out of the menu", () => {
    show();
    type("free-line-name", "מגש פיתות");
    expect(screen.queryByTestId("free-line-on-menu")).toBeNull();
    expect(screen.getByText("הפריט נוסף רק להזמנה הזאת, ולא לתפריט.")).toBeInTheDocument();
  });
  it("one match: adds it from the menu, on top of what is in the cart, and closes", () => {
    const onChange = show({ cake: 2 });
    type("free-line-name", "עוגת שמרים");
    type("free-line-qty", "3");
    expect(plain(screen.getByTestId("free-line-on-menu").textContent)).toBe('"עוגת שמרים" כבר בתפריט שלכם, ב-38 ₪.הוספה מהתפריט');
    fireEvent.click(screen.getByTestId("free-line-from-menu"));
    expect(onChange).toHaveBeenCalledWith("cake", 5);
    expect(screen.queryByTestId("free-line-form")).toBeNull();
  });
  it("past 99 with what is in the cart: adds nothing, stays open and says the limit", () => {
    const onChange = show({ cake: 95 });
    type("free-line-name", "עוגת שמרים");
    type("free-line-qty", "10");
    fireEvent.click(screen.getByTestId("free-line-from-menu"));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByTestId("free-line-name")).toHaveValue("עוגת שמרים");
    expect(screen.getByText(/99/)).toBeInTheDocument();
  });
  it("a full cart: a new menu line is not offered, one that is in the cart is", () => {
    show({ ...Object.fromEntries(Array.from({ length: MAX_LINES - 1 }, (_, i) => [`p${i}`, 1])), cake: 1 });
    type("free-line-name", "חלה");
    expect(screen.queryByTestId("free-line-on-menu")).toBeNull();
    type("free-line-name", "עוגת שמרים");
    expect(screen.getByTestId("free-line-on-menu")).toBeInTheDocument();
  });
  it("many sizes: a button for each, with its price", () => {
    show();
    type("free-line-name", "חלה");
    expect(screen.getAllByTestId("free-line-from-menu").map((b) => plain(b.textContent))).toEqual(["חלה · קטנה, 15 ₪", "חלה · גדולה, 25 ₪"]);
  });
});
