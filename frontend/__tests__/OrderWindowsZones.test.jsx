// @ts-check
// MEH-4233: a delivery zone can get its own hours from the hours card (the
// server knew zone hours since MEH-4207, but only the API could write them),
// and the «איך מזמינים אצלכם?» answer no longer flips a mixed week.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { press } from "./helpers/press-by-name";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
const saveWindows = vi.fn();
vi.mock("@/lib/product-orders", () => ({ saveWindows: (/** @type {any} */ rows) => saveWindows(rows) }));

import OrderWindowsCard, { styleKindFor } from "@/components/dashboard/orders/OrderWindowsCard";

const W = he.dashboard.producer.orders.windows;
const pickup = { weekday: 0, start_time: "09:00", end_time: "12:00", fulfilment: "pickup" };
const delivery = { weekday: 2, start_time: "16:00", end_time: "20:00", fulfilment: "delivery" };

/** @param {any[]} windows @param {string[] | null} zones @param {any} [style] */
const el = (windows, zones, style = null) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    <OrderWindowsCard windows={windows} orderWindow={null} deliveryPriced deliveryZones={zones} style={style} />
  </NextIntlClientProvider>
);

const section = () => screen.queryByTestId("order-windows-zones");
const zoneBox = (/** @type {number} */ i) => screen.getAllByTestId("order-windows-zone")[i];

describe("OrderWindowsCard: hours per delivery zone (MEH-4233)", () => {
  it("0 zones: no zones section", () => {
    render(el([delivery], []));
    expect(section()).toBeNull();
  });

  it("1 zone, closed: listed, unchecked, no own rows", () => {
    render(el([delivery], ["צפון"]));
    expect(section()).toHaveTextContent(W.zones_title);
    expect(zoneBox(0)).toHaveTextContent("צפון");
    expect(within(zoneBox(0)).getByRole("checkbox", { name: W.zone_own_hours })).not.toBeChecked();
    expect(within(zoneBox(0)).queryAllByTestId("order-window-row")).toHaveLength(0);
  });

  it("many zones, opened: own rows copy the shared delivery hours, no kind select; the other zone stays closed", () => {
    render(el([pickup, delivery, { ...delivery, weekday: 4 }], ["צפון", "מרכז"]));
    press(within(zoneBox(1)).getByRole("checkbox"));
    const own = within(zoneBox(1)).getAllByTestId("order-window-row");
    expect(own).toHaveLength(2);
    expect(within(own[0]).queryByLabelText(W.kind)).toBeNull();
    expect(within(zoneBox(0)).queryAllByTestId("order-window-row")).toHaveLength(0);
  });

  it("saving sends the zone's rows as delivery with its name, the shared rows without one", async () => {
    saveWindows.mockResolvedValueOnce([]);
    render(el([pickup, delivery], ["צפון"]));
    press(within(zoneBox(0)).getByRole("checkbox"));
    fireEvent.click(screen.getByTestId("order-windows-save"));
    await waitFor(() => expect(saveWindows).toHaveBeenCalledTimes(1));
    const sent = saveWindows.mock.calls[0][0];
    expect(sent.map((/** @type {any} */ w) => [w.fulfilment, w.zone_name ?? null])).toEqual([
      ["pickup", null], ["delivery", null], ["delivery", "צפון"],
    ]);
  });

  it("saved zone hours open checked; hours of a zone that is gone are dropped", () => {
    render(el([delivery, { ...delivery, weekday: 5, zone_name: "צפון" }, { ...delivery, weekday: 6, zone_name: "דרום" }], ["צפון"]));
    expect(within(zoneBox(0)).getByRole("checkbox")).toBeChecked();
    expect(screen.getAllByTestId("order-windows-zone")).toHaveLength(1);
    expect(screen.getAllByTestId("order-window-row")).toHaveLength(2);
  });

  it("unchecking removes only that zone's rows", () => {
    render(el([delivery, { ...delivery, zone_name: "צפון" }], ["צפון"]));
    fireEvent.click(within(zoneBox(0)).getByRole("checkbox"));
    expect(screen.getAllByTestId("order-window-row")).toHaveLength(1);
  });
});

describe("the style answer and her week (MEH-4233)", () => {
  it("one kind: the answer sets it; mixed: left alone; points and zones never count", () => {
    expect(styleKindFor([pickup], "delivery")).toBe("delivery");
    expect(styleKindFor([], "delivery")).toBe("delivery");
    expect(styleKindFor([pickup, delivery], "delivery")).toBeNull();
    expect(styleKindFor([pickup, { ...delivery, zone_name: "צפון" }], "delivery")).toBe("delivery");
  });

  it("an answer on a mixed week keeps both kinds; a zone's row stays delivery", () => {
    const { rerender } = render(el([pickup, delivery, { ...delivery, weekday: 5, zone_name: "צפון" }], ["צפון"]));
    rerender(el([pickup, delivery, { ...delivery, weekday: 5, zone_name: "צפון" }], ["צפון"], { id: "hours", fulfilment: "pickup" }));
    const kinds = screen.getAllByLabelText(W.kind).map((s) => /** @type {HTMLSelectElement} */ (s).value);
    expect(kinds).toEqual(["pickup", "delivery"]);
    expect(within(zoneBox(0)).getAllByTestId("order-window-row")).toHaveLength(1);
  });

  it("an answer on a one-kind week still turns it (MEH-4011 unchanged)", () => {
    const { rerender } = render(el([pickup], []));
    rerender(el([pickup], [], { id: "delivery", fulfilment: "delivery" }));
    expect(/** @type {HTMLSelectElement} */ (screen.getByLabelText(W.kind)).value).toBe("delivery");
  });
});
