/**
 * MEH-4821 (Sapir 01/01/2027): one order has one sum on every screen that says it.
 *
 * The cases are tests/fixtures/whole_order_cases.json. tests/test_one_order_everywhere.py
 * sends the same orders to the server and asks its emails, lists and AI apps.
 * Here the site gets what the server sends and is asked the same question.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { shekelsText } from "@/lib/product-orders";
import { wholeOrderCases } from "./helpers/shared-cases";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => null, useAuth: () => ({ user: null }) }));

import { OrderStatusView } from "@/app/[locale]/order/[id]/OrderStatusClient";
import OrderCard from "@/components/dashboard/orders/OrderCard";
import OrderDayRow from "@/components/dashboard/orders/OrderDayRow";
import OrderPayments from "@/components/dashboard/orders/OrderPayments";
import OrdersBulkSelect from "@/components/dashboard/orders/OrdersBulkSelect";
import { OrderTotals } from "@/components/public/OrderSheetSummary";

const DEPOSIT = 1000;
const noop = () => {};

const order = (row, over = {}) => ({
  id: "0a000000-0000-4000-8000-00000000000a",
  producer_id: "7e57a6f0-0000-4000-8000-000000000007",
  producer_name: "המאפייה של רותי",
  status: "confirmed",
  fulfilment: row.delivery ? "delivery" : "pickup",
  slot_start: "2099-11-20T07:00:00Z",
  slot_end: "2099-11-20T08:00:00Z",
  items: [{ name: "חלה", qty: row.qty, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
  estimated_total_agorot: row.goods,
  final_total_agorot: null,
  delivery_fee_agorot: row.fee,
  customer_name: "דנה",
  customer_phone: "972501234567",
  created_at: "2099-11-18T10:00:00Z",
  paid_at: null,
  owed: true,
  payments: [],
  paid_agorot: 0,
  left_to_pay_agorot: row.goods + row.fee,
  ...over,
});
const paidPart = (row) => ({
  payments: [{ id: "0b000000-0000-4000-8000-000000000001", amount_agorot: DEPOSIT, method: "bit", paid_on: "2099-11-19" }],
  paid_agorot: DEPOSIT,
  left_to_pay_agorot: row.goods + row.fee - DEPOSIT,
});

/** Every sum the screen shows, in the site's own writing. */
let shown = null;
function sumsOn(ui, then = noop) {
  shown?.unmount();
  shown = render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );
  then();
  return shown.container.textContent.split("₪").slice(0, -1).map((before) => before.trimEnd().split(/[^\d,.]/).pop()).filter(Boolean);
}

// The waiting orders: the one list that lets a delivery be picked with others.
const bulk = (one) => {
  const two = ["a", "b"].map((end) => ({ ...one, status: "pending", id: `0a000000-0000-4000-8000-00000000000${end}` }));
  return [
    <OrdersBulkSelect key="bulk" list="waiting" orders={two} onChanged={noop}><p /></OrdersBulkSelect>,
    () => fireEvent.click(screen.getByTestId("orders-bulk-mode")),
  ];
};

const TOTAL = {
  "the order page": (o) => [<OrderStatusView key="page" order={o} onChange={noop} refOf={() => ({ order_id: o.id })} />],
  "the business's card": (o) => [<OrderCard key="card" order={o} onChanged={noop} />],
  "the day sheet": (o) => [<OrderDayRow key="row" order={o} />],
  "choosing several orders": bulk,
};

describe.each(wholeOrderCases.filter((row) => !row.refused))("$name", (row) => {
  const total = row.goods + row.fee;

  it("the cart says the products, the delivery and their sum", () => {
    const quote = { subtotal_agorot: row.goods, delivery_fee_agorot: row.fee, total_agorot: total, has_estimate: false };
    const sums = sumsOn(<OrderTotals quote={quote} delivery={Boolean(row.delivery)} />);
    expect(screen.getByTestId("order-sheet-total").textContent).toContain(shekelsText(total));
    expect(sums).toContain(shekelsText(row.goods));
  });

  it.each(Object.entries(TOTAL))("%s says the sum with the delivery", (_place, show) => {
    expect(sumsOn(...show(order(row)))).toContain(shekelsText(total));
  });

  it("a price the business changed is said with the delivery too", () => {
    const changed = order(row, { final_total_agorot: row.goods + 700, left_to_pay_agorot: total + 700 });
    for (const show of Object.values(TOTAL)) {
      expect(sumsOn(...show(changed))).toContain(shekelsText(total + 700));
    }
  });

  it("after a deposit, the buyer's page and the business's screens say what is left", () => {
    const part = order(row, paidPart(row));
    const left = shekelsText(total - DEPOSIT);
    expect(sumsOn(<OrderPayments order={part} onChanged={noop} />)).toEqual(expect.arrayContaining([left, shekelsText(total)]));
    expect(sumsOn(<OrderDayRow order={part} />)).toContain(left);
    expect(sumsOn(...bulk(part))).toContain(left);
    expect(sumsOn(...TOTAL["the business's card"](part))).toContain(left);
    expect(sumsOn(...TOTAL["the order page"](part))).toContain(left);
    expect(screen.getByTestId("order-total").textContent.replaceAll("\u00a0", " ")).toBe(
      `סה״כ: ${shekelsText(total)} ₪לתשלום לבית העסק: ${left} ₪`,
    );
  });

  it("once the business marked it paid, the order page asks for nothing", () => {
    sumsOn(...TOTAL["the order page"](order(row, { left_to_pay_agorot: 0 })));
    expect(screen.getByTestId("order-total").textContent).not.toContain("לתשלום");
  });
});

it("a custom request with no price says no sum, on the buyer's page and the business's card", () => {
  const asked = { items: [], is_custom: true, unpriced: true, guests: 20, status: "pending", estimated_total_agorot: 0, delivery_fee_agorot: 0, left_to_pay_agorot: null };
  const row = { goods: 0, fee: 0, qty: 0 };
  expect(sumsOn(...TOTAL["the order page"](order(row, asked)))).toEqual([]);
  expect(sumsOn(...TOTAL["the business's card"](order(row, asked)))).toEqual([]);
});
