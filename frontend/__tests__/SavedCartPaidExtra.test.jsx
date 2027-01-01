// MEH-4467: a paid add-on is no longer ticked in advance, but a cart saved
// before that (kept a week) may hold one, and nothing tells it from one the
// buyer picked. So it stays, and the order sheet shows it before anything is sent.
import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/i18n/navigation", async () => {
  const { default: Link } = await import("next/link");
  return { Link, useRouter: () => ({ push: vi.fn() }) };
});
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(() => new Promise(() => {})) } }));

import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { readSavedCart, saveCart } from "@/lib/order-cart-saved";
import { orderBody } from "@/lib/order-sheet";
import { lineKey } from "@/lib/product-variants";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const DISH = "2a000000-0000-4000-8000-00000000002a";
const OLIVES = "3a000000-0000-4000-8000-00000000003a";
const LINE = lineKey(DISH, null, [OLIVES]);
const olives = { id: OLIVES, name: "זיתים", price_agorot: 400, size_prices: {}, is_default: false, in_stock: true };
const MENU = {
  producer_id: PRODUCER,
  min_order_agorot: null,
  cancel_cutoff_hours: 12,
  lead_time_hours: 0,
  business_id_number: "512345679",
  products: [{
    id: DISH, name: "פיצה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800,
    price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false,
    option_groups: [{ id: "extras", name: "תוספות", min_select: 0, max_select: 3, max_per_option: 1, options: [olives] }],
  }],
  slots: [{ start: "2026-11-20T08:00:00Z", end: "2026-11-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true }],
};

beforeEach(() => {
  localStorage.clear();
  forgetOrderDrafts();
});

it("ticked for the buyer before the rule: the sheet names it, prices it, and lets it go", () => {
  saveCart(PRODUCER, { [LINE]: 1 });
  const onChange = vi.fn();
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={{ id: PRODUCER }} menu={MENU} picks={readSavedCart(PRODUCER)} onChange={onChange} onClose={vi.fn()} />
    </NextIntlClientProvider>,
  );
  const line = screen.getByTestId("order-sheet-line");
  expect(within(line).getByTestId("order-sheet-line-options")).toHaveTextContent("זיתים");
  expect(within(line).getByTestId("order-sheet-line-price")).toHaveTextContent("32");
  // The total from the server has not come yet, so there is no sending.
  expect(screen.getByTestId("order-sheet-send")).toBeDisabled();
  fireEvent.click(within(line).getByRole("button", { name: /(הפחתה|הסרה|להוריד|להסיר|פחות).*זיתים/ }));
  expect(onChange).toHaveBeenCalledWith(LINE, 0);
});

it("picked by the buyer: still in the cart and in the order", () => {
  saveCart(PRODUCER, { [LINE]: 2 });
  const picks = readSavedCart(PRODUCER);
  const body = orderBody({
    producerId: PRODUCER, picks, fulfilment: "pickup", slotStart: "s", name: "דנה", phone: "050",
    code: "", city: "", address: "", note: "", ageDeclared: false, key: "k",
  });
  expect(body.items).toEqual([{ product_id: DISH, qty: 2, option_ids: [OLIVES] }]);
});
