// @ts-check
// MEH-4467 (dashboard mobile redesign, screen 1): «מתי מוסרים הזמנות» was a
// list of form rows (day · kind · from · to · ×), five selects a row, so a
// five-day week was a wall of selects at 390. The week is now seven day rows:
// each shows its hours in words and opens to the same editor. Cells: a day
// with 0 / 1 / many windows × closed / open, and adding a row to a day.
// Discrimination: on the old card there is no `order-window-day` at all.
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/product-orders", () => ({ saveWindows: vi.fn() }));

import OrderWindowsCard from "@/components/dashboard/orders/OrderWindowsCard";
import { saveWindows } from "@/lib/product-orders";

const W = he.dashboard.producer.orders.windows;
const D = he.opening_hours.weekdays;
const CLOSED = he.opening_hours.closed_day;
const sun = { weekday: 0, start_time: "07:00", end_time: "14:00", fulfilment: "pickup" };
const tueA = { weekday: 2, start_time: "08:00", end_time: "10:00", fulfilment: "pickup" };
const tueB = { weekday: 2, start_time: "16:00", end_time: "19:00", fulfilment: "delivery" };

/** @param {any[]} windows */
const el = (windows) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    <OrderWindowsCard windows={windows} orderWindow={null} deliveryPriced />
  </NextIntlClientProvider>
);
const days = () => screen.getAllByTestId("order-window-day");
const summaryOf = (/** @type {number} */ i) => /** @type {HTMLElement} */ (days()[i].querySelector("summary"));

describe("OrderWindowsCard: the week as seven day rows (MEH-4467)", () => {
  it("seven rows, Sunday first, every row closed", () => {
    render(el([sun]));
    expect(days()).toHaveLength(7);
    expect(summaryOf(0)).toHaveTextContent(D.sun);
    expect(summaryOf(6)).toHaveTextContent(D.sat);
    for (const day of days()) expect(/** @type {HTMLDetailsElement} */ (day).open).toBe(false);
  });

  it("a day with 0 windows says «סגור»; with 1, its hours and kind in words", () => {
    render(el([sun]));
    expect(summaryOf(1)).toHaveTextContent(CLOSED);
    expect(summaryOf(0)).toHaveTextContent("07:00–14:00");
    expect(summaryOf(0)).toHaveTextContent(W.pickup);
    expect(summaryOf(0)).not.toHaveTextContent(CLOSED);
  });

  it("a day with many windows lists each, with its own kind when they differ", () => {
    render(el([tueA, tueB]));
    const tue = summaryOf(2);
    expect(tue).toHaveTextContent("08:00–10:00");
    expect(tue).toHaveTextContent("16:00–19:00");
    expect(tue).toHaveTextContent(W.pickup);
    expect(tue).toHaveTextContent(W.delivery);
    expect(within(days()[2]).getAllByTestId("order-window-row")).toHaveLength(2);
  });

  it("opening a day shows its editor; «הוספת שעות» in it adds a row on that day, opened", () => {
    render(el([sun]));
    fireEvent.click(summaryOf(3));
    const wed = /** @type {HTMLDetailsElement} */ (days()[3]);
    expect(wed.open).toBe(true);
    expect(within(wed).queryAllByTestId("order-window-row")).toHaveLength(0);
    fireEvent.click(within(wed).getByRole("button", { name: W.add }));
    const added = within(days()[3]).getAllByTestId("order-window-row");
    expect(added).toHaveLength(1);
    expect(/** @type {HTMLSelectElement} */ (within(added[0]).getByLabelText(W.day)).value).toBe("3");
    expect(/** @type {HTMLDetailsElement} */ (days()[3]).open).toBe(true);
    expect(summaryOf(3)).not.toHaveTextContent(CLOSED);
  });

  it("moving a window to another day with its day select moves it to that row", () => {
    render(el([sun]));
    fireEvent.click(summaryOf(0));
    fireEvent.change(within(days()[0]).getByLabelText(W.day), { target: { value: "5" } });
    expect(summaryOf(0)).toHaveTextContent(CLOSED);
    expect(summaryOf(5)).toHaveTextContent("07:00–14:00");
  });

  // The pickup-point and zone lists fold under their heading (a business with
  // nine points had a phone screen of checkboxes); they start open only when
  // a point or zone already has hours of its own, so those are never hidden.
  it("the zones list starts folded with 0 own hours, open with 1", () => {
    const fold = () => /** @type {HTMLDetailsElement} */ (screen.getByTestId("order-windows-zones").querySelector("details"));
    const zoneEl = (/** @type {any[]} */ windows) => (
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderWindowsCard windows={windows} orderWindow={null} deliveryPriced deliveryZones={["צפון", "מרכז"]} />
      </NextIntlClientProvider>
    );
    const delivery = { ...sun, fulfilment: "delivery" };
    const { unmount } = render(zoneEl([delivery]));
    expect(fold().open).toBe(false);
    expect(fold().querySelector("summary")).toHaveTextContent(W.zones_title);
    unmount();
    render(zoneEl([delivery, { ...delivery, zone_name: "צפון" }]));
    expect(fold().open).toBe(true);
  });
});

// MEH-4467 (R7 + bug 16): the answer to a slow save does not replace a window
// she moved while it was on its way, and «נשמר» is not said about it.
describe("OrderWindowsCard: editing while a save is on its way", () => {
  it("keeps the edit made during the save, without «נשמר»", async () => {
    /** @type {(value: any) => void} */
    let answer = () => {};
    vi.mocked(saveWindows).mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    render(el([sun]));
    fireEvent.click(summaryOf(0));
    fireEvent.click(screen.getByTestId("order-windows-save"));
    fireEvent.change(within(days()[0]).getByLabelText(W.day), { target: { value: "5" } });
    await act(async () => answer([sun]));
    expect(summaryOf(5)).toHaveTextContent("07:00–14:00");
    expect(summaryOf(0)).toHaveTextContent(CLOSED);
    expect(screen.queryByText(W.saved)).toBeNull();
  });

  it("an untouched save shows «נשמר»", async () => {
    vi.mocked(saveWindows).mockResolvedValueOnce([sun]);
    render(el([sun]));
    fireEvent.click(screen.getByTestId("order-windows-save"));
    expect(await screen.findByText(W.saved)).toBeInTheDocument();
  });
});
