// MEH-4004 — the order sheet around the send button: the business name in the
// heading, why «שליחת הבקשה» is grey, products / delivery / total, the order-by
// line, what happens after sending, and the slots grouped under their day.
// Cells: heading (name / no name) · hint (0 slots / 1 slot / many unpicked /
// picked + quote pending / priced / preview) · totals (pickup / fee / free /
// estimate) · order-by (lead 0 / > 24 h / < 24 h) · days (1 day × 1 time /
// 1 day × many / many days; «מועדים נוספים» closed / open).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: (url) => url === "/cities" ? Promise.resolve({ data: [] }) : Promise.reject(new Error("offline")) } }));

import api from "@/lib/api";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { OrderRecap, OrderTotals } from "@/components/public/OrderSheetSummary"; // MEH-4857
import { PreviewModeProvider } from "@/lib/preview-mode";
import { orderByDeadline } from "@/lib/order-sheet";
import { slotCutoffs } from "@/lib/order-delivery-days";

const t = he.producer.detail.order_sheet;
const onStale = () => {};
const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const slot = (start, end, over = {}) => ({ start, end, fulfilment: "pickup", alcohol_ok: true, ...over });
// Israel time is UTC+2 in November: 08:00Z = 10:00, 22:00Z = 00:00 the next day.
const FRI_10 = slot("2026-11-20T08:00:00Z", "2026-11-20T09:00:00Z");
const FRI_12 = slot("2026-11-20T10:00:00Z", "2026-11-20T11:00:00Z");
const SAT_00 = slot("2026-11-20T22:00:00Z", "2026-11-20T23:00:00Z");
const DELIVERY = slot("2026-11-21T08:00:00Z", "2026-11-21T09:00:00Z", { fulfilment: "delivery" });
const MENU = {
  producer_id: PRODUCER,
  min_order_agorot: null,
  cancel_cutoff_hours: 12,
  lead_time_hours: 0,
  business_id_number: "512345679",
  products: [{ id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false }],
  slots: [FRI_10, FRI_12, SAT_00, DELIVERY],
};
const QUOTE = { subtotal_agorot: 5600, delivery_fee_agorot: 0, total_agorot: 5600, has_estimate: false };

function renderSheet({ menu = MENU, producer = { id: PRODUCER, name: "מאפיית רוח השדה" }, preview = false } = {}) {
  const tree = <OrderSheet producer={producer} menu={menu} picks={{ [BREAD]: 2 }} onStale={onStale} onClose={vi.fn()} />;
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {preview ? <PreviewModeProvider ownerOrderMenu>{tree}</PreviewModeProvider> : tree}
    </NextIntlClientProvider>,
  );
}
const pick = (testId, value) => fireEvent.click(screen.getByTestId(testId).querySelector(`[data-value="${value}"]`));
// Every line the hint region can hold — the city line has a test id of its own.
// No times to order for: no footer at all, so no region either.
const hint = () => screen.queryByTestId("order-sheet-send-hint-region")?.textContent || null;

// MEH-4864: «לא משלמים עכשיו.» opens the line above the button.
const now = (line) => `${t.not_paying_now} ${line}`;

describe("OrderSheet summary (MEH-4004)", () => {
  beforeEach(() => {
    forgetOrderDrafts();
    vi.mocked(api.post).mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("names the business in the heading, and falls back to «ההזמנה שלכם» without a name", () => {
    const { unmount } = renderSheet();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("ההזמנה שלכם אצל מאפיית רוח השדה");
    unmount();
    renderSheet({ producer: { id: PRODUCER, name: "" } });
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(t.title);
  });

  it.each([
    ["no minimum", null, null],
    ["at the minimum", 5600, null],
    ["8 ₪ short", 6400, he.producer.detail.order_cart.min_short.replace("{sum}", "8 ₪")],
  ])("MEH-4467: says how much is missing to the minimum before an hour is picked: %s", (_, min_order_agorot, words) => {
    renderSheet({ menu: { ...MENU, min_order_agorot } });
    expect(screen.queryByTestId("cart-min-short")?.textContent.replaceAll("\u00a0", " ") ?? null).toBe(words);
  });

  it("MEH-4467: the allergy line is said under the products, before how to receive the order", () => {
    renderSheet();
    const line = screen.getByTestId("order-sheet-allergy");
    expect(line.compareDocumentPosition(screen.getAllByTestId(/^order-sheet-fulfilment/)[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("says why the send button is grey: no time picked, then the total on its way, then nothing", async () => {
    let answer;
    vi.mocked(api.post).mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    renderSheet();
    expect(screen.getByTestId("order-sheet-send")).toBeDisabled();
    expect(hint()).toBe(t.pick_slot);
    pick("order-sheet-slot", FRI_10.start);
    expect(hint()).toBe(t.quote_pending);
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    answer({ data: QUOTE });
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).not.toBeDisabled());
    expect(hint()).toBeNull();
  });

  // A day is already in view, so «מועד» sent people back to it (Sapir 30/12/2026).
  it("a business that takes a day and agrees the hour: the hint asks for a day", () => {
    renderSheet({ menu: { ...MENU, time_mode: "day" } });
    expect(hint()).toBe(t.pick_day);
  });

  it("one time only: picked for her, so the hint skips straight to the total", () => {
    vi.mocked(api.post).mockReturnValue(new Promise(() => {}));
    renderSheet({ menu: { ...MENU, slots: [FRI_10] } });
    expect(hint()).toBe(t.quote_pending);
  });

  it("no times at all: the «no times» message explains it, no hint under the button", () => {
    renderSheet({ menu: { ...MENU, slots: [] } });
    expect(screen.getByTestId("order-sheet-no-slots").textContent).toBe(t.no_slots);
    expect(hint()).toBeNull();
  });

  // MEH-4231: the city field sits above the times (MEH-4207), so the hint
  // names the missing city first, and «בחרו שעה» only once the city is in.
  it("delivery with no city: the city first, then the time", () => {
    vi.mocked(api.post).mockReturnValue(new Promise(() => {}));
    renderSheet({ menu: { ...MENU, slots: [FRI_10, DELIVERY, { ...DELIVERY, start: "2026-11-22T08:00:00Z", end: "2026-11-22T09:00:00Z" }] } });
    pick("order-sheet-fulfilment", "delivery");
    expect(hint()).toBe(t.needs_city);
    expect(screen.getByTestId("order-sheet-needs-city")).toBeTruthy();
    fireEvent.change(screen.getByTestId("order-sheet-city"), { target: { value: "חיפה" } });
    expect(hint()).toBe(t.pick_slot);
  });

  it("a quote error explains itself: no hint under the button", async () => {
    vi.mocked(api.post).mockRejectedValue({ response: { status: 422, data: { detail: "אין משלוח לעיר הזאת" } } });
    renderSheet();
    pick("order-sheet-slot", FRI_10.start);
    expect(await screen.findByText("אין משלוח לעיר הזאת")).toBeTruthy();
    expect(hint()).toBeNull();
  });

  it("a day conflict explains itself: no hint under the button", () => {
    // Made on Sundays only; the menu has Friday and Saturday, so no time is left either.
    renderSheet({ menu: { ...MENU, products: [{ ...MENU.products[0], available_weekdays: 1 }] } });
    expect(screen.getByTestId("order-sheet-day-conflict")).toBeTruthy();
    expect(hint()).toBeNull();
  });

  it("owner's preview: no hint and no after-send line (the button says it cannot send)", () => {
    renderSheet({ preview: true });
    expect(hint()).toBeNull();
    expect(screen.queryByTestId("order-sheet-after-send")).toBeNull();
  });

  it("says what happens after sending, above the button", () => {
    renderSheet();
    const footer = screen.getByTestId("order-sheet-footer");
    // MEH-4821: said here also once a code was asked for, when the phone's own line is gone.
    expect(within(footer).getByTestId("order-sheet-after-send").textContent).toBe(`${t.not_paying_now} ${t.after_send}`);
    expect(screen.getByTestId("order-sheet-phone-help").textContent).toBe(t.phone_help);
  });

  // MEH-4864: a business that takes payment ahead says «משלמים מראש, עם ההזמנה»
  // on its page, so the button must not say the opposite.
  it.each([
    [null, `${t.not_paying_now} ${t.after_send}`],
    [{ methods: ["bit"], timing: null }, `${t.not_paying_now} ${t.after_send}`],
    [{ methods: ["bit"], timing: "on_pickup" }, `${t.not_paying_now} ${t.after_send}`],
    [{ methods: ["bit"], timing: "advance" }, t.after_send],
    [{ methods: ["bit"], timing: "deposit" }, t.after_send],
  ])("payment %j: the line above the button", (paymentInfo, expected) => {
    renderSheet({ producer: { id: PRODUCER, name: "מאפייה", payment_info: paymentInfo } });
    expect(screen.queryByTestId("order-sheet-after-send")?.textContent).toBe(expected);
  });

  it("a business that confirms by itself says so only after the current fixed-price quote", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet({ menu: { ...MENU, auto_confirm: true } });
    expect(screen.queryByTestId("order-sheet-after-send")).not.toBeInTheDocument();
    pick("order-sheet-slot", FRI_10.start);
    expect(screen.queryByTestId("order-sheet-after-send")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).not.toBeDisabled());
    const confirmation = screen.getByTestId("order-sheet-after-send");
    expect(within(confirmation).getByText(t.auto_title)).toBeInTheDocument();
    expect(within(confirmation).getByText(now(t.auto_after_send))).toBeInTheDocument();
  });

  it("paid ahead and confirmed by itself: no «לא משלמים עכשיו»", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet({ menu: { ...MENU, auto_confirm: true }, producer: { id: PRODUCER, name: "מאפייה", payment_info: { methods: ["bit"], timing: "advance" } } });
    pick("order-sheet-slot", FRI_10.start);
    expect(await screen.findByText(t.auto_after_send)).toBeInTheDocument();
    expect(screen.queryByText(t.not_paying_now, { exact: false })).not.toBeInTheDocument();
  });

  it("a weighed order waits for the business even when it confirms by itself", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { ...QUOTE, has_estimate: true } });
    renderSheet({ menu: { ...MENU, auto_confirm: true } });
    pick("order-sheet-slot", FRI_10.start);
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).not.toBeDisabled());
    expect(screen.getByTestId("order-sheet-after-send").textContent).toBe(`${t.not_paying_now} ${t.after_send}`);
  });

  it("removes the prior auto note when the quote request changes and keeps it hidden if the new quote fails", async () => {
    vi.mocked(api.post)
      .mockResolvedValueOnce({ data: QUOTE })
      .mockRejectedValueOnce({ response: { status: 422, data: { detail: "אין משלוח לעיר הזאת" } } });
    renderSheet({ menu: { ...MENU, auto_confirm: true } });
    await screen.findByText(now(t.auto_after_send));

    pick("order-sheet-fulfilment", "delivery");
    expect(screen.queryByTestId("order-sheet-after-send")).not.toBeInTheDocument();
    fireEvent.change(screen.getByTestId("order-sheet-city"), { target: { value: "חיפה" } });
    expect(screen.queryByTestId("order-sheet-after-send")).not.toBeInTheDocument();

    expect(await screen.findByText("אין משלוח לעיר הזאת")).toBeInTheDocument();
    expect(screen.queryByTestId("order-sheet-after-send")).not.toBeInTheDocument();
    expect(screen.getByTestId("order-sheet-send")).toBeDisabled();
  });

  it.each([
    ["fixed", false, t.auto_title + now(t.auto_after_send), null, t.send_total.replace("{total}", "61")],
    ["weighed", true, `${t.not_paying_now} ${t.after_send}`, null, t.send_total_estimate.replace("{total}", "61")],
    ["rejected", null, null, "התמחור לא הצליח", t.send],
  ])(
    "keeps the old confirmation and price hidden when the identical pickup quote returns %s after delivery",
    async (_outcome, hasEstimate, expectedText, expectedError, expectedSendLabel) => {
      let finishDelivery;
      let finishPickup;
      let failPickup;
      vi.mocked(api.post)
        .mockResolvedValueOnce({ data: QUOTE })
        .mockImplementationOnce(() => new Promise((resolve) => { finishDelivery = resolve; }))
        .mockImplementationOnce(() => new Promise((resolve, reject) => {
          finishPickup = resolve;
          failPickup = reject;
        }));
      renderSheet({ menu: { ...MENU, auto_confirm: true } });
      const confirmation = () => screen.queryByTestId("order-sheet-after-send");
      expect(confirmation()).not.toBeInTheDocument();
      pick("order-sheet-slot", FRI_10.start);
      const send = screen.getByTestId("order-sheet-send");
      await waitFor(() => expect(send).toBeEnabled());
      expect(send).toHaveTextContent(/56\s*₪/);
      await screen.findByText(now(t.auto_after_send));

      pick("order-sheet-fulfilment", "delivery");
      fireEvent.change(screen.getByTestId("order-sheet-city"), { target: { value: "חיפה" } });
      await waitFor(() => expect(finishDelivery).toBeTypeOf("function"));
      expect(confirmation()).not.toBeInTheDocument();

      pick("order-sheet-fulfilment", "pickup");
      pick("order-sheet-slot", FRI_10.start);
      expect(send).toBeDisabled();
      expect(send).not.toHaveTextContent(/56\s*₪/);
      expect(confirmation()).not.toBeInTheDocument();
      await waitFor(() => expect(finishPickup).toBeTypeOf("function"));
      expect(api.post.mock.calls[2][1]).toEqual(api.post.mock.calls[0][1]);
      // A slower delivery response must not fill the now-current pickup footer.
      await act(async () => finishDelivery({ data: { ...QUOTE, total_agorot: 8600, has_estimate: true } }));
      expect(send).toBeDisabled();
      expect(send).not.toHaveTextContent(/86\s*₪/);
      expect(confirmation()).not.toBeInTheDocument();

      await act(async () => {
        if (expectedError) failPickup({ response: { status: 422, data: { detail: expectedError } } });
        else finishPickup({ data: { ...QUOTE, subtotal_agorot: 6100, total_agorot: 6100, has_estimate: hasEstimate } });
      });
      expect(send).toHaveProperty("disabled", expectedError !== null);
      expect(send.textContent).toBe(expectedSendLabel);
      expect(confirmation()?.textContent ?? null).toBe(expectedText);
      expect(screen.queryByText("התמחור לא הצליח")?.textContent ?? null).toBe(expectedError);
    },
  );

  it("pickup: the total line alone, no products or delivery line (Baymard 20/12)", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet();
    // Nothing priced yet: no total line.
    expect(screen.queryByTestId("order-sheet-totals")).toBeNull();
    pick("order-sheet-slot", FRI_10.start);
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).not.toBeDisabled());
    const totals = screen.getByTestId("order-sheet-totals");
    expect(within(totals).getByText(t.total_label)).toBeTruthy();
    expect(screen.getByTestId("order-sheet-total").textContent.replace(/\s/g, " ")).toBe("56 ₪");
    expect(screen.queryByTestId("order-sheet-subtotal")).toBeNull();
    expect(screen.queryByTestId("order-sheet-fee")).toBeNull();
  });

  it.each([
    ["a fee", { delivery_fee_agorot: 3000, total_agorot: 8600 }, ["56 ₪", "30 ₪", "86 ₪"]],
    ["free delivery", { delivery_fee_agorot: 0, total_agorot: 5600 }, ["56 ₪", t.delivery_free, "56 ₪"]],
    ["an estimate", { delivery_fee_agorot: 3000, total_agorot: 8600, has_estimate: true }, ["עד 56 ₪", "30 ₪", "עד 86 ₪"]],
  ])("delivery with %s: products / delivery / total", async (_, over, [sub, fee, total]) => {
    vi.mocked(api.post).mockResolvedValue({ data: { ...QUOTE, ...over } });
    renderSheet();
    pick("order-sheet-fulfilment", "delivery");
    fireEvent.change(screen.getByTestId("order-sheet-city"), { target: { value: "חיפה" } });
    expect(await screen.findByTestId("order-sheet-totals")).toBeTruthy();
    const norm = (id) => screen.getByTestId(id).textContent.replace(/\s/g, " ");
    expect(norm("order-sheet-subtotal")).toBe(sub);
    expect(norm("order-sheet-fee")).toBe(fee);
    expect(norm("order-sheet-total")).toBe(total);
    expect(within(screen.getByTestId("order-sheet-totals")).getByText(t.total_label)).toBeTruthy();
  });

  it("order-by: named only when the picked time closes within a day", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 19/11 20:00 Israel. With 12 h lead, Friday 10:00 closes Thursday 22:00 — in 2 h.
    vi.setSystemTime(new Date("2026-11-19T18:00:00Z"));
    const { unmount } = renderSheet({ menu: { ...MENU, lead_time_hours: 12 } });
    pick("order-sheet-slot", FRI_10.start);
    expect(screen.getByTestId("order-sheet-order-by").textContent).toBe(
      "כדי לקבל ביום שישי 20.11, שלחו את הבקשה עד יום חמישי 19.11, 22:00.",
    );
    unmount();
    // Same day: the time alone (Friday 12:00 with a 1 h lead closes Friday 11:00).
    vi.setSystemTime(new Date("2026-11-20T08:30:00Z"));
    const sameDay = renderSheet({ menu: { ...MENU, lead_time_hours: 1 } });
    pick("order-sheet-slot", FRI_12.start);
    expect(screen.getByTestId("order-sheet-order-by").textContent).toBe("כדי לקבל ביום שישי 20.11, שלחו את הבקשה עד 11:00.");
    sameDay.unmount();
    // No lead time: nothing to hurry for.
    renderSheet();
    pick("order-sheet-slot", FRI_10.start);
    expect(screen.queryByTestId("order-sheet-order-by")).toBeNull();
  });

  it("orderByDeadline: lead 0, more than a day away, already past → null", () => {
    const now = Date.parse("2026-11-19T18:00:00Z");
    expect(orderByDeadline(FRI_10.start, { leadHours: 0, now })).toBeNull();
    expect(orderByDeadline(FRI_10.start, { leadHours: 12, now })).toBe("2026-11-19T20:00:00.000Z");
    expect(orderByDeadline("2026-11-22T08:00:00Z", { leadHours: 12, now })).toBeNull(); // closes in 50 h
    expect(orderByDeadline(FRI_10.start, { leadHours: 30, now })).toBeNull(); // closed 4 h ago
    expect(orderByDeadline("not a date", { leadHours: 12, now })).toBeNull();
  });

  it("the order-by time is the place's own «מקבלים הזמנות עד» when it comes first (MEH-4467)", () => {
    // Orders for Friday close on Thursday 21:00 in Israel, before the 12 hours' notice.
    const cut = { order_cutoff_day: "חמישי", order_cutoff_time: "21:00" };
    const shop = { locations: [{ id: "p1", ...cut }, { id: "p2" }], delivery_areas: [{ city: "חיפה", ...cut }] };
    const at = (over, city) => slotCutoffs({ ...FRI_10, ...over }, shop, city);
    expect(at({ location_id: "p1" })).toEqual(["2026-11-19T19:00:00.000Z"]);
    expect(at({ fulfilment: "delivery" }, "חיפה")).toEqual(["2026-11-19T19:00:00.000Z"]);
    expect(at({ location_id: "p2" })).toEqual([]);
    expect(at({ fulfilment: "delivery" }, "עכו")).toEqual([]);
    expect(at({ fulfilment: "shipping" }, "חיפה")).toEqual([]);
    const now = Date.parse("2026-11-19T18:00:00Z");
    const by = (leadHours) => orderByDeadline(FRI_10.start, { leadHours, now, closesAt: at({ location_id: "p1" }) });
    expect(by(12)).toBe("2026-11-19T19:00:00.000Z"); // the cutoff, not 20:00
    expect(by(0)).toBe("2026-11-19T19:00:00.000Z"); // no notice: the cutoff still holds
    expect(by(13.5)).toBe("2026-11-19T18:30:00.000Z"); // the notice comes first
    // A cutoff on the day itself, after the hour: it never names a time past the slot.
    const late = slotCutoffs({ ...FRI_10, location_id: "p" }, { locations: [{ id: "p", order_cutoff_day: "שישי", order_cutoff_time: "12:00" }] }, "");
    expect(late).toEqual(["2026-11-20T10:00:00.000Z"]);
    expect(orderByDeadline(FRI_10.start, { leadHours: 0, now, closesAt: late })).toBeNull();
  });

  it("slots: the days as a row, then the times of the day in view; each button still carries the full day and time", () => {
    renderSheet();
    const days = [...screen.getByTestId("order-sheet-day").querySelectorAll("[role=radio]")];
    // MEH-4600: a compact tile, the short weekday above the date; the full day is its name.
    expect(days.map((d) => d.textContent)).toEqual(["ו׳20.11", "שבת21.11"]);
    expect(days.map((d) => d.getAttribute("aria-label"))).toEqual(["יום שישי 20.11", "יום שבת 21.11"]);
    expect(days.map((d) => d.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    const group = screen.getByTestId("order-sheet-slot");
    // The day row names the day: no second heading above the times.
    expect(within(group).queryAllByTestId("order-sheet-slot-day")).toHaveLength(0);
    const radios = () => [...screen.getByTestId("order-sheet-slot").querySelectorAll("[role=radio]")];
    // rangeEnds wraps each time in a bidi isolate (MEH-3978).
    const text = (el) => el.textContent.replace(/[\u2060-\u2069]/g, "");
    expect(radios().map(text)).toEqual(["10:00–11:00", "12:00–13:00"]);
    const name = (el) => el.getAttribute("aria-label").replace(/[\u2060-\u2069]/g, "");
    expect(name(radios()[0])).toBe("יום שישי 20.11, 10:00–11:00");
    // Saturday has one time: tapping the day picks it.
    fireEvent.click(days[1]);
    expect(radios().map(text)).toEqual(["00:00–01:00"]);
    expect(name(radios()[0])).toBe("יום שבת 21.11, 00:00–01:00");
    expect(radios()[0].getAttribute("aria-checked")).toBe("true");
  });

  it("slots: one day with one time → one heading and one button", () => {
    renderSheet({ menu: { ...MENU, slots: [FRI_10] } });
    expect(screen.getAllByTestId("order-sheet-slot-day")).toHaveLength(1);
    expect(screen.getByTestId("order-sheet-slot").querySelectorAll("[role=radio]")).toHaveLength(1);
  });

  it("slots: many days, «ימים נוספים» closed shows seven days; open shows the rest", () => {
    const more = Array.from({ length: 9 }, (_, d) => slot(`2026-11-${10 + d}T08:00:00Z`, `2026-11-${10 + d}T09:00:00Z`));
    renderSheet({ menu: { ...MENU, slots: more } });
    const days = () => screen.getByTestId("order-sheet-day").querySelectorAll("[role=radio]");
    expect(days()).toHaveLength(7);
    fireEvent.click(screen.getByTestId("order-sheet-more-days"));
    expect(days()).toHaveLength(9);
    // The button is gone: focus moves to the first new day, not to <body>.
    expect(days()[7]).toHaveFocus();
    expect(screen.queryByTestId("order-sheet-more-days")).toBeNull();
    // Arrow keys walk the days; the new day's one time is picked.
    fireEvent.keyDown(days()[0], { key: "ArrowDown" });
    expect(screen.getByTestId("order-sheet-slot").querySelector("[aria-checked=true]").getAttribute("data-value")).toBe(more[1].start);
  });

  it("slots: a day with several times clears the pick; she taps a time", () => {
    renderSheet({ menu: { ...MENU, slots: [FRI_10, FRI_12, SAT_00, slot("2026-11-21T08:00:00Z", "2026-11-21T09:00:00Z")] } });
    const days = () => [...screen.getByTestId("order-sheet-day").querySelectorAll("[role=radio]")];
    fireEvent.click(days()[1]);
    expect(screen.getByTestId("order-sheet-slot").querySelector("[aria-checked=true]")).toBeNull();
    expect(screen.getByTestId("order-sheet-send")).toBeDisabled();
  });

  it("«צריכים שעה אחרת?»: the note closed, then open with the opener and focus; a second tap adds no second opener", () => {
    renderSheet();
    expect(screen.queryByTestId("order-sheet-note")).toBeNull();
    fireEvent.click(screen.getByTestId("order-sheet-other-time"));
    const note = screen.getByTestId("order-sheet-note");
    expect(note.value).toBe(t.other_time_note);
    expect(note).toHaveFocus();
    fireEvent.change(note, { target: { value: `${t.other_time_note}ב-15:00` } });
    fireEvent.click(screen.getByTestId("order-sheet-other-time"));
    expect(screen.getByTestId("order-sheet-note").value).toBe(`${t.other_time_note}ב-15:00`);
    // Still needs a slot: the link only writes a note.
    expect(screen.getByTestId("order-sheet-send")).toBeDisabled();
  });

  it("«צריכים שעה אחרת?» puts the opener before a note she already wrote", () => {
    renderSheet();
    fireEvent.click(screen.getByTestId("order-sheet-add-note"));
    fireEvent.change(screen.getByTestId("order-sheet-note"), { target: { value: "בלי שומשום" } });
    fireEvent.click(screen.getByTestId("order-sheet-other-time"));
    expect(screen.getByTestId("order-sheet-note").value).toBe(`${t.other_time_note}בלי שומשום`);
  });

  it("«צריכים שעה אחרת?» keeps a long note within the 500-character cap", () => {
    renderSheet();
    fireEvent.click(screen.getByTestId("order-sheet-add-note"));
    fireEvent.change(screen.getByTestId("order-sheet-note"), { target: { value: "א".repeat(495) } });
    fireEvent.click(screen.getByTestId("order-sheet-other-time"));
    const note = screen.getByTestId("order-sheet-note").value;
    expect(note.startsWith(t.other_time_note)).toBe(true);
    expect(note).toHaveLength(500);
  });

  it("no slots: no day row, no times, no «צריכים שעה אחרת?»", () => {
    renderSheet({ menu: { ...MENU, slots: [] } });
    expect(screen.queryByTestId("order-sheet-day")).toBeNull();
    expect(screen.queryByTestId("order-sheet-slot")).toBeNull();
    expect(screen.queryByTestId("order-sheet-other-time")).toBeNull();
  });
});

// MEH-4857: how much is left to free delivery, under the totals. Cells:
// pickup (none) · no threshold (none) · below (line + bar) · at or past it
// (reached, also when the sheet opened past it).
describe("OrderTotals free delivery (MEH-4857)", () => {
  const draw = (quote, delivery, manual = false) => render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderTotals quote={quote} delivery={delivery} manual={manual} />
    </NextIntlClientProvider>,
  );
  const FEE_QUOTE = { subtotal_agorot: 21000, delivery_fee_agorot: 3000, total_agorot: 24000, has_estimate: false, free_above_agorot: 25000 };

  it("says how much is left below the threshold", () => {
    draw(FEE_QUOTE, true);
    const line = screen.getByTestId("order-sheet-free-delivery");
    expect(line.textContent).toContain("עוד 40\u00A0₪ למשלוח חינם");
    expect(line.hasAttribute("data-reached")).toBe(false);
  });

  it.each([["at", 25000], ["past", 26000]])("says it was reached %s the threshold, even on the first quote", (_where, sum) => {
    draw({ ...FEE_QUOTE, subtotal_agorot: sum, delivery_fee_agorot: 0, total_agorot: sum }, true);
    const line = screen.getByTestId("order-sheet-free-delivery");
    expect(line.textContent).toContain(t.free_delivery_reached);
    expect(line.hasAttribute("data-reached")).toBe(true);
    // One live region, the totals' own: a nested one is read twice or not at all.
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it.each([
    ["a pickup", FEE_QUOTE, false, false],
    ["no threshold", { ...FEE_QUOTE, free_above_agorot: null }, true, false],
    ["an order the owner writes down", FEE_QUOTE, true, true],
  ])("draws nothing for %s", (...[, quote, delivery, manual]) => {
    draw(quote, delivery, manual);
    expect(screen.queryByTestId("order-sheet-free-delivery")).toBeNull();
  });
});

// MEH-4467 — one line above the sum. Way (pickup / delivery / parcel) ×
// hours / day only × a place to name or none; nothing before a time is picked.
describe("OrderRecap", () => {
  const recap = (props) => render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderRecap slot={FRI_10} way="pickup" dayOnly={false} place="" {...props} />
    </NextIntlClientProvider>,
  );
  const text = () => screen.getByTestId("order-sheet-recap").textContent.replace(/[\u2060-\u2069]/g, "");

  it.each([
    ["a pickup at a named point", { place: "החנות, רחובות" }, /^איסוף עצמי · .*20\.11.*10:00–11:00 · החנות, רחובות$/],
    ["a pickup with nowhere to name", {}, /^איסוף עצמי · .*10:00–11:00$/],
    ["a delivery", { way: "delivery", place: "הרצל 1, חיפה" }, /^משלוח · .*10:00–11:00 · הרצל 1, חיפה$/],
    ["a day with no hour", { dayOnly: true }, /^איסוף עצמי · [^:]*20\.11$/],
    ["a parcel", { way: "shipping", dayOnly: true, place: "הרצל 1, חיפה" }, /^משלוח לכל הארץ · [^:]*20\.11 · הרצל 1, חיפה$/],
  ])("%s", (_name, props, words) => {
    recap(props);
    expect(text()).toMatch(words);
  });

  it("draws nothing before a time is picked", () => {
    recap({ slot: undefined });
    expect(screen.queryByTestId("order-sheet-recap")).toBeNull();
  });
});

describe("what the form says before sending (MEH-4467)", () => {
  beforeEach(() => vi.mocked(api.post).mockResolvedValue({ data: QUOTE }));

  it("follows the picked time, and links to the terms", () => {
    renderSheet();
    expect(screen.queryByTestId("order-sheet-recap")).toBeNull();
    fireEvent.click(within(screen.getByTestId("order-sheet-slot")).getAllByRole("radio").find((option) => option.dataset.value === FRI_12.start));
    expect(screen.getByTestId("order-sheet-recap").textContent).toContain("12:00");
    expect(within(screen.getByTestId("order-sheet-site-terms")).getByRole("link").getAttribute("href")).toMatch(/\/terms$/);
  });

  it.each([["1", true], ["   ", true], ["דנה", false], ["", false]])("a name of «%s» shows the error under the field: %s", (name, bad) => {
    renderSheet();
    const field = screen.getByTestId("order-sheet-name");
    fireEvent.change(field, { target: { value: name } });
    expect(screen.queryByText(t.name_short)).toBeNull(); // not while she types
    fireEvent.blur(field);
    expect(Boolean(screen.queryByText(t.name_short))).toBe(bad);
  });
});
