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
    owed: true,
    ...over,
  };
}

const answer = (orders) => api.get.mockResolvedValue({ data: { orders, total: orders.length } });

async function openCalendar() {
  wrap(<OrdersViewSwitch orders={[]} onChanged={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: T.mode_date }));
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
    fireEvent.click(screen.getByRole("button", { name: T.mode_date }));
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
      order({ slot_start: "2026-12-09T15:00:00Z", status: "ready", paid_at: "2026-12-08T10:00:00Z", owed: false }),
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

  it("an order whose customer asks to move it says so in its row (MEH-4467)", async () => {
    const change_request = { asked_at: "2026-12-08T10:00:00Z", slot_start: null, slot_end: null, address: "הרצל 5" };
    answer([order({ change_request }), order({ slot_start: "2026-12-11T09:00:00Z" })]);
    await openCalendar();
    const [asked, plain] = await screen.findAllByTestId("calendar-day");
    const mark = he.dashboard.producer.orders.change_request.mark;
    expect(within(asked).getByText(mark)).toBeInTheDocument();
    expect(within(plain).queryByText(mark)).toBeNull();
  });

  it("a day from today on links to its day sheet; a past day does not", async () => {
    answer([order({ slot_start: "2026-12-07T08:00:00Z" }), order({ slot_start: "2026-12-10T08:00:00Z" })]);
    await openCalendar();
    const [past, coming] = await screen.findAllByTestId("calendar-day");
    expect(within(past).queryByTestId("calendar-day-sheet-link")).toBeNull();
    expect(within(coming).getByTestId("calendar-day-sheet-link").getAttribute("href")).toContain("/producer/dashboard/orders/day?d=2026-12-10");
  });

  it("a parcel's row shows no hour: its slot is the whole working day (MEH-4293)", async () => {
    answer([order({ fulfilment: "shipping" })]);
    await openCalendar();
    expect((await screen.findByTestId("calendar-order-row")).textContent).not.toMatch(/\d\d:\d\d/);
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

  it("an order answered in «מחכות לטיפול» above the view reads as answered here too", async () => {
    const waiting = order({ status: "pending", customer_name: "דנה" });
    answer([waiting]);
    const view = (now) => (
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrdersViewSwitch orders={[now]} onChanged={() => {}} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(view(waiting));
    fireEvent.click(screen.getByRole("button", { name: T.mode_date }));
    fireEvent.click(await screen.findByTestId("calendar-order-row"));
    expect(screen.getByTestId("order-action-confirm")).toBeInTheDocument();
    rerender(view({ ...waiting, status: "confirmed" }));
    expect(screen.queryByTestId("order-action-confirm")).toBeNull();
    expect(screen.getByTestId("order-status")).toHaveTextContent("מאושרת");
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

  it("an order changed in the calendar is handed to the page, so the status lists see it", async () => {
    const mine = order();
    answer([mine]);
    api.post.mockResolvedValue({ data: { ...mine, paid_at: "2026-12-09T10:00:00Z", owed: false } });
    const onChanged = vi.fn();
    wrap(<OrdersViewSwitch orders={[mine]} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole("button", { name: T.mode_date }));
    fireEvent.click(await screen.findByTestId("calendar-order-row"));
    fireEvent.click(screen.getByTestId("order-paid-mark"));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ id: mine.id, owed: false })));
    expect(await screen.findByTestId("calendar-stat-to-collect")).toHaveTextContent("0");
  });

  it("past the open board's 500 cap: every page is read, and the totals count them all", async () => {
    const many = Array.from({ length: 600 }, () => order());
    api.get.mockImplementation((_url, { params }) =>
      Promise.resolve({ data: { orders: many.slice(params.offset, params.offset + params.limit), total: many.length } }),
    );
    await openCalendar();
    await waitFor(() => expect(screen.getByTestId("calendar-stat-count")).toHaveTextContent("600"));
    expect(api.get).toHaveBeenCalledTimes(12);
  });

  it("an older range that answers late does not replace the newer one", async () => {
    let late;
    api.get
      .mockReturnValueOnce(new Promise((resolve) => (late = resolve)))
      .mockResolvedValue({ data: { orders: [], total: 0 } });
    await openCalendar();
    fireEvent.click(screen.getByRole("button", { name: T.next }));
    await screen.findByTestId("calendar-empty");
    late({ data: { orders: [order()], total: 1 } });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId("calendar-day")).toBeNull();
    expect(screen.getByTestId("calendar-empty")).toBeInTheDocument();
  });

  it("a failed load says so and tries again", async () => {
    api.get.mockRejectedValueOnce(new Error("down"));
    answer([]);
    await openCalendar();
    fireEvent.click(await screen.findByRole("button", { name: he.dashboard.producer.orders.retry }));
    expect(await screen.findByTestId("calendar-empty")).toBeInTheDocument();
  });
});
