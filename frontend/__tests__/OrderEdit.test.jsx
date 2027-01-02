/**
 * Refs MEH-3962 — «לשנות» on an order that was taken on: which orders offer
 * it, what the form sends, and what the card says after the save.
 *
 * 5-state: the menu list with 0 / 1 / many products to add; the form closed /
 * open; the result shown / closed. Rendered with the real he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/product-orders", async (actual) => ({ ...(await actual()), loadMenuForOwner: vi.fn() }));

import api from "@/lib/api";
import { loadMenuForOwner } from "@/lib/product-orders";
import { addableLines, changeAgorot, needsFinalPrice, startDraft, totalAfter } from "@/lib/order-edit";
import { forgetKeptDrafts } from "@/lib/kept-drafts";
import OrderCard from "@/components/dashboard/orders/OrderCard";
import { orderMessagesOn } from "./helpers/order-messages-on";

const E = he.dashboard.producer.orders.edit;
const line = (id, name, over = {}) => ({
  id, product_id: `p-${id}`, variant_id: null, options: [], name, qty: 1, unit_price_agorot: 2000, price_unit: "unit",
  price_is_estimate: false, contains_alcohol: false, image_url: null, ...over,
});
const product = (id, name, over = {}) => ({
  id: `p-${id}`, name, in_stock: true, contains_alcohol: false, ships: false, price_min_agorot: 1500, price_max_agorot: 1500,
  price_unit: "unit", price_is_estimate: false, variants: [], option_groups: [], ...over,
});
const START = "2030-01-07T08:00:00Z";
const order = (over = {}) => ({
  id: "o-1", producer_id: "biz", status: "confirmed", fulfilment: "pickup", slot_start: START, slot_end: "2030-01-07T10:00:00Z",
  items: [line("a", "חלה", { qty: 2 }), line("b", "עוגה")], estimated_total_agorot: 6000, final_total_agorot: null, delivery_fee_agorot: 0,
  customer_name: "דנה לוי", customer_phone: "972501234567", note: null, expires_at: null, age_declared: false, has_estimate: false, paid_at: null, ...over,
});

function Held({ first }) {
  const [held, setHeld] = useState(first);
  return <ul><OrderCard order={held} onChanged={setHeld} /></ul>;
}
const show = (over) =>
  render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem"><Held first={order(over)} /></NextIntlClientProvider>);
const openForm = () => {
  fireEvent.click(screen.getByTestId("order-edit-open"));
  return screen.getByTestId("order-edit-dialog");
};

beforeEach(() => {
  forgetKeptDrafts();
  api.put.mockReset();
  loadMenuForOwner.mockReset().mockResolvedValue({ products: [] });
});

describe("which orders offer it", () => {
  it.each([["confirmed", true], ["ready", true], ["pending", false], ["change_proposed", false], ["handed", false], ["cancelled", false]])("%s: %s", (status, offered) => {
    show({ status });
    expect(Boolean(screen.queryByTestId("order-edit-open"))).toBe(offered);
  });

  it("a request outside the menu has no lines to change", () => {
    show({ is_custom: true, items: [], guests: 5 });
    expect(screen.queryByTestId("order-edit-open")).toBeNull();
  });
});

describe("the form", () => {
  it("save is off until something changes, and the sum follows the change", () => {
    show();
    const form = openForm();
    expect(screen.getByTestId("order-edit-save").disabled).toBe(true);
    fireEvent.click(within(form).getAllByTestId("order-plus")[0]);
    expect(screen.getByTestId("order-edit-save").disabled).toBe(false);
    expect(screen.getByTestId("order-edit-total").textContent).toContain("80");
  });

  it("the sum shown drops the delivery once the server says it is free there", async () => {
    api.get.mockResolvedValue({ data: { free_above_agorot: 8000 } });
    show({ fulfilment: "delivery", delivery_fee_agorot: 3000 });
    const form = openForm();
    await waitFor(() => expect(api.get).toHaveBeenCalledWith("/producers/me/product-orders/o-1/free-delivery"));
    fireEvent.click(within(form).getAllByTestId("order-plus")[0]);
    await waitFor(() => expect(screen.getByTestId("order-edit-total").textContent).toMatch(/\b80\b/));
  });

  it("sends the lines that stay, without the one taken off", async () => {
    api.put.mockResolvedValue({ data: order({ items: [line("a", "חלה", { qty: 2 })], estimated_total_agorot: 4000 }) });
    show();
    const form = openForm();
    fireEvent.click(within(form).getAllByTestId("order-minus")[1]);
    fireEvent.click(screen.getByTestId("order-edit-save"));
    await screen.findByTestId("order-edit-result");
    expect(api.put).toHaveBeenCalledWith("/producers/me/product-orders/o-1/lines", { seen: [{ line_id: "a", qty: 2 }, { line_id: "b", qty: 1 }], keep: [{ line_id: "a", qty: 2 }], items: [], free_items: [] });
  });

  it("with everything taken off, it cannot be saved and says why", () => {
    show({ items: [line("a", "חלה")] });
    fireEvent.click(within(openForm()).getByTestId("order-minus"));
    expect(screen.getByTestId("order-edit-save").disabled).toBe(true);
    expect(screen.getByText(E.emptied)).toBeTruthy();
  });

  it("closing keeps the change, and a saved one is not brought back", async () => {
    show();
    fireEvent.click(within(openForm()).getAllByTestId("order-plus")[0]);
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("order-edit-dialog")).toBeNull());
    openForm();
    expect(screen.getByTestId("order-edit-total").textContent).toContain("80");
    api.put.mockResolvedValue({ data: order() });
    fireEvent.click(screen.getByTestId("order-edit-save"));
    await waitFor(() => expect(screen.queryByTestId("order-edit-dialog")).toBeNull());
    openForm();
    expect(screen.getByTestId("order-edit-total").textContent).toContain("60");
  });

  it("an estimate with a final price asks for the new one: empty is refused, a sum is sent", async () => {
    show({ final_total_agorot: 6000, items: [line("a", "גבינה", { qty: 2, price_is_estimate: true }), line("b", "עוגה")] });
    api.put.mockResolvedValue({ data: order() });
    fireEvent.click(within(openForm()).getAllByTestId("order-plus")[0]);
    fireEvent.click(screen.getByTestId("order-edit-save"));
    expect(await screen.findByText(he.dashboard.producer.orders.actions.price_needed)).toBeTruthy();
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("order-edit-price"), { target: { value: "85" } });
    fireEvent.click(screen.getByTestId("order-edit-save"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1].final_total_agorot).toBe(8500);
  });

  it("a hand-written name that is on the menu is added from it: to a line of the order, or as a new one", async () => {
    loadMenuForOwner.mockResolvedValue({ products: [product("c", "לחם")] });
    api.put.mockResolvedValue({ data: order() });
    show();
    const form = openForm();
    await within(form).findByTestId("order-edit-add");
    for (const name of ["לחם", "חלה"]) {
      fireEvent.click(screen.getByTestId("order-edit-free"));
      fireEvent.change(screen.getByTestId("free-line-name"), { target: { value: name } });
      fireEvent.click(screen.getByTestId("free-line-from-menu"));
    }
    fireEvent.click(screen.getByTestId("order-edit-save"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const body = api.put.mock.calls[0][1];
    expect(body.keep).toEqual([{ line_id: "a", qty: 3 }, { line_id: "b", qty: 1 }]);
    expect(body.items).toHaveLength(1);
    expect(body.free_items).toEqual([]);
  });

  it("adds a product of the menu, and it leaves the list", async () => {
    loadMenuForOwner.mockResolvedValue({ products: [product("c", "לחם"), product("d", "עוגיות")] });
    api.put.mockResolvedValue({ data: order() });
    show();
    openForm();
    fireEvent.change(await screen.findByTestId("order-edit-add"), { target: { value: "p-c" } });
    expect(within(screen.getByTestId("order-edit-add")).queryByText(/לחם/)).toBeNull();
    fireEvent.click(screen.getByTestId("order-edit-save"));
    await waitFor(() => expect(api.put.mock.calls[0][1].items).toEqual([{ product_id: "p-c", qty: 1 }]));
  });

  it("a menu with nothing to add, or one that failed, leaves only the hand-written line", async () => {
    loadMenuForOwner.mockRejectedValue(new Error("x"));
    show();
    openForm();
    await waitFor(() => expect(loadMenuForOwner).toHaveBeenCalled());
    expect(screen.queryByTestId("order-edit-add")).toBeNull();
    expect(screen.getByTestId("order-edit-free")).toBeTruthy();
  });

  it("a refusal stays in the form, in the server's words", async () => {
    api.put.mockRejectedValue({ response: { data: { detail: "סירוב מהשרת" } } });
    show();
    fireEvent.click(within(openForm()).getAllByTestId("order-plus")[0]);
    fireEvent.click(screen.getByTestId("order-edit-save"));
    expect(await screen.findByText("סירוב מהשרת")).toBeTruthy();
    expect(screen.getByTestId("order-edit-dialog")).toBeTruthy();
  });
});

describe("after the save", () => {
  const save = async (before, after) => {
    api.put.mockResolvedValue({ data: order(after) });
    show(before);
    fireEvent.click(within(openForm()).getAllByTestId("order-plus")[0]);
    fireEvent.click(screen.getByTestId("order-edit-save"));
    return screen.findByTestId("order-edit-result");
  };

  it("says both sums and offers the message, until it is closed", async () => {
    const result = await save({}, { estimated_total_agorot: 8000 });
    expect(result.textContent).toContain("80");
    expect(result.textContent).toContain("60");
    expect(within(result).getByTestId("order-edit-tell-whatsapp")).toBeTruthy();
    fireEvent.click(screen.getByTestId("order-edit-result-close"));
    expect(screen.queryByTestId("order-edit-result")).toBeNull();
  });

  it("says before the save that the site tells nobody", () => {
    show({ source: "site" });
    expect(openForm().textContent).toContain(E.no_message);
  });

  describe("with the messages on (MEH-4467)", () => {
    orderMessagesOn();

    it("an order from the site: the site tells the customer, and there is nothing to send", async () => {
      const result = await save({ source: "site" }, { source: "site", estimated_total_agorot: 8000 });
      expect(result.textContent).toContain(he.dashboard.producer.orders.site_tells);
      expect(within(result).queryByTestId("order-edit-tell-whatsapp")).toBeNull();
    });

    it("an order she added: the message is hers to send", async () => {
      const result = await save({ source: "owner" }, { source: "owner", estimated_total_agorot: 8000 });
      expect(within(result).getByTestId("order-edit-tell-whatsapp")).toBeTruthy();
    });

    it.each([["site", "will_tell"], ["owner", "no_message_own"]])("before the save, an order of the %s: %s", (source, key) => {
      show({ source });
      expect(openForm().textContent).toContain(E[key]);
    });
  });

  it("with no phone there is nobody to write to", async () => {
    const result = await save({ customer_phone: null }, { customer_phone: null, estimated_total_agorot: 8000 });
    expect(within(result).queryByTestId("order-edit-tell-whatsapp")).toBeNull();
    expect(result.textContent).toContain(E.tell_no_phone);
  });

  it("says when the paid mark came off", async () => {
    const result = await save({ paid_at: START }, { estimated_total_agorot: 8000 });
    expect(result.textContent).toContain(E.unpaid_again);
  });
});

describe("the rules", () => {
  it("leaves out what the server would refuse", () => {
    const menu = [
      product("a", "כבר בהזמנה"), product("s", "אזל", { in_stock: false }), product("w", "יין", { contains_alcohol: true }),
      product("m", "חובה לבחור", { option_groups: [{ min_select: 1 }] }),
      product("v", "עוגה", { variants: [{ id: "v1", name: "קטנה", in_stock: true, price_agorot: 900 }, { id: "v2", name: "גדולה", in_stock: false, price_agorot: 1900 }] }),
    ];
    expect(addableLines(menu, order(), []).map((l) => [l.name, l.priceAgorot])).toEqual([["עוגה · קטנה", 900]]);
    expect(addableLines([product("x", "לחם")], order({ fulfilment: "shipping" }), [])).toEqual([]);
  });

  it("a weighed product stays an estimate in each of its sizes", () => {
    const size = (id, over) => ({ id, name: id, in_stock: true, price_agorot: 9000, price_is_estimate: true, ...over });
    const cheese = product("c", "גבינה", { price_is_estimate: true, variants: [size("big"), size("jar", { price_is_estimate: false })] });
    const [big, jar] = addableLines([cheese], order(), []);
    const priced = order({ final_total_agorot: 6000 });
    expect(needsFinalPrice(priced, { ...startDraft(priced), added: [big] })).toBe(true);
    expect(needsFinalPrice(priced, { ...startDraft(priced), added: [jar] })).toBe(false);
  });

  it("counts «3 ב-100» again for a product whose quantity moved, and leaves the rest", () => {
    const bread = product("bread", "לחם", { price_min_agorot: 2800, price_max_agorot: 2800, multi_buy: { qty: 3, price_agorot: 7000 } });
    const sold = line("a", "לחם", { product_id: "p-bread", qty: 3, unit_price_agorot: 2800, discount_agorot: 1400 });
    const three = order({ items: [sold] });
    const to = (qty) => changeAgorot(three, { ...startDraft(three), qtys: { a: qty } }, [bread]);
    expect([2, 3, 4, 6].map(to)).toEqual([5600 - 7000, 0, 2800, 7000]);
    // The deal ended since: the bread she did not touch keeps what it saved.
    const other = { key: "c", productId: "c", variantId: null, name: "עוגה", priceAgorot: 9000, estimate: false, qty: 1 };
    expect(changeAgorot(three, { ...startDraft(three), added: [other] }, [{ ...bread, multi_buy: null }])).toBe(9000);
  });

  it("counts a percent from a quantity over all the sizes, each at its own price", () => {
    const size = (id, price_agorot) => ({ id, name: id, in_stock: true, price_agorot });
    const bread = product("bread", "לחם", { variants: [size("big", 3000), size("small", 1000)], qty_discounts: [{ min_qty: 3, percent: 10 }] });
    const sold = line("a", "לחם", { product_id: "p-bread", variant_id: "big", qty: 2, unit_price_agorot: 3000 });
    const two = order({ items: [sold] });
    const small = { key: "s", productId: "p-bread", variantId: "small", name: "לחם", priceAgorot: 1000, estimate: false, qty: 1 };
    // 2 × 30 + 1 × 10 = 70 ₪, less 10% of it.
    expect(changeAgorot(two, { ...startDraft(two), added: [small] }, [bread])).toBe(1000 - 700);
    expect(changeAgorot(two, { ...startDraft(two), qtys: { a: 1 } }, [bread])).toBe(-3000);
  });

  it("gives no deal on top of the lower price a line was sold at", () => {
    const sold = line("a", "לחם", { product_id: "p-bread", qty: 2, unit_price_agorot: 2000 });
    const two = order({ items: [sold] });
    const price = { price_min_agorot: 2800, price_max_agorot: 2800 };
    const three = (deal, over = {}) => changeAgorot(two, { ...startDraft(two), qtys: { a: 3 }, ...over }, [product("bread", "לחם", { ...price, ...deal })]);
    const set = { multi_buy: { qty: 3, price_agorot: 7000 } };
    expect(three(set)).toBe(2000);
    expect(three({ qty_discounts: [{ min_qty: 3, percent: 10 }] })).toBe(2000);
    // Three more at today's price are a set of their own.
    const more = { key: "s", productId: "p-bread", variantId: null, name: "לחם", priceAgorot: 2800, estimate: false, qty: 3 };
    expect(three(set, { qtys: { a: 2 }, added: [more] })).toBe(7000);
  });

  it("an order that grows to the free-delivery sum stops paying for it; one that shrinks keeps its fee", () => {
    const sent = order({ fulfilment: "delivery", delivery_fee_agorot: 3000 }); // 2 + 1 at 20
    const at = (/** @type {number} */ qty, /** @type {number | null} */ free) => totalAfter(sent, { ...startDraft(sent), qtys: { a: qty, b: 1 } }, [], free);
    expect(at(3, 8000)).toBe(8000);
    expect(at(3, 8001)).toBe(11_000);
    expect(at(3, null)).toBe(11_000);
    expect(at(2, 100)).toBe(9000);
    expect(at(1, 100)).toBe(7000);
  });

  it("asks for a final price only when one was set and an estimate changed", () => {
    const weighed = order({ items: [line("a", "גבינה", { price_is_estimate: true })], final_total_agorot: 1800 });
    const more = { ...startDraft(weighed), qtys: { a: 2 } };
    expect(needsFinalPrice(weighed, more)).toBe(true);
    expect(needsFinalPrice(weighed, startDraft(weighed))).toBe(false);
    expect(needsFinalPrice({ ...weighed, final_total_agorot: null }, more)).toBe(false);
    expect(changeAgorot(weighed, more)).toBe(2000);
  });
});
