// MEH-4821: «הוכן» on a row of «מה להכין». Cells: not marked / marked / more
// ordered after the mark (counted and by weight); order lines, a group buy and
// a bag; saved / refused; 0 and many marked in the head; a server without it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const showErrorToast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/errors", async (real) => ({ ...(await real()), showErrorToast }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => ({ user: { role: "producer" } }) }));

import OrderPrepList from "@/components/dashboard/orders/OrderPrepList";
import api from "@/lib/api";

const DAY = "2027-03-12";
const id = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const key = (n) => String(n).repeat(64);
const line = (n, over = {}) => ({ product_id: id(n), variant_id: null, name: `מוצר ${n}`, variant_name: null, confirmed: 3, waiting: 1, limit: null, product_limit: null, key: key(n), done: 0, ...over });
const ORDERS = [];
function show(day) {
  const initial = { orders: ORDERS, days: [{ day: DAY, lines: [], group_buys: [], bags: [], ...day }] };
  render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem"><OrderPrepList orders={ORDERS} initial={initial} /></NextIntlClientProvider>);
}
const circles = () => screen.getAllByTestId("orders-prep-done");

beforeEach(() => {
  api.put.mockReset().mockResolvedValue({});
  showErrorToast.mockReset();
});

describe("«הוכן» in «מה להכין»", () => {
  it("a tap marks all the row shows, another takes it off; the head counts", async () => {
    show({ lines: [line(1), line(2)] });
    expect(screen.queryByTestId("orders-prep-progress")).toBeNull();
    fireEvent.click(circles()[0]);
    expect(circles()[0]).toHaveAttribute("aria-pressed", "true");
    expect(circles()[0]).toHaveAccessibleName("לסמן שהוכן: מוצר 1");
    expect(screen.getByTestId("orders-prep-progress")).toHaveTextContent("הוכנו 1 מתוך 2");
    expect(api.put).toHaveBeenLastCalledWith("/producers/me/orders/prep/done", { day: DAY, key: key(1), qty: 4 });
    fireEvent.click(circles()[0]);
    expect(api.put).toHaveBeenLastCalledWith("/producers/me/orders/prep/done", { day: DAY, key: key(1), qty: 0 });
    expect(circles()[0]).toHaveAttribute("aria-pressed", "false");
  });

  it("an order after the mark opens the row again and says how many were added", () => {
    show({ lines: [line(1, { done: 2 }), line(2, { done: 3 }), line(3, { done: 2, price_unit: "kg" })] });
    expect(circles().map((c) => c.getAttribute("aria-pressed"))).toEqual(["false", "false", "false"]);
    expect(screen.getAllByTestId("orders-prep-added").map((n) => n.textContent)).toEqual(["הוכנו 2, נוספו 2 בהזמנה חדשה", "הוכנו 3, נוסף אחד בהזמנה חדשה", "נוספה כמות בהזמנה חדשה"]);
  });

  it("a mark that was not saved goes back and says so", async () => {
    api.put.mockRejectedValue(new Error("offline"));
    show({ lines: [line(1)] });
    fireEvent.click(circles()[0]);
    await waitFor(() => expect(circles()[0]).toHaveAttribute("aria-pressed", "false"));
    expect(showErrorToast).toHaveBeenCalledTimes(1);
  });

  it("a group buy and a surprise bag are marked by their own count", () => {
    show({
      group_buys: [{ id: id(4), title: "קמח", product_name: "קמח", units: 10, funded: true, key: key(4), done: 0 }],
      bags: [{ id: id(5), item_name: null, qty_total: 6, reserved: 3, pickup_start: `${DAY}T16:00:00Z`, pickup_end: `${DAY}T18:00:00Z`, key: key(5), done: 0 }],
    });
    circles().forEach((c) => fireEvent.click(c));
    expect(api.put.mock.calls.map(([, body]) => body.qty).sort()).toEqual([10, 3]);
  });

  it("a server that has no marks yet shows no circle", () => {
    show({ lines: [line(1, { key: "", done: 0 })] });
    expect(screen.queryByTestId("orders-prep-done")).toBeNull();
  });
});
