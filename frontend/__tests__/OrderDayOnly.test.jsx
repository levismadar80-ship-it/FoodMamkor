/**
 * MEH-4012 — «יום שלם, השעה בתיאום».
 *
 * Cells: the settings select offers the day choice and sends time_mode + the
 * horizon (and a length switches back to slots) · ordering counts as set up
 * with no window only in day mode · the order sheet in day mode shows the day
 * row and the hint, no time row for a one-slot day, no «שעה אחרת» link; in
 * slot mode the same slots show times (control) · an order reads «השעה
 * בתיאום» until the hour is agreed, then the hour · confirming a day order
 * opens the hour field and sends handover_from; a fixed-price hour order
 * still confirms with no dialog (control).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import api from "@/lib/api";
import OrderSettingsCard from "@/components/dashboard/orders/OrderSettingsCard";
import { SlotChoice } from "@/components/public/OrderSheetSlots";
import OrderCard from "@/components/dashboard/orders/OrderCard";
import { buttonsFor } from "@/components/dashboard/orders/OrderActions";
import { ConfirmWeighedDialog, ProposeDialog } from "@/components/dashboard/orders/OrderDialogs";
import { handoverOf, isSetUp } from "@/lib/product-orders";

const S = he.dashboard.producer.orders.settings;
const SHEET = he.producer.detail.order_sheet;

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );

const SETTINGS = {
  enabled: true,
  auto_confirm: false,
  auto_confirm_slot_cap: null,
  cancel_cutoff_hours: 24,
  shabbat_observant: false,
  min_order_agorot: null,
  slot_minutes: 60,
  lead_time_hours: 24,
  time_mode: "slots",
  horizon_days: 14,
  business_id_number: "512345679",
  alcohol_licensed: false,
  producer_id: "11111111-1111-4111-8111-111111111111",
};

beforeEach(() => vi.clearAllMocks());

describe("settings", () => {
  it("offers the day choice and sends the mode and the horizon", async () => {
    api.put.mockResolvedValue({ data: SETTINGS });
    wrap(<OrderSettingsCard settings={SETTINGS} onSaved={() => {}} />);
    const length = screen.getByTestId("orders-slot-length");
    expect(length.querySelector('option[value="day"]').textContent).toBe(S.slot_day);
    expect(screen.queryByTestId("orders-day-hint")).toBeNull();
    fireEvent.change(length, { target: { value: "day" } });
    expect(screen.getByTestId("orders-day-hint")).toHaveTextContent(S.slot_day_hint);
    fireEvent.change(screen.getByTestId("orders-horizon"), { target: { value: "60" } });
    fireEvent.click(screen.getByTestId("orders-settings-save"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    const body = api.put.mock.calls[0][1];
    expect(body).toMatchObject({ time_mode: "day", horizon_days: 60, slot_minutes: 60 });
  });

  it("a length switches back to slots", async () => {
    api.put.mockResolvedValue({ data: SETTINGS });
    wrap(<OrderSettingsCard settings={{ ...SETTINGS, time_mode: "day" }} onSaved={() => {}} />);
    fireEvent.change(screen.getByTestId("orders-slot-length"), { target: { value: "120" } });
    fireEvent.click(screen.getByTestId("orders-settings-save"));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1]).toMatchObject({ time_mode: "slots", slot_minutes: 120 });
  });

  it("the horizon list is two weeks to two months", () => {
    wrap(<OrderSettingsCard settings={SETTINGS} onSaved={() => {}} />);
    const labels = [...screen.getByTestId("orders-horizon").querySelectorAll("option")].map((o) => o.textContent);
    expect(labels).toEqual(["שבועיים", "3 שבועות", "חודש", "6 שבועות", "חודשיים"]);
  });

  it("set up with no window only in day mode", () => {
    expect(isSetUp({ ...SETTINGS, time_mode: "day" }, [])).toBe(true);
    expect(isSetUp(SETTINGS, [])).toBe(false);
    expect(isSetUp({ ...SETTINGS, time_mode: "day", enabled: false }, [])).toBe(false);
  });
});

// Tue 15/12 and Wed 16/12/2026, 08:00–20:00 Israel (06:00 UTC).
const DAY_SLOTS = [
  { start: "2026-12-15T06:00:00Z", end: "2026-12-15T18:00:00Z" },
  { start: "2026-12-16T06:00:00Z", end: "2026-12-16T18:00:00Z" },
];

describe("order sheet", () => {
  it("in day mode: the day row and the hint, no time row, no «שעה אחרת»", () => {
    const onChange = vi.fn();
    wrap(<SlotChoice slots={DAY_SLOTS} value="" onChange={onChange} onOtherTime={() => {}} dayOnly />);
    expect(screen.getByTestId("order-sheet-day-only-hint")).toHaveTextContent(SHEET.day_only_hint);
    expect(screen.getByText(SHEET.day)).toBeInTheDocument();
    expect(screen.queryByTestId("order-sheet-slot")).toBeNull();
    expect(screen.queryByTestId("order-sheet-other-time")).toBeNull();
  });

  it("in day mode no day reads as chosen before she picks one", () => {
    const onChange = vi.fn();
    wrap(<SlotChoice slots={DAY_SLOTS} value="" onChange={onChange} onOtherTime={() => {}} dayOnly />);
    const radios = screen.getByTestId("order-sheet-day").querySelectorAll('[role="radio"]');
    expect([...radios].filter((r) => r.getAttribute("aria-checked") === "true")).toHaveLength(0);
    fireEvent.click(radios[1]);
    expect(onChange).toHaveBeenCalledWith(DAY_SLOTS[1].start);
  });

  it("one day in day mode still shows the day to pick", () => {
    wrap(<SlotChoice slots={DAY_SLOTS.slice(0, 1)} value="" onChange={() => {}} onOtherTime={() => {}} dayOnly />);
    expect(screen.getByText(SHEET.day)).toBeInTheDocument();
    expect(screen.queryByTestId("order-sheet-slot")).toBeNull();
  });

  it("the same slots in slot mode show times and the link (control)", () => {
    wrap(<SlotChoice slots={DAY_SLOTS} value="" onChange={() => {}} onOtherTime={() => {}} />);
    expect(screen.queryByTestId("order-sheet-day-only-hint")).toBeNull();
    expect(screen.getByTestId("order-sheet-other-time")).toBeInTheDocument();
  });
});

const ORDER = {
  id: "22222222-2222-4222-8222-222222222222",
  producer_id: SETTINGS.producer_id,
  status: "pending",
  fulfilment: "pickup",
  slot_start: "2026-12-15T06:00:00Z",
  slot_end: "2026-12-15T18:00:00Z",
  time_coordinated: true,
  handover_start: null,
  handover_end: null,
  has_estimate: false,
  items: [],
  estimated_total_agorot: 5600,
  delivery_fee_agorot: 0,
  customer_name: "דנה",
  customer_phone: "972501234567",
};

describe("an order's time", () => {
  it("is «השעה בתיאום» until the hour is agreed, then the hour", () => {
    expect(handoverOf(ORDER)).toMatchObject({ open: true });
    const agreed = { ...ORDER, handover_start: "2026-12-15T08:30:00Z", handover_end: "2026-12-15T09:30:00Z" };
    expect(handoverOf(agreed)).toEqual({ start: agreed.handover_start, end: agreed.handover_end, open: false });
    expect(handoverOf({ ...ORDER, time_coordinated: false }).open).toBe(false);
  });

  it("an hour that is only offered is not the order's hour", () => {
    const offered = { ...ORDER, status: "change_proposed", handover_start: "2026-12-16T15:00:00Z", handover_end: "2026-12-16T16:00:00Z", proposal: { slot_start: "2026-12-16T06:00:00Z", slot_end: "2026-12-16T18:00:00Z", total_agorot: null, note: null } };
    expect(handoverOf(offered)).toEqual({ start: ORDER.slot_start, end: ORDER.slot_end, open: true });
    wrap(<OrderCard order={offered} onChanged={() => {}} />);
    expect(screen.getByTestId("order-slot")).toHaveTextContent("השעה בתיאום");
    expect(screen.getByTestId("order-slot")).not.toHaveTextContent("17:00");
    expect(screen.getByTestId("order-proposed")).toHaveTextContent("17:00");
  });

  it("the owner's card says so", () => {
    wrap(<OrderCard order={ORDER} onChanged={() => {}} />);
    expect(screen.getByTestId("order-slot")).toHaveTextContent("השעה בתיאום");
    expect(screen.getByTestId("order-slot")).not.toHaveTextContent("08:00");
  });

  it("confirming a day order opens the hour field and sends it", async () => {
    expect(buttonsFor(ORDER, new Date("2026-12-14T00:00:00Z"))[0].dialog).toBe("confirm");
    expect(buttonsFor({ ...ORDER, time_coordinated: false }, new Date("2026-12-14T00:00:00Z"))[0].dialog).toBeNull();
    api.post.mockResolvedValue({ data: { ...ORDER, status: "confirmed" } });
    wrap(<ConfirmWeighedDialog order={ORDER} onClose={() => {}} onDone={() => {}} />);
    const hour = screen.getByTestId("order-handover-time");
    const selects = hour.querySelectorAll("select");
    fireEvent.change(selects[0], { target: { value: "10" } });
    fireEvent.submit(hour.closest("form"));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const [url, body] = api.post.mock.calls[0];
    expect(url).toMatch(/\/confirm$/);
    expect(body).toEqual({ handover_from: "10:00" });
  });
});

describe("after the review (MEH-4012)", () => {
  it("a proposal for a day order asks for the hour, lists days only, and sends it", async () => {
    api.post.mockResolvedValue({ data: { ...ORDER, status: "change_proposed" } });
    wrap(<ProposeDialog order={ORDER} slots={DAY_SLOTS.map((s) => ({ ...s, fulfilment: "pickup" }))} onClose={() => {}} onDone={() => {}} />);
    const hour = screen.getByTestId("order-propose-handover-time");
    const options = [...document.querySelectorAll("option")].map((o) => o.textContent);
    expect(options.some((text) => text.includes("08:00"))).toBe(false);
    fireEvent.change(hour.querySelectorAll("select")[0], { target: { value: "17" } });
    fireEvent.change(screen.getByLabelText(he.dashboard.producer.orders.actions.propose_total), { target: { value: "40" } });
    fireEvent.change(screen.getByLabelText(new RegExp(he.dashboard.producer.orders.actions.propose_note)), { target: { value: "חסר במלאי" } });
    fireEvent.submit(hour.closest("form"));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const [url, body] = api.post.mock.calls[0];
    expect(url).toMatch(/\/propose-change$/);
    expect(body).toMatchObject({ handover_from: "17:00", total_agorot: 4000 });
  });

  it("a parcel's other days are days, with no hours (MEH-4821)", () => {
    const parcel = { ...ORDER, time_coordinated: false, fulfilment: "shipping" };
    wrap(<ProposeDialog order={parcel} slots={DAY_SLOTS.map((s) => ({ ...s, fulfilment: "shipping" }))} onClose={() => {}} onDone={() => {}} />);
    const options = [...document.querySelectorAll("option")].map((o) => o.textContent);
    expect(options.length).toBeGreaterThan(1);
    expect(options.some((text) => /\d\d:\d\d/.test(text))).toBe(false);
  });

  // MEH-4467: a sum she typed was sent as «no new sum» when it could not be
  // read, so the buyer got the new time at the old price.
  const proposeWithSum = (typed) => {
    const at = { ...ORDER, time_coordinated: false };
    const slot = { ...DAY_SLOTS[0], fulfilment: "pickup" };
    api.post.mockResolvedValue({ data: { ...at, status: "change_proposed" } });
    wrap(<ProposeDialog order={at} slots={[slot]} onClose={() => {}} onDone={() => {}} />);
    const A = he.dashboard.producer.orders.actions;
    fireEvent.change(screen.getByLabelText(A.propose_slot), { target: { value: slot.start } });
    fireEvent.change(screen.getByTestId("order-propose-total"), { target: { value: typed } });
    fireEvent.change(screen.getByLabelText(new RegExp(A.propose_note)), { target: { value: "מועד אחר" } });
    fireEvent.submit(screen.getByTestId("order-propose-dialog"));
    return slot;
  };

  it("a proposal with a new time and «150₪» as the sum sends both", async () => {
    const slot = proposeWithSum("150₪");
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    expect(api.post.mock.calls[0][1]).toMatchObject({ slot_start: slot.start, total_agorot: 15000 });
  });

  it("a proposal with a new time and «abc» as the sum is not sent, and says why", async () => {
    proposeWithSum("abc");
    expect(await screen.findByText(he.dashboard.producer.orders.payments.amount_invalid)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("no-show waits for the agreed hour's end, not the day's", () => {
    const confirmed = {
      ...ORDER,
      status: "confirmed",
      handover_start: "2026-12-15T08:00:00Z",
      handover_end: "2026-12-15T09:00:00Z",
    };
    const keys = (now) => buttonsFor(confirmed, new Date(now)).map((b) => b.key);
    // 12:00 Israel: past the agreed 10:00–11:00, before the 20:00 span end.
    expect(keys("2026-12-15T10:00:00Z")).toContain("no_show");
    expect(keys("2026-12-15T08:30:00Z")).not.toContain("no_show");
  });
});
