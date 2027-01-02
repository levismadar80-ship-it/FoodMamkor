/**
 * MEH-3316 — the business's «הזמנות» tab (stage 4 of on-site ordering).
 *
 * The lists are a matrix (CLAUDE.md 5-state rule): 0 / 1 / many orders × each
 * of the four list tabs, plus the buttons each status offers, the settings
 * body, and the week prefilled from producers.order_window. Rendered with the
 * real he.json, so missing keys and ICU plurals are read, not mocked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import OrdersBoard from "@/components/dashboard/orders/OrdersBoard";
import { buttonsFor } from "@/components/dashboard/orders/OrderActions";
import OrderSettingsCard, { businessIdFromInput, toBody } from "@/components/dashboard/orders/OrderSettingsCard";
import OrderWindowsCard, { prefillFrom } from "@/components/dashboard/orders/OrderWindowsCard";
import api from "@/lib/api";
import {
  agorotFromInput,
  groupOrders,
  isSetUp,
  israelDay,
  localPhone,
  loadOrders,
  rangeEnds,
  shekelsPlain,
  shekelsText,
  toPayAgorot,
} from "@/lib/product-orders";

const NOW = new Date("2026-11-19T08:00:00Z"); // Thursday 10:00 in Israel
const hours = (n) => new Date(NOW.getTime() + n * 3600 * 1000).toISOString();

function order(over = {}) {
  return {
    id: over.id ?? `o-${Math.random()}`,
    producer_id: "p-1",
    status: "pending",
    fulfilment: "pickup",
    slot_start: hours(2),
    slot_end: hours(3),
    items: [{ name: "חלה", qty: 2, unit_price_agorot: 2000, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    estimated_total_agorot: 4000,
    final_total_agorot: null,
    delivery_fee_agorot: 0,
    delivery_city: null,
    customer_name: "דנה לוי",
    customer_phone: "972501234567",
    delivery_address: null,
    note: null,
    proposal: null,
    created_at: NOW.toISOString(),
    expires_at: hours(24),
    age_declared: false,
    has_estimate: false,
    ...over,
  };
}

const renderBoard = (orders) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrdersBoard orders={orders} onChanged={() => {}} />
    </NextIntlClientProvider>,
  );

describe("lists (groupOrders)", () => {
  it("sorts every status into exactly one of waiting / proposed / confirmed / done, and today is a time filter", () => {
    const orders = [
      order({ id: "a", status: "pending" }),
      order({ id: "b", status: "change_proposed", slot_start: hours(48), slot_end: hours(49) }),
      order({ id: "c", status: "confirmed" }),
      order({ id: "d", status: "ready", slot_start: hours(48), slot_end: hours(49) }),
      order({ id: "e", status: "handed" }),
      order({ id: "f", status: "expired" }),
    ];
    const lists = groupOrders(orders, NOW);
    const ids = (key) => lists[key].map((o) => o.id);
    expect(ids("waiting")).toEqual(["a"]);
    expect(ids("proposed")).toEqual(["b"]);
    expect(ids("confirmed")).toEqual(["c", "d"]);
    // «a» is for today too, but it is in the section above the lists.
    expect(ids("today")).toEqual(["c"]);
    expect(ids("done")).toEqual(["f", "e"]);
  });

  it("today is the Israel day, not the UTC one (23:30 UTC is already tomorrow in Israel)", () => {
    expect(israelDay("2026-11-18T23:30:00Z")).toBe("2026-11-19");
  });
});

describe("money", () => {
  it("prints whole shekels without decimals and agorot with two", () => {
    expect(shekelsText(4000)).toBe("40");
    expect(shekelsText(4050)).toBe("40.50");
    expect(shekelsText(184000)).toBe("1,840");
  });

  it("a money field and a file get the sum without a comma, so it reads back as a number", () => {
    expect(shekelsPlain(184000)).toBe("1840");
    expect(shekelsPlain(184050)).toBe("1840.50");
    expect(shekelsPlain(undefined)).toBe("");
  });
  it("to pay = final total once set, else the estimate, plus delivery", () => {
    expect(toPayAgorot(order({ delivery_fee_agorot: 1500 }))).toBe(5500);
    expect(toPayAgorot(order({ final_total_agorot: 3700, delivery_fee_agorot: 1500 }))).toBe(5200);
  });
  it("reads typed shekels: empty is null, junk is NaN", () => {
    expect(agorotFromInput("12.5")).toBe(1250);
    expect(agorotFromInput(" ")).toBeNull();
    expect(Number.isNaN(agorotFromInput("abc"))).toBe(true);
  });
});

describe("board: 0 / 1 / many × the four lists", () => {
  // MEH-3458: OrdersBoard reads the real clock for «היום»; the orders are built
  // from NOW. Freeze Date at NOW or the test goes red on the Israel day NOW+30h.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("0 orders: the approved empty state, no tabs", () => {
    renderBoard([]);
    expect(screen.getByRole("heading", { name: "עוד אין הזמנות" })).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("1 order, waiting for an answer: it is in the section above, so all three lists are empty", () => {
    renderBoard([order({ slot_start: hours(30), slot_end: hours(31) })]);
    expect(screen.getByTestId("orders-tab-confirmed")).toHaveAttribute("aria-selected", "true");
    for (const key of ["confirmed", "today", "done"]) {
      fireEvent.click(screen.getByTestId(`orders-tab-${key}`));
      expect(screen.getByTestId("orders-empty-list")).toHaveTextContent("אין כאן הזמנות כרגע.");
    }
  });

  it("many orders: each tab shows its count and only its own cards", () => {
    renderBoard([
      order({ id: "a", status: "ready" }),
      order({ id: "b", status: "confirmed" }),
      order({ id: "c", status: "change_proposed" }),
      order({ id: "d", status: "handed" }),
    ]);
    expect(screen.getByTestId("orders-tab-confirmed")).toHaveTextContent("כל המאושרות (2)");
    expect(screen.getByTestId("orders-tab-proposed")).toHaveTextContent("מחכות לתשובת הלקוח (1)");
    expect(screen.getAllByTestId("order-card")).toHaveLength(2);
    // The tab says «מאושרות»: only the card that differs names its status.
    expect(screen.getAllByTestId("order-status").map((el) => el.textContent)).toEqual(["מוכנה לאיסוף"]);
    fireEvent.click(screen.getByTestId("orders-tab-proposed"));
    expect(screen.queryByTestId("order-status")).toBeNull();
    fireEvent.click(screen.getByTestId("orders-tab-done"));
    const cards = screen.getAllByTestId("order-card");
    expect(cards).toHaveLength(1);
    expect(within(cards[0]).getByTestId("order-status")).toHaveTextContent("נמסרה");
    expect(within(cards[0]).queryAllByTestId(/^order-action-/)).toHaveLength(0);
  });

  it("the slot's two times are one left-to-right run, so RTL does not swap them", () => {
    const start = "2026-11-19T19:08:00Z"; // 21:08 in Israel
    const end = "2026-11-19T20:08:00Z";
    expect(rangeEnds(start, end)).toEqual({ from: "\u206621:08", until: "22:08\u2069" });
    renderBoard([order({ status: "confirmed", slot_start: start, slot_end: end })]);
    expect(screen.getByTestId("order-slot").textContent).toContain("\u206621:08–22:08\u2069");
  });

  it("opens on «מאושרות»", () => {
    renderBoard([order({ status: "confirmed" })]);
    expect(screen.getByTestId("orders-tab-confirmed")).toHaveAttribute("aria-selected", "true");
  });

  it("the card reads the business's facts: total with delivery, alcohol note, phone link", () => {
    renderBoard([order({ status: "confirmed", delivery_fee_agorot: 1500, age_declared: true, fulfilment: "delivery", delivery_address: "הרצל 1" })]);
    const card = screen.getByTestId("order-card");
    expect(within(card).getByTestId("order-total")).toHaveTextContent("לתשלום: 55 ₪");
    expect(card).toHaveTextContent("כולל משלוח 15 ₪");
    expect(card).toHaveTextContent("יש בהזמנה אלכוהול · לבקש תעודה מזהה במסירה");
    expect(card).toHaveTextContent("כתובת למשלוח: \u2068הרצל 1\u2069");
    const phone = within(card).getByRole("link", { name: "טלפון" });
    expect(phone).toHaveAttribute("href", "tel:+972501234567");
    // The link is a round icon; the number is written under «הודעות».
    fireEvent.click(within(card).getByTestId("order-quick-replies-toggle"));
    expect(card).toHaveTextContent("050-123-4567");
  });
});

describe("buttons per status", () => {
  const keys = (o, now = NOW) => buttonsFor(o, now).map((b) => b.key);
  it("pending: confirm / propose / decline; a weighed line opens the price dialog", () => {
    expect(keys(order())).toEqual(["confirm", "propose", "decline"]);
    expect(buttonsFor(order(), NOW)[0].dialog).toBeNull();
    expect(buttonsFor(order({ has_estimate: true }), NOW)[0].dialog).toBe("confirm");
  });
  it("confirmed pickup: ready first; no-show only after the slot ended", () => {
    expect(keys(order({ status: "confirmed" }))).toEqual(["ready", "handed", "cancel"]);
    expect(keys(order({ status: "confirmed" }), new Date(hours(4)))).toEqual(["ready", "handed", "no_show", "cancel"]);
  });
  it("confirmed delivery: no «מוכנה לאיסוף», hand-over is the main action", () => {
    const delivery = buttonsFor(order({ status: "confirmed", fulfilment: "delivery" }), NOW);
    expect(delivery.map((b) => b.key)).toEqual(["handed", "cancel"]);
    expect(delivery[0].primary).toBe(true);
  });
  it("waiting for the customer: only cancel; closed orders: nothing, a no-show: undo", () => {
    expect(keys(order({ status: "change_proposed" }))).toEqual(["cancel"]);
    for (const status of ["handed", "declined", "cancelled", "expired"]) {
      expect(keys(order({ status }))).toEqual([]);
    }
    expect(keys(order({ status: "no_show" }))).toEqual(["undo_no_show"]);
  });
});

describe("settings body", () => {
  const form = {
    enabled: true,
    auto_confirm: false,
    cap: "",
    cancel_cutoff_hours: 2,
    shabbat_observant: false,
    minimum: "",
    slot_minutes: 60,
    lead_time_hours: 2,
    businessId: "512345679",
  };
  it("sends its own fields, an empty minimum as null, and leaves shipping alone", () => {
    expect(toBody(form).body).toEqual({
      enabled: true,
      auto_confirm: false,
      auto_confirm_slot_cap: null,
      auto_confirm_repeats: false,
      cancel_cutoff_hours: 2,
      shabbat_observant: false,
      min_order_agorot: null,
      slot_minutes: 60,
      lead_time_hours: 2,
      business_id_number: "512345679",
      seller_address: null, // MEH-4467: none typed
      horizon_days: 14,
      time_mode: "slots",
      // MEH-4389: off unless switched on, with the server's default 3 days.
      custom_requests: false,
      custom_lead_days: 3,
      // No shipping_* key: the parcel (MEH-4293) is saved from the delivery card.
    });
  });
  it("auto-confirm without a cap, or a junk amount, is stopped before the request", () => {
    expect(toBody({ ...form, auto_confirm: true }).problem).toBe("cap_required");
    expect(toBody({ ...form, auto_confirm: true, cap: "0" }).problem).toBe("cap_required");
    expect(toBody({ ...form, cap: "0" }).body.auto_confirm_slot_cap).toBeNull();
    expect(toBody({ ...form, minimum: "abc" }).problem).toBe("bad_amount");
    expect(toBody({ ...form, minimum: "80" }).body.min_order_agorot).toBe(8000);
  });
  it("«מספר עוסק»: required while ordering is on, optional while it is off, 9 digits", () => {
    expect(toBody({ ...form, businessId: "" }).problem).toBe("business_id_required");
    expect(toBody({ ...form, enabled: false, businessId: "" }).body.business_id_number).toBeNull();
    expect(toBody({ ...form, businessId: "123" }).problem).toBe("business_id_format");
    expect(toBody({ ...form, enabled: false, businessId: "12a456789" }).problem).toBe("business_id_format");
  });
  it("«מספר עוסק»: a new number with a typing mistake is stopped, a saved one never blocks her", () => {
    expect(toBody({ ...form, businessId: "512345697" }).problem).toBe("business_id_check"); // two digits swapped
    expect(toBody({ ...form, businessId: "000000000" }).problem).toBe("business_id_check");
    const saved = { ...form, business_id_number: "512345697", businessId: "512345697" };
    expect(toBody({ ...saved, enabled: false }).body.business_id_number).toBe("512345697");
  });
});

describe("a mistyped business number", () => {
  it("is said under the field itself, sends nothing, and goes once she edits it", () => {
    const settings = { producer_id: "p-1", enabled: true, auto_confirm: false, auto_confirm_slot_cap: null, cancel_cutoff_hours: 2, shabbat_observant: false, min_order_agorot: null, slot_minutes: 60, lead_time_hours: 2, alcohol_licensed: false, business_id_number: null };
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSettingsCard settings={settings} onSaved={() => {}} />
      </NextIntlClientProvider>,
    );
    const field = screen.getByTestId("orders-business-id");
    fireEvent.change(field, { target: { value: "512345697" } });
    fireEvent.click(screen.getByTestId("orders-settings-save"));
    expect(field).toHaveAccessibleDescription(/המספר לא תקין/);
    expect(field).toHaveFocus();
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "512345679" } });
    expect(field).not.toHaveAccessibleDescription(/המספר לא תקין/);
  });
});

describe("businessIdFromInput", () => {
  it("strips spaces and dashes, pads an 8-digit number, refuses anything else", () => {
    expect(businessIdFromInput("51-234567-9")).toBe("512345679");
    expect(businessIdFromInput(" 512 345 679 ")).toBe("512345679");
    expect(businessIdFromInput("12345678")).toBe("012345678");
    expect(businessIdFromInput("")).toBeNull();
    expect(businessIdFromInput(undefined)).toBeNull();
    expect(businessIdFromInput("1234567")).toBeNaN();
    expect(businessIdFromInput("1234567890")).toBeNaN();
    expect(businessIdFromInput("51234567x")).toBeNaN();
    expect(businessIdFromInput("\u200f51\u2011234567\u00a09")).toBe("512345679"); // a paste from a Hebrew document
    expect(businessIdFromInput("\ufeff5123\u200b45679")).toBe("512345679"); // zero-width space and BOM
    expect(businessIdFromInput("١٢٣٤٥٦٧٨٩")).toBeNaN(); // non-ASCII digits: the server's CHECK is [0-9]
  });
});

describe("hand-over week prefill", () => {
  it("turns the order-acceptance hours into pickup rows, weekday 0 = Sunday", () => {
    const rows = prefillFrom({ sunday: [{ open: "09:00", close: "12:00" }], friday: { open: "08:00", close: "13:00" } });
    expect(rows).toEqual([
      { weekday: 0, start_time: "09:00", end_time: "12:00", fulfilment: "pickup" },
      { weekday: 5, start_time: "08:00", end_time: "13:00", fulfilment: "pickup" },
    ]);
    expect(prefillFrom(null)).toEqual([]);
  });
});

describe("loading the orders (MEH-4518: one read)", () => {
  // What the board holds (every open order, the latest page of each closed
  // status, the owed ones, once each) is the server's: tests/test_meh4518_order_board.py.
  const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const row = (n, status) => order({ id: uuid(n), producer_id: uuid(999), status, created_at: NOW.toISOString() });
  it("asks once, the board route, and shows what it answers", async () => {
    api.get.mockReset();
    api.get.mockResolvedValue({ data: { orders: [row(1, "pending"), row(2, "handed")], total: 2 } });
    const orders = await loadOrders();
    expect(api.get.mock.calls.map(([url]) => url)).toEqual(["/producers/me/product-orders/board"]);
    expect(orders.map((o) => o.status)).toEqual(["pending", "handed"]);
  });
});

describe("list tabs keyboard (RTL)", () => {
  it("ArrowLeft moves to the next tab and only the current tab is in the tab order", () => {
    renderBoard([order({ status: "confirmed" })]);
    const confirmed = screen.getByTestId("orders-tab-confirmed");
    expect(confirmed).toHaveAttribute("tabindex", "0");
    expect(screen.getByTestId("orders-tab-today")).toHaveAttribute("tabindex", "-1");
    fireEvent.keyDown(confirmed, { key: "ArrowLeft" });
    expect(screen.getByTestId("orders-tab-today")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "orders-tab-btn-today");
  });
});

describe("phone as the business reads it", () => {
  it("an Israeli mobile prints in local form; anything else stays international", () => {
    expect(localPhone("972501234567")).toBe("050-123-4567");
    expect(localPhone("972541112233")).toBe("054-111-2233");
    expect(localPhone("447700900123")).toBe("+447700900123");
    expect(localPhone("97221234567")).toBe("+97221234567");
  });
});

describe("settings cards: open until ordering is set up, closed after", () => {
  const settings = {
    enabled: true, auto_confirm: false, auto_confirm_cap: null, cancel_cutoff_hours: 2,
    shabbat_observant: false, min_order_agorot: null, slot_minutes: 60, lead_time_hours: 2,
    business_id_number: "512345679",
  };
  const win = { weekday: 0, start_time: "09:00", end_time: "12:00", fulfilment: "pickup" };
  const wrap = (node) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{node}</NextIntlClientProvider>);

  it("set up = on with at least one window: 0 windows no, 1 yes, many yes, off never", () => {
    expect(isSetUp(settings, [])).toBe(false);
    expect(isSetUp(settings, [win])).toBe(true);
    expect(isSetUp(settings, [win, win, win])).toBe(true);
    expect(isSetUp({ ...settings, enabled: false }, [win, win])).toBe(false);
    expect(isSetUp(null, [win])).toBe(false);
    expect(isSetUp({ ...settings, business_id_number: null }, [win])).toBe(false); // no «מספר עוסק», takes no orders
  });

  it("closed: the title shows, the fields are folded; a tap on the title opens them", () => {
    wrap(<><OrderSettingsCard settings={settings} onSaved={() => {}} collapsed /><OrderWindowsCard windows={[win]} orderWindow={null} collapsed /></>);
    for (const id of ["order-settings", "order-windows"]) {
      const card = screen.getByTestId(id);
      expect(card).not.toHaveAttribute("open");
      fireEvent.click(within(card).getAllByRole("heading", { level: 3 })[0]);
      expect(card).toHaveAttribute("open");
    }
  });

  it("open: both cards start unfolded", () => {
    wrap(<><OrderSettingsCard settings={settings} onSaved={() => {}} /><OrderWindowsCard windows={[]} orderWindow={null} /></>);
    expect(screen.getByTestId("order-settings")).toHaveAttribute("open");
    expect(screen.getByTestId("order-windows")).toHaveAttribute("open");
  });
});
