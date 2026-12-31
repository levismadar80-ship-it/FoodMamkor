/**
 * MEH-3625: the order, add-on and rescue-bag forms say what they were opened
 * with, and after a save move it on only for what that save changed. The
 * server half is tests/test_meh3625_edit_conflict_orders.py.
 */
import { useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import OrderWindowsCard from "@/components/dashboard/orders/OrderWindowsCard";
import OrderSettingsCard from "@/components/dashboard/orders/OrderSettingsCard";
import RescueRoutineEditor from "@/components/dashboard/RescueRoutineEditor";
import ProductOptionGroupsField from "@/components/dashboard/options/ProductOptionGroupsField";
import OptionGroupEditor from "@/components/dashboard/options/OptionGroupEditor";
import { draftFrom } from "@/lib/option-groups";
import { uuidFor } from "./helpers/contract-row";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
const bodies = () => api.put.mock.calls.map(([, body]) => body);
const saved = (n) => waitFor(() => expect(api.put).toHaveBeenCalledTimes(n));

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
});

it("order hours: the opened week, then the stored one", async () => {
  const week = [{ weekday: 0, start_time: "09:00", end_time: "12:00", fulfilment: "pickup" }];
  const stored = [{ ...week[0], end_time: "13:00" }];
  api.put.mockResolvedValue({ data: { windows: stored } });
  wrap(<OrderWindowsCard windows={week} orderWindow={null} />);
  fireEvent.click(screen.getByTestId("order-windows-save"));
  await saved(1);
  expect(bodies()[0].seen).toEqual({ windows: week });
  await waitFor(() => expect(screen.getByTestId("order-windows-save")).toBeEnabled());
  fireEvent.click(screen.getByTestId("order-windows-save"));
  await saved(2);
  expect(bodies()[1].seen).toEqual({ windows: stored });
});

it("order settings: a field another window changed keeps its opening value", async () => {
  const opened = { ordering_enabled: true, lead_time_hours: 24, order_notes_hint: "ישן", min_order_agorot: null };
  api.put.mockImplementation(async (_url, { seen, ...body }) => ({ data: { ...opened, ...body, lead_time_hours: 48 } }));
  wrap(<OrderSettingsCard settings={opened} onSaved={() => {}} />);
  fireEvent.click(screen.getByTestId("orders-settings-save"));
  await saved(1);
  await waitFor(() => expect(screen.getByTestId("orders-settings-save")).toBeEnabled());
  fireEvent.click(screen.getByTestId("orders-settings-save"));
  await saved(2);
  expect(bodies().map((b) => b.seen.lead_time_hours)).toEqual([24, 24]);
});

describe("add-ons", () => {
  const [G1, G2, P1] = [uuidFor(1), uuidFor(2), uuidFor(3)];
  const GROUP = {
    id: G1, name: "תוספות", min_select: 0, max_select: 1, max_per_option: 1, product_ids: [P1],
    options: [{ id: uuidFor(9), name: "גבינה", price_agorot: 500, in_stock: true, is_default: false, size_prices: {} }],
  };

  it("a group and its products", async () => {
    api.put.mockResolvedValue({ data: GROUP });
    wrap(<OptionGroupEditor groupId={G1} opened={GROUP} initial={draftFrom(GROUP)} products={[{ id: P1, name: "פיצה" }]}
      onClose={() => {}} onStored={() => {}} onSaved={() => {}} onDeleted={() => {}} />);
    fireEvent.click(screen.getByTestId("option-group-save"));
    await saved(2);
    expect(bodies()[0].seen).toMatchObject({ name: "תוספות", options: GROUP.options });
    expect(bodies()[1]).toEqual({ product_ids: [P1], seen: { product_ids: [P1] } });
  });

  it("its products changed elsewhere: the group is saved, and the message says only the products were not", async () => {
    const onStored = vi.fn();
    const detail = { code: "edit_conflict", message: "השינויים שלכם לא נשמרו" };
    api.put.mockResolvedValueOnce({ data: GROUP }).mockRejectedValueOnce({ response: { status: 409, data: { detail } } });
    wrap(<OptionGroupEditor groupId={G1} opened={GROUP} initial={draftFrom(GROUP)} products={[{ id: P1, name: "פיצה" }]}
      onClose={() => {}} onStored={onStored} onSaved={() => {}} onDeleted={() => {}} />);
    fireEvent.click(screen.getByTestId("option-group-save"));
    expect(await screen.findByText(he.option_groups.links_conflict)).toBeInTheDocument();
    expect(onStored).toHaveBeenCalledWith(expect.objectContaining({ id: G1 }));
    expect(screen.queryByText(detail.message)).toBeNull();
  });

  it("a product's groups: what another window added is shown, and stays", async () => {
    const lib = [GROUP, { ...GROUP, id: G2, name: "רטבים" }];
    api.get.mockResolvedValue({ data: lib });
    api.put.mockResolvedValue({ data: lib });
    wrap(<ProductOptionGroupsField productId={P1} linked={[{ id: G1 }]} onSaved={() => {}} />);
    const save = await screen.findByTestId("product-option-groups-save");
    fireEvent.click(save);
    await saved(1);
    expect(bodies()[0]).toEqual({ group_ids: [G1], seen: { group_ids: [G1] } });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await saved(2);
    expect(bodies()[1]).toEqual({ group_ids: [G1, G2], seen: { group_ids: [G1, G2] } });
  });
});

describe("rescue bags", () => {
  const S = {
    weekdays: 5, pickup_start: "18:00", pickup_end: "20:00", cancel_minutes: 60, qty: 4,
    price_agorot: 1500, value_min_agorot: null, value_max_agorot: null, paused: false, skip_dates: [], day_hours: [],
  };
  const rowOf = (schedule) => ({ producer_location_id: uuidFor("l1"), label: "כרמל", address: "הנשיא 1", city: "חיפה", exact: true, publishing: true, closed_days: [], schedule });
  /** The page around the form: it holds the rows, as RescueScheduleForm does. */
  function Rows({ first = S, reread = null }) {
    const [rows, setRows] = useState([rowOf(first)]);
    return (
      <>
        <button data-testid="elsewhere" aria-label="elsewhere" onClick={() => setRows([rowOf({ ...S, qty: 9 })])} />
        <RescueRoutineEditor rows={rows} points={[uuidFor("l1")]} origin={first ? [uuidFor("l1")] : []} single
          onRows={(next) => next.length && setRows(next)}
          onReread={async () => setRows([rowOf(reread && api.put.mock.calls.length ? { ...reread, ...withoutSeen(api.put.mock.calls[0][1]) } : S)])} />
      </>
    );
  }
  const withoutSeen = ({ seen, ...body }) => body;
  const editor = (schedule) => (
    <RescueRoutineEditor rows={[rowOf(schedule)]} points={[uuidFor("l1")]} origin={schedule ? [uuidFor("l1")] : []} single onRows={() => {}} onReread={async () => {}} />
  );

  it("a save says the routine it opened with; a later save does not take back what was changed elsewhere", async () => {
    api.put.mockImplementation(async (_url, { seen, ...body }) => ({ data: rowOf({ ...body, price_agorot: 1800 }) }));
    wrap(editor(S));
    fireEvent.change(screen.getByTestId("rescue-schedule-qty"), { target: { value: "5" } });
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await saved(1);
    await waitFor(() => expect(screen.getByTestId("rescue-schedule-save")).toBeEnabled());
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await saved(2);
    expect(bodies().map((b) => [b.seen.qty, b.seen.price_agorot])).toEqual([[4, 1500], [5, 1500]]);
  });

  it("a pause says the routine the point holds now, and moves only the pause", async () => {
    api.put.mockImplementation(async (_url, { seen, ...body }) => ({ data: rowOf(body) }));
    wrap(<Rows />);
    fireEvent.click(screen.getByTestId("elsewhere"));
    fireEvent.click(screen.getByTestId("rescue-schedule-pause"));
    await saved(1);
    expect(bodies()[0]).toMatchObject({ qty: 9, paused: true, seen: { qty: 9, paused: false } });
    await waitFor(() => expect(screen.getByTestId("rescue-schedule-save")).toBeEnabled());
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await saved(2);
    expect(bodies()[1]).toMatchObject({ qty: 4, paused: true, seen: { qty: 4, paused: true } });
  });

  it("a removal whose answer was lost and did land: the next save says there is no routine", async () => {
    api.delete.mockRejectedValue(new Error("timeout"));
    api.put.mockImplementation(async (_url, { seen, ...body }) => ({ data: rowOf(body) }));
    function Gone() {
      const [rows, setRows] = useState([rowOf(S)]);
      return <RescueRoutineEditor rows={rows} points={[uuidFor("l1")]} origin={[uuidFor("l1")]} single onRows={() => {}} onReread={async () => setRows([rowOf(null)])} />;
    }
    wrap(<Gone />);
    fireEvent.click(screen.getByTestId("rescue-schedule-remove"));
    fireEvent.click(screen.getByTestId("rescue-schedule-remove-yes"));
    await waitFor(() => expect(screen.getByTestId("rescue-schedule-save")).toBeEnabled());
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await saved(1);
    expect(new Set(Object.values(bodies()[0].seen))).toEqual(new Set([null]));
  });

  it("a first routine says there was none; a save whose answer was lost and did land counts as seen", async () => {
    api.put.mockRejectedValueOnce(new Error("timeout"));
    api.put.mockImplementation(async (_url, { seen, ...body }) => ({ data: rowOf(body) }));
    wrap(<Rows first={null} reread={S} />);
    fireEvent.click(screen.getByTestId("rescue-schedule-day-5"));
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await saved(1);
    expect(new Set(Object.values(bodies()[0].seen))).toEqual(new Set([null]));
    await waitFor(() => expect(screen.getByTestId("rescue-schedule-save")).toBeEnabled());
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await saved(2);
    const { seen, ...first } = bodies()[0];
    expect(bodies()[1].seen).toEqual(first);
  });
});
