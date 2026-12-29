// @ts-check
// MEH-4187: one week for every pickup point; «שעות אחרות לנקודה הזו» shows only
// for a business with 2+ points (a business with 0-1 sees nothing new).
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
const saveWindows = vi.fn();
vi.mock("@/lib/product-orders", () => ({ saveWindows: (/** @type {any} */ rows) => saveWindows(rows) }));

import OrderWindowsCard from "@/components/dashboard/orders/OrderWindowsCard";

const pickup = { weekday: 0, start_time: "09:00", end_time: "12:00", fulfilment: "pickup" };
const north = { id: "p-north", label: "הגורן", city: "קריית שמונה" };
const south = { id: "p-south", label: "המרכז", city: "באר שבע" };

/** @param {any[]} windows @param {any[] | null} pickupPoints @param {string | null} [timeMode] */
function show(windows, pickupPoints, timeMode = null) {
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderWindowsCard windows={windows} orderWindow={null} deliveryPriced pickupPoints={pickupPoints} timeMode={timeMode} />
    </NextIntlClientProvider>,
  );
}

const section = () => screen.queryByTestId("order-windows-points");
const pointBox = (/** @type {number} */ i) => screen.getAllByTestId("order-windows-point")[i];

describe("OrderWindowsCard: hours per pickup point (MEH-4187)", () => {
  it("0 points: no points section", () => {
    show([pickup], []);
    expect(section()).toBeNull();
  });

  it("1 point: no points section (her one place uses the week)", () => {
    show([pickup], [north]);
    expect(section()).toBeNull();
  });

  // MEH-4467: a market stand took the whole week from the shop, and nothing said so.
  const note = () => screen.queryByTestId("order-windows-pickup-note");
  it("0 points, or many that share the week: no line on where pickup is", () => {
    show([pickup], []);
    expect(note()).toBeNull();
  });

  it("many points that share the week: no line, the points' lead says it", () => {
    show([pickup], [north, south]);
    expect(note()).toBeNull();
  });

  it("1 point: the shared pickup hours are at it, and the way to add another place", () => {
    show([pickup], [north]);
    expect(note()).toHaveTextContent("רק בנקודה הזו: הגורן, קריית שמונה");
    expect(screen.getByRole("link", { name: "להוספת נקודה" })).toHaveAttribute("href", expect.stringContaining("/producer/dashboard/edit#locations"));
  });

  it("every point has its own hours: the shared pickup hours reach nobody", () => {
    show([pickup, { ...pickup, weekday: 4, location_id: north.id }], [north]);
    expect(note()).toHaveTextContent("לא מוצעות ללקוחות");
    // the list under it must not say the opposite
    expect(section()).toHaveTextContent("נקודה בלי סימון חוזרת לשעות שלמעלה");
    expect(section()).not.toHaveTextContent("חלות רק על");
  });

  it("orders by the day with no pickup hours: pickup is any day, still only at the point", () => {
    show([{ ...pickup, fulfilment: "delivery" }], [north], "day");
    expect(note()).toHaveTextContent("רק בנקודה הזו: הגורן, קריית שמונה");
  });

  it("only shared delivery hours: no line about pickup", () => {
    show([{ ...pickup, fulfilment: "delivery" }], [north]);
    expect(note()).toBeNull();
  });

  it("many points, closed: each point listed, unchecked, no own rows", () => {
    show([pickup], [north, south]);
    expect(section()).toHaveTextContent("השעות שלמעלה חלות רק על נקודות האיסוף האלה");
    expect(screen.getAllByTestId("order-windows-point")).toHaveLength(2);
    expect(pointBox(0)).toHaveTextContent("הגורן, קריית שמונה");
    expect(within(pointBox(0)).getByRole("checkbox", { name: "שעות אחרות לנקודה הזו" })).not.toBeChecked();
    expect(within(pointBox(0)).queryAllByTestId("order-window-row")).toHaveLength(0);
    expect(screen.getAllByTestId("order-window-row")).toHaveLength(1);
  });

  it("many points, opened: own rows start as a copy of the shared pickup hours, with no kind select", () => {
    show([pickup, { ...pickup, weekday: 3 }], [north, south]);
    fireEvent.click(within(pointBox(1)).getByRole("checkbox"));
    const own = within(pointBox(1)).getAllByTestId("order-window-row");
    expect(own).toHaveLength(2);
    expect(within(own[0]).queryByLabelText("איסוף או משלוח")).toBeNull();
    expect(within(pointBox(0)).queryAllByTestId("order-window-row")).toHaveLength(0);
  });

  it("unchecking removes that point's own rows and leaves the shared week", () => {
    show([pickup], [north, south]);
    fireEvent.click(within(pointBox(0)).getByRole("checkbox"));
    expect(within(pointBox(0)).getAllByTestId("order-window-row")).toHaveLength(1);
    fireEvent.click(within(pointBox(0)).getByRole("checkbox"));
    expect(within(pointBox(0)).queryAllByTestId("order-window-row")).toHaveLength(0);
    expect(screen.getAllByTestId("order-window-row")).toHaveLength(1);
  });

  it("saving sends the point's own rows with its id, and the shared row without one", async () => {
    saveWindows.mockResolvedValueOnce([]);
    show([pickup], [north, south]);
    fireEvent.click(within(pointBox(0)).getByRole("checkbox"));
    fireEvent.click(screen.getByTestId("order-windows-save"));
    await waitFor(() => expect(saveWindows).toHaveBeenCalledTimes(1));
    const sent = saveWindows.mock.calls[0][0];
    expect(sent.map((/** @type {any} */ w) => w.location_id ?? null)).toEqual([null, "p-north"]);
  });

  it("saved own hours open checked; hours at a point that is gone are dropped", () => {
    show([pickup, { ...pickup, weekday: 2, location_id: "p-south" }, { ...pickup, weekday: 4, location_id: "p-gone" }], [north, south]);
    expect(within(pointBox(1)).getByRole("checkbox")).toBeChecked();
    expect(within(pointBox(1)).getAllByTestId("order-window-row")).toHaveLength(1);
    expect(screen.getAllByTestId("order-window-row")).toHaveLength(2);
  });
});

describe("OrderWindowsCard: review cases (MEH-4187)", () => {
  /** @param {any[]} windows @param {any[]} points @param {any} [draft] */
  const el = (windows, points, draft) => (
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderWindowsCard windows={windows} orderWindow={null} deliveryPriced pickupPoints={points} draft={draft} />
    </NextIntlClientProvider>
  );

  it("1 point that still holds own hours (her other point became a branch): the section stays, checked", () => {
    render(el([pickup, { ...pickup, weekday: 2, location_id: "p-north" }], [north]));
    expect(section()).not.toBeNull();
    expect(within(pointBox(0)).getByRole("checkbox")).toBeChecked();
    expect(within(pointBox(0)).getAllByTestId("order-window-row")).toHaveLength(1);
  });

  it("a drafted week replaces the shared rows and keeps a point's own hours", () => {
    const own = { ...pickup, weekday: 2, location_id: "p-south" };
    const { rerender } = render(el([pickup, own], [north, south]));
    rerender(el([pickup, own], [north, south], { windows: [{ ...pickup, weekday: 4 }, { ...pickup, weekday: 5 }] }));
    expect(within(pointBox(1)).getAllByTestId("order-window-row")).toHaveLength(1);
    expect(screen.getAllByTestId("order-window-row")).toHaveLength(3);
  });

  it("ticking is disabled when the copy would pass 28 rows", () => {
    // 8 shared rows: two points copy them to 24; a third copy would make 32.
    const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ ...pickup, weekday }));
    week.push({ ...pickup, start_time: "13:00", end_time: "15:00" });
    const points = ["a", "b", "c"].map((id) => ({ id, label: id, city: null }));
    render(el(week, points));
    for (const i of [0, 1]) fireEvent.click(within(pointBox(i)).getByRole("checkbox"));
    expect(screen.getAllByTestId("order-window-row")).toHaveLength(24);
    expect(within(pointBox(2)).getByRole("checkbox")).toBeDisabled();
  });
});

describe("orders on behalf keep a point's own hours (MEH-4187)", async () => {
  const { pickupRange, weekWithPickup } = await import("@/lib/orders-on-behalf");
  const own = { ...pickup, weekday: 5, start_time: "16:00", end_time: "18:00", location_id: "p-north" };

  it("pickupRange reads the shared week, not a point's own hours", () => {
    expect(pickupRange([own, pickup])).toEqual({ days: [0], from: "09:00", to: "12:00" });
  });

  it("weekWithPickup replaces the shared pickup days and keeps the point's own row", () => {
    const week = weekWithPickup([pickup, own], { days: [1], from: "09:00", to: "20:00" });
    expect(week.filter((w) => w.location_id)).toEqual([own]);
    expect(week.filter((w) => !w.location_id).map((w) => w.weekday)).toEqual([1]);
  });
});
