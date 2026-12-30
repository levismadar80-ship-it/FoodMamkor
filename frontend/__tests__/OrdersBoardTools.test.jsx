// MEH-4464: «היום» and «הסתיימו» also hold the business's group buys and
// surprise bags; a type filter shows when a list has more than one kind.
// Cells: 0 / 1 / many kinds × filter closed (all) / open (one kind).
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import OrdersBoard from "@/components/dashboard/orders/OrdersBoard";

const T = he.dashboard.producer.orders.tools;
const LIST = he.events.list;
const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );

const doneOrder = {
  id: "0a000000-0000-4000-8000-000000000001",
  status: "handed",
  fulfilment: "pickup",
  slot_start: "2026-11-30T07:00:00Z",
  slot_end: "2026-11-30T08:00:00Z",
  items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
  estimated_total_agorot: 5600,
  final_total_agorot: null,
  delivery_fee_agorot: 0,
  customer_name: "דנה לוי",
  customer_phone: "972501234567",
  created_at: "2026-11-27T10:00:00Z",
  paid_at: null,
};
const gbItem = { kind: "group_buy", key: "gb-1", at: "2026-12-08T14:00:00.000Z", data: { id: "g-1", title: "רכש קמח", product_name: "קמח מלא", units_total: 5, status: "funded" } };
const bagToday = { kind: "bag", key: "bag-1", at: "2026-12-08T15:00:00Z", data: { id: "b-1", item_name: null, qty_total: 5, qty_left: 2, pickup_start: "2026-12-08T15:00:00Z" } };
const bagDone = { kind: "bag", key: "bag-2", at: "2026-12-06T17:00:00Z", data: { id: "b-2", item_name: "עוגת שמרים", qty_total: 4, reserved: 3, handed: 2, no_show: 1 } };

const openTab = (key) => fireEvent.click(screen.getByTestId(`orders-tab-${key}`));
const filter = () => screen.queryByTestId("orders-kind-filter");

describe("tool items on the orders board", () => {
  it("a group buy's units include the ones sold off the site (MEH-4802)", () => {
    const data = { ...gbItem.data, outside_units: 7 };
    wrap(<OrdersBoard orders={[]} onChanged={() => {}} tools={{ today: [{ ...gbItem, data }], done: [] }} />);
    openTab("today");
    expect(screen.getByTestId("tool-card-group_buy").textContent).toContain("12");
  });

  it("no site order, only today's group buy and bag: the board shows them, counted on «היום»", () => {
    wrap(<OrdersBoard orders={[]} onChanged={() => {}} tools={{ today: [gbItem, bagToday], done: [] }} />);
    expect(screen.getByTestId("orders-tab-today").textContent).toContain("(2)");
    openTab("today");
    expect(screen.getByTestId("tool-card-group_buy").textContent).toContain("5 × ⁨קמח מלא⁩");
    expect(screen.getByTestId("tool-card-bag").textContent).toContain("הוזמנו 3 מתוך 5");
    const links = screen.getAllByTestId("tool-card-link").map((a) => a.getAttribute("href"));
    expect(links).toEqual(["/producer/dashboard/group-buys?gb=g-1", "/producer/dashboard/rescue"]);
    // Two kinds, no site order: no «הזמנות מהאתר» chip.
    expect(within(filter()).queryByText(T.kind_order)).toBeNull();
    expect(within(filter()).getByText(LIST.tab_rescue)).toBeTruthy();
  });

  it("one kind in the list: no filter", () => {
    wrap(<OrdersBoard orders={[doneOrder]} onChanged={() => {}} tools={{ today: [], done: [] }} />);
    openTab("done");
    expect(filter()).toBeNull();
  });

  it("many kinds: picking «סלי הפתעה» leaves the bag alone; another tab starts at «הכל»", () => {
    wrap(<OrdersBoard orders={[doneOrder]} onChanged={() => {}} tools={{ today: [gbItem], done: [bagDone] }} />);
    openTab("done");
    expect(screen.getAllByTestId("order-card")).toHaveLength(1);
    expect(screen.getByTestId("tool-card-bag").textContent).toContain("נמסרו 2 · לא הגיעו 1");
    fireEvent.click(within(filter()).getByText(LIST.tab_rescue));
    expect(screen.queryByTestId("order-card")).toBeNull();
    expect(screen.getByTestId("tool-card-bag")).toBeTruthy();
    openTab("today");
    expect(filter()).toBeNull();
    expect(screen.getByTestId("tool-card-group_buy")).toBeTruthy();
    openTab("done");
    expect(screen.getAllByTestId("order-card")).toHaveLength(1);
  });

  it("«מבקשים שינוי»: hidden with none, and leaves the asking order alone (MEH-4467)", () => {
    const change_request = { asked_at: "2026-11-28T10:00:00Z", slot_start: null, slot_end: null, address: "הרצל 5" };
    const upcoming = { ...doneOrder, status: "confirmed", slot_start: "2099-01-02T08:00:00Z", slot_end: "2099-01-02T09:00:00Z" };
    const asking = { ...upcoming, id: "0a000000-0000-4000-8000-000000000002", change_request };
    const { unmount } = wrap(<OrdersBoard orders={[upcoming]} onChanged={() => {}} />);
    expect(screen.queryByTestId("orders-asked-filter")).toBeNull();
    unmount();
    wrap(<OrdersBoard orders={[upcoming, asking]} onChanged={() => {}} />);
    fireEvent.click(screen.getByTestId("orders-asked-filter"));
    expect(screen.getAllByTestId("order-card")).toHaveLength(1);
    expect(screen.getByTestId("order-change-request")).toBeInTheDocument();
  });

  it("nothing at all: the empty state, as before", () => {
    wrap(<OrdersBoard orders={[]} onChanged={() => {}} />);
    expect(screen.queryByTestId("orders-board")).toBeNull();
  });
});
