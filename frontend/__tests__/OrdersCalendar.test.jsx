/**
 * The owner orders calendar (Refs MEH-3962): «לפי מצב» / «לפי תאריך», the
 * day / week / month range it asks for, the three numbers, the day headings,
 * and a row that opens its card. Cells: 0 orders (per view) · 1 day · many
 * days × row closed / open. Real he.json, clock frozen on Wed 9/12/2026.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));

import api from "@/lib/api";
import OrdersViewSwitch from "@/components/dashboard/orders/OrdersViewSwitch";

const T = he.dashboard.producer.orders.calendar;

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );

let seq = 0;
function order(over = {}) {
  seq += 1;
  return {
    id: `0a000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    producer_id: "7e57a6f0-0000-4000-8000-000000000007",
    status: "confirmed",
    fulfilment: "pickup",
    slot_start: "2026-12-10T08:00:00Z",
    slot_end: "2026-12-10T09:00:00Z",
    items: [{ name: "עוגת גבינה", qty: 1, unit_price_agorot: 22000, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    estimated_total_agorot: 22000,
    final_total_agorot: null,
    delivery_fee_agorot: 0,
    delivery_city: null,
    customer_name: "שירן כהן",
    customer_phone: "972501234567",
    delivery_address: null,
    note: null,
    proposal: null,
    created_at: "2026-12-01T10:00:00Z",
    expires_at: null,
    age_declared: false,
    has_estimate: false,
    repeat: null,
    paid_at: null,
    ...over,
  };
}

const answer = (orders) => api.get.mockResolvedValue({ data: { orders, total: orders.length } });

async function openCalendar() {
  wrap(<OrdersViewSwitch orders={[]} onChanged={vi.fn()} />);
  fireEvent.click(screen.getByRole("radio", { name: T.mode_date }));
  await screen.findByTestId("orders-calendar");
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T10:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("orders by date", () => {
  it("opens on the status lists; the calendar asks for this week, Sunday to Saturday", async () => {
    answer([]);
    wrap(<OrdersViewSwitch orders={[]} onChanged={vi.fn()} />);
    expect(screen.queryByTestId("orders-calendar")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: T.mode_date }));
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    const params = api.get.mock.calls[0][1].params;
    expect([params.from, params.to]).toEqual(["2026-12-06", "2026-12-12"]);
  });

  it("no orders: three zeros and the week's empty line; month and day say theirs", async () => {
    answer([]);
    await openCalendar();
    expect(await screen.findByTestId("calendar-empty")).toHaveTextContent(T.empty_week);
    expect(screen.getByTestId("calendar-stat-count")).toHaveTextContent("0");
    fireEvent.click(screen.getByRole("radio", { name: he.dashboard.producer.orders.settings.horizon_30 }));
    expect(await screen.findByTestId("calendar-empty")).toHaveTextContent(T.empty_month);
    const params = api.get.mock.calls.at(-1)[1].params;
    expect([params.from, params.to]).toEqual(["2026-12-01", "2026-12-31"]);
    fireEvent.click(screen.getByRole("radio", { name: T.view_day }));
    expect(await screen.findByTestId("calendar-empty")).toHaveTextContent(T.empty_day);
  });

  it("one day, one order: the day's count and sum, paid line, and «נשאר לגבות»", async () => {
    answer([order()]);
    await openCalendar();
    const day = await screen.findByTestId("calendar-day");
    expect(day.dataset.day).toBe("2026-12-10");
    expect(within(day).getByTestId("calendar-day-total")).toHaveTextContent("הזמנה אחת · 220 ₪");
    expect(screen.getByTestId("calendar-stat-to-collect")).toHaveTextContent("220");
  });

  it("many days: in date order, today marked, a paid order not counted to collect", async () => {
    answer([
      order({ slot_start: "2026-12-11T09:00:00Z", estimated_total_agorot: 60000 }),
      order({ slot_start: "2026-12-09T15:00:00Z", status: "ready", paid_at: "2026-12-08T10:00:00Z" }),
      order({ slot_start: "2026-12-11T07:00:00Z" }),
    ]);
    await openCalendar();
    const days = await screen.findAllByTestId("calendar-day");
    expect(days.map((d) => d.dataset.day)).toEqual(["2026-12-09", "2026-12-11"]);
    expect(within(days[0]).getByRole("heading")).toHaveTextContent(he.dashboard.producer.orders.tabs.today);
    expect(within(days[1]).getByTestId("calendar-day-total")).toHaveTextContent("שתי הזמנות · 820 ₪");
    expect(screen.getByTestId("calendar-stat-count")).toHaveTextContent("3");
    expect(screen.getByTestId("calendar-stat-to-collect")).toHaveTextContent("820");
  });

  it("a row opens its full card and closes again", async () => {
    answer([order()]);
    await openCalendar();
    const row = await screen.findByTestId("calendar-order-row");
    expect(screen.queryByTestId("order-card")).toBeNull();
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("order-card")).toBeInTheDocument();
    fireEvent.click(row);
    expect(screen.queryByTestId("order-card")).toBeNull();
  });

  it("the arrows move a week, and «היום» comes back", async () => {
    answer([]);
    await openCalendar();
    await screen.findByTestId("calendar-empty");
    fireEvent.click(screen.getByRole("button", { name: T.next }));
    await waitFor(() => expect(api.get.mock.calls.at(-1)[1].params.from).toBe("2026-12-13"));
    fireEvent.click(screen.getByRole("button", { name: he.dashboard.producer.orders.tabs.today }));
    await waitFor(() => expect(api.get.mock.calls.at(-1)[1].params.from).toBe("2026-12-06"));
  });

  it("a failed load says so and tries again", async () => {
    api.get.mockRejectedValueOnce(new Error("down"));
    answer([]);
    await openCalendar();
    fireEvent.click(await screen.findByRole("button", { name: he.dashboard.producer.orders.retry }));
    expect(await screen.findByTestId("calendar-empty")).toBeInTheDocument();
  });
});
