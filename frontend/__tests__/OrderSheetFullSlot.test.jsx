// MEH-3216 follow-up — a time the business's cap per slot has filled is shown
// as «מלא», and a tap on it offers the nearest open times (OpenTable's
// pattern). Before, a full slot simply vanished from the sheet.
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

import OrderSheet from "@/components/public/OrderSheet";
import OrderSheetFullSlot, { nearestOpen } from "@/components/public/OrderSheetFullSlot";
import { SlotChoice, withFull } from "@/components/public/OrderSheetSlots";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const S = he.producer.detail.order_sheet;

const product = { id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false };
const slot = (start) => ({ start, end: start.replace(/T(\d\d)/, (_, h) => `T${String(Number(h) + 1).padStart(2, "0")}`), fulfilment: "pickup", alcohol_ok: true });
// Israel is UTC+2 in November: 08Z is 10:00.
const D1_08 = "2026-11-20T08:00:00Z";
const D1_10 = "2026-11-20T10:00:00Z";
const D1_12 = "2026-11-20T12:00:00Z";
const D1_14 = "2026-11-20T14:00:00Z";
const D2_08 = "2026-11-22T08:00:00Z";
const D2_10 = "2026-11-22T10:00:00Z";
const D3_08 = "2026-11-23T08:00:00Z";

const menu = (slots, full) => ({
  producer_id: PRODUCER,
  min_order_agorot: null,
  cancel_cutoff_hours: 12,
  lead_time_hours: 0,
  business_id_number: "512345678",
  products: [product],
  pickup_points: [],
  slots: slots.map(slot),
  ...(full ? { full_slots: full.map(slot) } : {}),
});

const radios = (testId) => within(screen.getByTestId(testId)).getAllByRole("radio");
const byValue = (testId, value) => radios(testId).find((radio) => radio.getAttribute("data-value") === value) ?? null;

function renderSheet(m) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={{ id: PRODUCER }} menu={m} picks={{ [BREAD]: 1 }} onClose={() => {}} />
    </NextIntlClientProvider>,
  );
}

describe("nearestOpen", () => {
  const open = [D1_08, D1_14, D2_08, D2_10].map(slot);
  it("gives nothing when nothing is open", () => {
    expect(nearestOpen([], D1_10)).toEqual([]);
  });
  it("gives the one open time when there is one", () => {
    expect(nearestOpen([slot(D2_08)], D1_10).map((s) => s.start)).toEqual([D2_08]);
  });
  it("gives the three nearest, in time order; a tie goes to the later one", () => {
    // 10:00 is full: 08:00 is 2 h off, 14:00 4 h, the next day's 08:00 48 h.
    expect(nearestOpen(open, D1_10).map((s) => s.start)).toEqual([D1_08, D1_14, D2_08]);
    expect(nearestOpen([slot(D1_08), slot(D1_12)], D1_10, 1).map((s) => s.start)).toEqual([D1_12]);
  });
});

describe("withFull", () => {
  it("marks the full slots, in time order, and drops a full start that is also open", () => {
    const merged = withFull([slot(D1_12)], [slot(D1_08), slot(D1_12)]);
    expect(merged.map((s) => [s.start, Boolean(s.full)])).toEqual([[D1_08, true], [D1_12, false]]);
  });
});

describe("order sheet with full times", () => {
  it("without full_slots the sheet is as before: no «מלא»", () => {
    renderSheet(menu([D1_08, D1_12]));
    expect(radios("order-sheet-slot").map((b) => b.textContent).join(" ")).not.toContain("מלא");
  });

  it("shows a full time as «מלא» beside the open ones, none picked", () => {
    renderSheet(menu([D1_08, D1_12], [D1_10]));
    const full = byValue("order-sheet-slot", D1_10);
    expect(full.textContent).toContain("מלא");
    expect(full.getAttribute("aria-label")).toContain("מלא");
    expect(full.className).toContain("border-dashed");
    expect(byValue("order-sheet-slot", D1_08).className).not.toContain("border-dashed");
    expect(radios("order-sheet-slot").map((b) => b.getAttribute("data-value"))).toEqual([D1_08, D1_10, D1_12]);
  });

  it("a tap on a full time picks nothing and offers the nearest open times; a tap on one picks it", () => {
    renderSheet(menu([D1_08, D1_14, D2_08, D2_10], [D1_10]));
    expect(screen.queryByTestId("order-sheet-full")).toBeNull();
    fireEvent.click(byValue("order-sheet-slot", D1_10));
    expect(byValue("order-sheet-slot", D1_10).getAttribute("aria-checked")).toBe("false");
    const block = screen.getByTestId("order-sheet-full");
    expect(block.textContent).toContain(S.full_other_days);
    // Only other days: the day in view's open times are already in the row.
    expect(radios("order-sheet-full-nearest").map((b) => b.getAttribute("data-value"))).toEqual([D2_08, D2_10]);
    // The day's name is said once, as a heading, not on every time.
    expect(screen.getAllByTestId("order-sheet-full-nearest-day")).toHaveLength(1);
    fireEvent.click(byValue("order-sheet-full-nearest", D2_08));
    expect(screen.queryByTestId("order-sheet-full")).toBeNull();
    expect(byValue("order-sheet-slot", D2_08).getAttribute("aria-checked")).toBe("true");
  });

  it("offers an open time on another day when the full day has none", () => {
    renderSheet(menu([D3_08], [D1_08, D1_10]));
    // The day in view is the first with an open time; the full day is still in the row.
    expect(radios("order-sheet-day").length).toBe(2);
    fireEvent.click(radios("order-sheet-day")[0]);
    fireEvent.click(byValue("order-sheet-slot", D1_08));
    const block = screen.getByTestId("order-sheet-full");
    expect(within(block).getAllByRole("radio").map((b) => b.getAttribute("data-value"))).toEqual([D3_08]);
  });

  it("names the full day's times as full when every time that day is taken", () => {
    renderSheet(menu([D2_08, D2_10], [D1_08, D1_10]));
    expect(radios("order-sheet-day").length).toBe(2);
    // Opens on the first day with room.
    expect(byValue("order-sheet-slot", D2_08)).not.toBeNull();
    fireEvent.click(radios("order-sheet-day")[0]);
    expect(radios("order-sheet-slot").every((b) => b.textContent.includes("מלא"))).toBe(true);
  });

  it("open times only on the same day: points to them, offers nothing twice", () => {
    renderSheet(menu([D1_12], [D1_08]));
    // A lone open time beside a full one is not picked for her.
    expect(byValue("order-sheet-slot", D1_12).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(byValue("order-sheet-slot", D1_08));
    expect(screen.queryByTestId("order-sheet-full-nearest")).toBeNull();
    expect(screen.getByTestId("order-sheet-full-none").textContent).toBe(S.full_same_day);
  });

  it("nothing open at all: says so and sends her to the business", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheetFullSlot open={[]} wanted={D1_08} onPick={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("order-sheet-full-none").textContent).toBe(S.full_none);
  });

  it("every time full: says the times are full, not that none exist", () => {
    renderSheet(menu([], [D1_08]));
    expect(screen.getByTestId("order-sheet-no-slots").textContent).toBe(S.all_full);
  });

  it("nothing at all: the old message", () => {
    renderSheet(menu([], []));
    expect(screen.getByTestId("order-sheet-no-slots").textContent).toBe(S.no_slots);
    expect(screen.queryByTestId("order-sheet-refund")).toBeNull();
    // MEH-4467: an order that cannot be sent asks for no name and no phone.
    expect(screen.queryByTestId("order-sheet-name")).toBeNull();
    expect(screen.queryByTestId("order-sheet-send")).toBeNull();
  });
});

describe("full times: review follow-ups (#6640)", () => {
  const at = (start, location_id) => ({ ...slot(start), location_id });
  it("one open pickup point: another point's full time is not shown under it", () => {
    renderSheet({ ...menu([]), slots: [at(D1_08, "a")], full_slots: [at(D1_10, "b"), at(D1_12, "a")] });
    const values = radios("order-sheet-slot").map((b) => b.getAttribute("data-value"));
    expect(values).toEqual([D1_08, D1_12]);
  });
  it("a day sold out on stock never reads «מלא»", () => {
    const m = { ...menu([D2_08], [D1_08]), stock: [{ day: "2026-11-20", product_id: BREAD, variant_id: null, left: 0 }] };
    renderSheet(m);
    expect(screen.queryByTestId("order-sheet-day")).toBeNull();
    expect(radios("order-sheet-slot").map((b) => b.getAttribute("data-value"))).toEqual([D2_08]);
  });
  it("day mode: the one open day is still picked for her beside a full one", () => {
    renderSheet({ ...menu([D2_08], [D1_08]), time_mode: "day" });
    expect(radios("order-sheet-day").some((b) => b.getAttribute("aria-checked") === "true")).toBe(true);
  });
});

describe("the open order sheet's Israel day clock", () => {
  it("updates the relative label at midnight without changing the chosen slot", () => {
    const first = "2027-01-01T10:00:00Z";
    const second = "2027-01-02T10:00:00Z";
    const onChange = vi.fn();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-12-31T21:59:30Z"));
    const view = render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <SlotChoice slots={[slot(first), slot(second)]} value={first} onChange={onChange} onOtherTime={vi.fn()} />
      </NextIntlClientProvider>,
    );
    try {
      const jan1 = () => byValue("order-sheet-day", "2027-01-01");
      expect(jan1()).toHaveTextContent(he.opening_hours.tomorrow);
      expect(jan1()).toHaveAttribute("aria-checked", "true");

      act(() => {
        vi.advanceTimersByTime(90_000);
        document.dispatchEvent(new Event("visibilitychange"));
      });

      expect(jan1()).toHaveTextContent(he.opening_hours.today);
      expect(jan1()).not.toHaveTextContent(he.opening_hours.tomorrow);
      expect(jan1()).toHaveAttribute("aria-checked", "true");
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });
});
