/**
 * MEH-3080 (Sapir 23/12) — the order sheet opens on the way she already chose
 * in this visit: «משלוח» or «איסוף» on a list, or in an order at another
 * business. The matrix: nothing chosen / delivery / pickup × the business
 * offers both / only the other one · a choice taken back · «both» · a draft
 * she already has · an order the owner adds.
 */
import { Activity } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";

vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: (url) => url === "/cities" ? Promise.resolve({ data: [] }) : Promise.reject(new Error("offline")) } }));
const manual = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/preview-mode", async (load) => ({ ...(await load()), useManualOrder: () => manual.on }));

import api from "@/lib/api";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { useNoteChosenWay } from "@/lib/chosen-way";

const S = he.producer.detail.order_sheet;
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const product = { id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false };
const slot = (fulfilment) => ({ start: "2026-11-20T08:00:00Z", end: "2026-11-20T08:00:00Z", fulfilment, alcohol_ok: true, location_id: null, zone_name: null });

/** One visit to a business: open its sheet, read or change the way, leave. */
function open(id, ways = ["pickup", "delivery"]) {
  const menu = { producer_id: id, min_order_agorot: null, cancel_cutoff_hours: 12, lead_time_hours: 0, business_id_number: "512345679", products: [product], pickup_points: [], slots: ways.map(slot) };
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={{ id, locations: [], delivery_areas: [] }} menu={menu} picks={{ [BREAD]: 1 }} onClose={() => {}} />
    </NextIntlClientProvider>,
  );
}
const option = (way) => within(screen.getByTestId("order-sheet-fulfilment")).getByRole("radio", { name: S[way] });
const chooseOnList = (mode) => renderHook((props) => useNoteChosenWay(props.mode), { initialProps: { mode } });

beforeEach(() => {
  manual.on = false;
  forgetOrderDrafts();
  vi.mocked(api.post).mockReset().mockResolvedValue({ data: { subtotal_agorot: 2800, delivery_fee_agorot: 0, total_agorot: 2800, has_estimate: false } });
});

describe("the order sheet opens on the way she chose", () => {
  it.each([["all", "pickup"], ["both", "pickup"], ["delivery", "delivery"], ["pickup", "pickup"]])(
    "list on «%s» → the sheet opens on %s", (mode, way) => {
      chooseOnList(mode);
      open("a");
      expect(option(way)).toBeChecked();
    });

  it("a business without that way opens on what it has", () => {
    chooseOnList("delivery");
    open("a", ["pickup"]);
    expect(screen.queryByTestId("order-sheet-city")).toBeNull();
  });

  it("a choice she takes back on the list is forgotten", () => {
    const { rerender: showList } = chooseOnList("delivery");
    showList({ mode: "all" });
    open("a");
    expect(option("pickup")).toBeChecked();
  });

  it("another list with nothing chosen does not forget it", () => {
    chooseOnList("delivery").unmount();
    chooseOnList("all");
    open("a");
    expect(option("delivery")).toBeChecked();
  });

  it("the way she picked in one order starts the next business's order; her own draft wins", () => {
    const { unmount: leaveFirst } = open("a");
    fireEvent.click(option("delivery"));
    leaveFirst();
    const { unmount: leaveSecond } = open("b");
    expect(option("delivery")).toBeChecked();
    fireEvent.click(option("pickup"));
    leaveSecond();
    open("a");
    expect(option("delivery")).toBeChecked();
  });

  it("a list shown again on Back does not undo the way she picked since", () => {
    const List = () => { useNoteChosenWay("delivery"); return null; };
    const page = (mode) => <Activity mode={mode}><List /></Activity>;
    const { rerender: showList } = render(page("visible"));
    showList(page("hidden"));
    const { unmount: leaveFirst } = open("a");
    fireEvent.click(option("pickup"));
    leaveFirst();
    showList(page("visible"));
    open("b");
    expect(option("pickup")).toBeChecked();
  });

  it("a list that is cleared does not forget a different way, picked in an order", () => {
    const { rerender: showList } = chooseOnList("pickup");
    const { unmount: leaveFirst } = open("a");
    fireEvent.click(option("delivery"));
    leaveFirst();
    showList({ mode: "all" });
    open("b");
    expect(option("delivery")).toBeChecked();
  });

  it("a sheet she only looked at does not hold back a way chosen later", () => {
    open("a").unmount();
    chooseOnList("delivery");
    open("a");
    expect(option("delivery")).toBeChecked();
  });

  it("«לעבור לאיסוף עצמי» after a refused city counts as her pick", async () => {
    chooseOnList("delivery");
    const { unmount: leaveFirst } = open("a", ["pickup", "delivery"]);
    vi.mocked(api.post).mockRejectedValue({ response: { status: 422, data: { detail: { code: "city_not_served", message: "אין משלוח" } } } });
    fireEvent.change(screen.getByTestId("order-sheet-city"), { target: { value: "אילת" } });
    fireEvent.click(await screen.findByRole("button", { name: S.to_pickup }, { timeout: 3000 }));
    leaveFirst();
    open("b");
    expect(option("pickup")).toBeChecked();
  });

  it("an order the owner adds neither uses it nor changes it", () => {
    chooseOnList("delivery");
    manual.on = true;
    const { unmount: leaveOwn } = open("a");
    expect(option("pickup")).toBeChecked();
    fireEvent.click(option("delivery"));
    fireEvent.click(option("pickup"));
    leaveOwn();
    manual.on = false;
    open("b");
    expect(option("delivery")).toBeChecked();
  });
});
