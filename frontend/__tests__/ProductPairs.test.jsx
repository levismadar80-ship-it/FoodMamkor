/**
 * «מתאים גם»: what the business named beside a product, offered in the order.
 * Cells: none / one / three / more · already in the cart, sold out, with
 * sizes, alcohol, not on a day the order can take · a tap adds the least the
 * product takes · the owner picks, removes, and stops at three.
 */
import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

import OrderStepper from "@/components/public/OrderStepper";
import OrderPairs from "@/components/public/OrderPairs";
import ProductPairsField from "@/components/dashboard/orders/ProductPairsField";
import { pairsFor } from "@/lib/product-pairs";

const wrap = (ui) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>);

const NOW = new Date("2026-12-27T08:00:00Z"); // Sunday
const SUNDAY = "2027-01-03T08:00:00Z";
const MONDAY = "2027-01-04T08:00:00Z";
const slots = [SUNDAY, MONDAY].map((start) => ({ start, fulfilment: "pickup" }));
const product = (id, more = {}) => ({
  id, name: `מוצר ${id}`, in_stock: true, price_min_agorot: 2400, price_max_agorot: 2400, price_unit: "unit",
  variants: [], option_groups: [], pairs_with: [], ...more,
});
const offered = (products, { slot = "", stock = [], shipping = false, picks = { bread: 1 } } = {}) => {
  const byId = new Map(products.map((p) => [p.id, p]));
  return pairsFor(picks, byId, { menu: { stock }, slots, slot, shipping, now: NOW }).map((p) => p.id);
};
const bread = (...pairs) => product("bread", { pairs_with: pairs });

describe("which products are offered", () => {
  it("none named, none offered", () => {
    expect(offered([bread(), product("jam")])).toEqual([]);
  });

  it("the named ones, in the business's order, three at most over the cart", () => {
    const rest = ["a", "b", "c", "d"].map((id) => product(id));
    expect(offered([bread("c", "a"), ...rest])).toEqual(["c", "a"]);
    const cake = product("cake", { pairs_with: ["a", "b", "d"] });
    expect(offered([bread("c", "a"), cake, ...rest], { picks: { bread: 1, cake: 1 } })).toEqual(["c", "a", "b"]);
  });

  it.each([
    ["already in the cart", {}, { picks: { bread: 1, jam: 1 } }],
    ["sold out", { in_stock: false }],
    ["alcohol", { contains_alcohol: true }],
    ["chosen by size", { variants: [{ id: "s", in_stock: true }, { id: "l", in_stock: true }] }],
    ["none left on any day", {}, { stock: ["2027-01-03", "2027-01-04"].map((day) => ({ day, product_id: "jam", left: 0 })) }],
    ["fewer left than its minimum", { min_order_qty: 6 }, { stock: ["2027-01-03", "2027-01-04"].map((day) => ({ day, product_id: "jam", left: 5 })) }],
    ["not sent, in a parcel", {}, { shipping: true }],
    ["one line too many for the cart", {}, { picks: { bread: 1, ...Object.fromEntries(Array.from({ length: 49 }, (_, i) => [`x${i}`, 1])) } }],
    ["not made on the day she picked", { available_weekdays: 2 }, { slot: SUNDAY }],
  ])("not one that is %s", (_why, fields, order) => {
    expect(offered([bread("jam"), product("jam", fields)], order)).toEqual([]);
  });

  it("one made only on another day is offered until she picks a day", () => {
    const list = [bread("jam"), product("jam", { available_weekdays: 2 })];
    expect(offered(list)).toEqual(["jam"]);
    expect(offered(list, { slot: MONDAY })).toEqual(["jam"]);
  });
});

describe("in the order", () => {
  it("draws nothing with nothing to offer", () => {
    wrap(<OrderPairs products={[]} onAdd={vi.fn()} />);
    expect(screen.queryByTestId("order-pairs")).toBeNull();
  });

  it("says the name, the price and the rule, and one tap adds the least", () => {
    const onAdd = vi.fn();
    wrap(<OrderPairs products={[product("jam", { min_order_qty: 2 })]} onAdd={onAdd} />);
    expect(screen.getByRole("region", { name: "מתאים גם" })).toBeTruthy();
    expect(screen.getByTestId("order-pair").textContent.replace(/\u00A0/g, " ")).toContain("24 ₪ · מזמינים לפחות 2");
    fireEvent.click(screen.getByTestId("order-add"));
    expect(onAdd).toHaveBeenCalledWith("jam", 2);
  });

  it.each([[false, "order-plus"], [true, "order-minus"]])("the focus goes with the product to its new line (last one left: %s)", async (last, target) => {
    function Sheet() {
      const [added, setAdded] = useState(false);
      return (
        <form>
          <ul data-testid="order-sheet-lines">
            {added && <li><OrderStepper product={{ id: "jam", name: "ריבה", in_stock: true, left: last ? 1 : null }} qty={1} onChange={() => {}} /></li>}
          </ul>
          <OrderPairs products={[product("jam")]} onAdd={() => setAdded(true)} />
        </form>
      );
    }
    wrap(<Sheet />);
    fireEvent.click(screen.getByTestId("order-add"));
    await waitFor(() => expect(screen.getByTestId(target)).toHaveFocus());
  });
});

describe("the owner's pick", () => {
  const mine = ["bread", "a", "b", "c", "d", "e"].map((id) => product(id, { is_orderable: id !== "d", can_pair: id !== "e" }));
  const field = (pairs, products = mine) => {
    const onSave = vi.fn();
    wrap(<ProductPairsField product={{ ...products[0], pairs_with: pairs }} products={products} busy={false} onSave={onSave} />);
    return onSave;
  };

  it("adds after the ones already there; itself and closed products are not listed", () => {
    const onSave = field(["b"]);
    const select = screen.getByLabelText("להציע איתו גם");
    expect([...select.options].map((o) => o.textContent)).toEqual(["לבחור מוצר", "מוצר a", "מוצר c"]);
    fireEvent.change(select, { target: { value: "a" } });
    expect(onSave).toHaveBeenCalledWith(["b", "a"]);
  });

  it("removes one, and drops one that was deleted since", () => {
    const onSave = field(["a", "gone", "b"]);
    fireEvent.click(screen.getByRole("button", { name: "להסיר את מוצר a" }));
    expect(onSave).toHaveBeenCalledWith(["b"]);
  });

  it("names a hidden product by the words on its tag", () => {
    field(["d"]);
    expect(screen.getByRole("button", { name: "להסיר את מוצר d (לא מוצג עכשיו)" })).toBeVisible();
  });

  it("at three there is nothing more to add", () => {
    field(["a", "b", "c"]);
    expect(screen.queryByLabelText("להציע איתו גם")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });

  it("one that is closed since says so", () => {
    field(["d"]);
    expect(screen.getByText("מוצר d (לא מוצג עכשיו)")).toBeTruthy();
  });

  it("a business with one product does not see it", () => {
    field([], [mine[0]]);
    expect(screen.queryByTestId("pairs-bread")).toBeNull();
  });
});
