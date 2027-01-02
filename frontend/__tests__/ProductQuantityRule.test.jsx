/**
 * A product's minimum and step (27/12/2026): the amounts − n + moves by, the
 * line under the product, what a cart says when the amount cannot be sent,
 * and the owner's two fields. States: no rule / minimum / step / both, one
 * line / the product's lines together, buyer / the business itself.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { readFileSync } from "node:fs";
import path from "node:path";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import OrderProductsCard from "@/components/dashboard/orders/OrderProductsCard";
import OrderSheetLines from "@/components/public/OrderSheetLines";
import OrderStepper from "@/components/public/OrderStepper";
import ProductWeekdaysLine from "@/components/public/ProductWeekdaysLine";
import ProductVariantsBlock from "@/components/public/ProductVariantsBlock";
import RowOrderControl from "@/components/public/RowOrderControl";
import api from "@/lib/api";
import { nextDown, nextUp, quantityMiss, quantityRule, stepperRule } from "@/lib/order-quantity";
import { PreviewModeProvider } from "@/lib/preview-mode";
import { lineKey } from "@/lib/product-variants";

const ID = "11111111-1111-4111-8111-111111111111";
const V1 = "33333333-3333-4333-8333-333333333333";
const V2 = "44444444-4444-4444-8444-444444444444";
const wrap = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);
const cookie = (more = {}) => ({
  id: ID, name: "עוגייה", in_stock: true, price_unit: "unit", price_min_agorot: 500, price_max_agorot: 500,
  price_is_estimate: false, contains_alcohol: false, image_url: null, variants: [], option_groups: [], ...more,
});
const flavours = [V1, V2].map((id, n) => ({ id, name: n ? "פרג" : "שומשום", price_agorot: 500, price_is_estimate: false, in_stock: true }));

describe("the amounts one order may take", () => {
  it.each([
    [{}, [1, 2, 3], [2, 1, 0]],
    [{ min_order_qty: 6 }, [6, 7, 8], [7, 6, 0]],
    [{ order_qty_step: 6 }, [6, 12, 18], [12, 6, 0]],
    [{ min_order_qty: 12, order_qty_step: 6 }, [12, 18, 24], [18, 12, 0]],
  ])("%o", (fields, ups, downs) => {
    const rule = quantityRule(fields);
    let qty = 0;
    expect(ups.map(() => (qty = nextUp(qty, rule)))).toEqual(ups);
    expect(downs.map(() => (qty = nextDown(qty, rule)))).toEqual(downs);
  });

  it("an amount saved before the rule goes to the nearest one that fits", () => {
    const rule = quantityRule({ min_order_qty: 6, order_qty_step: 6 });
    expect([nextUp(4, rule), nextDown(4, rule), nextUp(8, rule), nextDown(8, rule)]).toEqual([6, 0, 12, 6]);
  });

  it("counts the lines of one product together, and names the last", () => {
    const byId = new Map([[ID, cookie({ min_order_qty: 6, variants: flavours })]]);
    const picks = { [`${ID}~${V1}`]: 3, [`${ID}~${V2}`]: 2 };
    expect(quantityMiss(picks, byId)).toMatchObject({ qty: 5, lastKey: `${ID}~${V2}` });
    expect(quantityMiss({ ...picks, [`${ID}~${V2}`]: 3 }, byId)).toBeNull();
    expect(quantityMiss({}, byId)).toBeNull();
    // Each flavour moves by one: together they reach the six.
    expect(stepperRule(byId.get(ID))).toEqual({ least: 1, step: 1 });
  });
});

describe("the buyer's buttons", () => {
  const stepper = (qty, more = {}) => {
    const onChange = vi.fn();
    wrap(<OrderStepper product={{ id: ID, name: "עוגייה", in_stock: true, ...more }} qty={qty} onChange={onChange} rule={{ least: 12, step: 6 }} />);
    return onChange;
  };

  it("«הוספה» adds the least, + adds a step, − at the least takes it out", () => {
    const add = stepper(0);
    fireEvent.click(screen.getByTestId("order-add"));
    expect(add).toHaveBeenCalledWith(ID, 12);
    document.body.innerHTML = "";
    const move = stepper(12);
    fireEvent.click(screen.getByRole("button", { name: "להוסיף 6: עוגייה" }));
    fireEvent.click(screen.getByRole("button", { name: "הסרה מהעגלה: עוגייה" }));
    expect(move.mock.calls).toEqual([[ID, 18], [ID, 0]]);
  });

  it("with fewer left than the least it reads as sold out", () => {
    stepper(0, { left: 11 });
    expect(screen.getByTestId("order-sold-out").textContent).toBe("אזל לימים הקרובים");
  });

  it("a product chosen in its sheet reads as sold out too, until some is picked", () => {
    const sized = cookie({ min_order_qty: 6, left: 5, variants: [{ id: "a", name: "קטן", price_agorot: 500, in_stock: true }, { id: "b", name: "גדול", price_agorot: 900, in_stock: true }] });
    const row = (picks) => wrap(<RowOrderControl orderable={sized} picks={picks} onChange={vi.fn()} onChoose={vi.fn()} />);
    row({});
    expect(screen.getByTestId("order-sold-out").textContent).toBe("אזל לימים הקרובים");
    expect(screen.queryByTestId("order-choose")).toBeNull();
    document.body.innerHTML = "";
    row({ [lineKey(ID, "a")]: 2 });
    expect(screen.getByTestId("order-choose")).toBeTruthy();
    // The same in the product's own sheet.
    document.body.innerHTML = "";
    const sheet = (picks) => wrap(<ProductVariantsBlock product={sized} orderable={sized} picks={picks} onChange={vi.fn()} />);
    sheet({});
    expect(screen.queryByTestId("order-add")).toBeNull();
    document.body.innerHTML = "";
    sheet({ [lineKey(ID, "a")]: 2 });
    expect(screen.getByTestId("order-add")).toBeTruthy();
  });

  it("a + that has no room for a whole step says how many are left", () => {
    stepper(12, { left: 16 });
    expect(screen.getByTestId("order-plus").disabled).toBe(true);
    expect(screen.getByTestId("order-left").textContent).toBe("נשארו 16");
  });

  it("the business adding an order moves by one", () => {
    const onChange = vi.fn();
    wrap(<PreviewModeProvider manualOrder><RowOrderControl orderable={cookie({ min_order_qty: 12 })} picks={{}} onChange={onChange} onChoose={vi.fn()} /></PreviewModeProvider>);
    fireEvent.click(screen.getByTestId("order-add"));
    expect(onChange).toHaveBeenCalledWith(ID, 1);
  });
});

describe("the words", () => {
  it.each([
    [{}, null],
    [{ min_order_qty: 6 }, "מזמינים לפחות 6"],
    [{ order_qty_step: 6 }, "מזמינים בכפולות של 6"],
    [{ min_order_qty: 12, order_qty_step: 6 }, "מזמינים לפחות 12, בכפולות של 6"],
    [{ min_order_qty: 3, price_unit: "100g" }, "מזמינים לפחות 300 גרם"],
    [{ min_order_qty: 2, price_unit: "kg" }, "מזמינים לפחות 2 ק״ג"],
  ])("under the product: %o", (fields, text) => {
    wrap(<ProductWeekdaysLine product={cookie(fields)} />);
    expect(screen.queryByTestId("product-weekdays-line")?.textContent ?? null).toBe(text);
  });

  it.each([
    [4, "את \"עוגייה\" מזמינים לפחות 12, ובהזמנה יש 4"],
    [15, "את \"עוגייה\" מזמינים בכפולות של 6, ובהזמנה יש 15"],
    [18, null],
  ])("on the cart line with %i", (qty, text) => {
    const byId = new Map([[ID, cookie({ min_order_qty: 12, order_qty_step: 6 })]]);
    wrap(<OrderSheetLines picks={{ [ID]: qty }} byId={byId} onChange={vi.fn()} />);
    expect(screen.queryByTestId("order-quantity-miss")?.textContent ?? null).toBe(text);
  });
});

describe("the owner's fields", () => {
  beforeEach(() => vi.clearAllMocks());
  const row = { id: ID, name: "עוגייה", is_orderable: true, in_stock: true, price_unit: "unit", contains_alcohol: false, daily_limit: null, lead_days: null, min_order_qty: null, order_qty_step: 6, ships: false, variants: [], has_price: true, restock_waiting: 0 };

  it("saves the least, refuses 1, and shows both on the closed row", async () => {
    api.get.mockResolvedValue({ data: { products: [row] } });
    api.put.mockImplementation(async (_url, body) => ({ data: { ...row, ...body } }));
    wrap(<OrderProductsCard />);
    const field = await screen.findByLabelText("כמה לפחות בהזמנה אחת");
    expect(field.getAttribute("placeholder")).toBe("בלי מינימום");
    fireEvent.change(field, { target: { value: "1" } });
    fireEvent.blur(field);
    expect(api.put).not.toHaveBeenCalled();
    expect(screen.getByText("מספר שלם בין 2 ל-99. אפשר להשאיר ריק.")).toBeTruthy();
    fireEvent.change(field, { target: { value: "12" } });
    fireEvent.blur(field);
    await waitFor(() => expect(api.put.mock.calls[0][1]).toMatchObject({ min_order_qty: 12 }));
    expect(api.put.mock.calls[0][1]).not.toHaveProperty("order_qty_step");
    await waitFor(() => expect(screen.getByTestId("order-product-summary").textContent).toBe("לפחות 12 בהזמנה · בכפולות של 6"));
  });
});

it("the server says the same sentence as the page", () => {
  const source = readFileSync(path.resolve(__dirname, "../../backend/app/services/product_daily_stock.py"), "utf8");
  for (const code of ["order_below_product_min", "order_off_product_step", "product_min_not_in_steps", "product_min_above_daily"]) {
    const text = he.error.api[code];
    expect(source).toContain(text.includes('"') ? `'${text}'` : `"${text}"`);
  }
});
