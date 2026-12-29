/**
 * MEH-4871 — «תזכורת להזמין לשבת» on the buyer's order page: which orders are
 * offered it, the first date, and what the calendar file holds.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const { business, track } = vi.hoisted(() => ({ business: { current: null }, track: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/analytics", () => ({ trackEvent: track }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/lib/use-api", async (original) => ({ ...(await original()), useApi: () => ({ data: business.current }) }));
// The blocks beside it need a signed-in context this test does not mount.
vi.mock("@/components/PrimaryContactButton", () => ({ default: () => null }));
vi.mock("@/app/[locale]/order/[id]/OrderBusinessUpdates", () => ({ default: () => null }));

import OrderShabbatReminder from "@/app/[locale]/order/[id]/OrderShabbatReminder";
import { OrderStatusView } from "@/app/[locale]/order/[id]/OrderStatusClient";
import { buildWeeklyIcs } from "@/lib/event-ics";
import { firstReminderDate, offersShabbatReminder } from "@/lib/shabbat-reminder";

// Friday 20.11.2026, 09:00 in Israel.
const FRIDAY = "2026-11-20T07:00:00Z";
const ORDER = {
  id: "0a000000-0000-4000-8000-00000000000a",
  producer_id: "0b000000-0000-4000-8000-00000000000b",
  status: "confirmed",
  fulfilment: "pickup",
  slot_start: FRIDAY,
  slot_end: "2026-11-20T08:00:00Z",
};
const BUSINESS = { id: ORDER.producer_id, name: "המאפייה של רותי", slug: "ruti-bakery" };

const show = (over = {}, ui = OrderShabbatReminder) => {
  const View = ui;
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <View order={{ ...ORDER, ...over }} onChange={() => {}} refOf={() => ({})} />
    </NextIntlClientProvider>,
  );
};

beforeEach(() => {
  // Wednesday 18.11.2026, 12:00 in Israel. Timers stay real.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-18T10:00:00Z") });
  business.current = BUSINESS;
  track.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("which orders are offered the reminder", () => {
  it.each(["confirmed", "ready", "handed"])("%s for Friday: yes", (status) => {
    expect(offersShabbatReminder({ ...ORDER, status })).toBe(true);
  });

  it.each(["pending", "change_proposed", "declined", "cancelled", "expired", "no_show"])("%s: no", (status) => {
    expect(offersShabbatReminder({ ...ORDER, status })).toBe(false);
  });

  it.each([
    ["a parcel", { fulfilment: "shipping" }],
    ["she cannot come", { cant_come: true }],
    ["it already repeats every week", { repeat: "active" }],
    ["no day yet", { slot_start: null }],
    ["Thursday 23:30 in Israel", { slot_start: "2026-11-19T21:30:00Z" }],
    ["Sunday 00:30 in Israel, still Saturday in UTC", { slot_start: "2026-11-21T22:30:00Z" }],
  ])("%s: no", (_, over) => {
    expect(offersShabbatReminder({ ...ORDER, ...over })).toBe(false);
  });

  it.each([
    ["a stopped repeat", { repeat: "stopped" }],
    ["Saturday", { slot_start: "2026-11-21T10:00:00Z" }],
    ["Friday 00:30 in Israel, still Thursday in UTC", { slot_start: "2026-11-19T22:30:00Z" }],
    ["a day order handed over on Friday at the agreed hour", { slot_start: "2026-11-19T07:00:00Z", handover_start: FRIDAY }],
  ])("%s: yes", (_, over) => {
    expect(offersShabbatReminder({ ...ORDER, ...over })).toBe(true);
  });
});

describe("the first date", () => {
  const first = (day, now) => firstReminderDate(day, FRIDAY, new Date(now));

  it("ordered on Sunday for this Friday: not this week's Tuesday", () => {
    expect(first(2, "2026-11-15T08:00:00Z")).toBe("2026-11-24");
  });

  it("the page opened long after: the next such day from now", () => {
    expect(first(0, "2026-12-09T08:00:00Z")).toBe("2026-12-13");
  });

  it("on the chosen day itself: today before 09:00 in Israel, next week from 09:00", () => {
    expect(first(0, "2026-12-13T06:59:00Z")).toBe("2026-12-13");
    expect(first(0, "2026-12-13T07:00:00Z")).toBe("2026-12-20");
  });
});

describe("the calendar file", () => {
  const entry = { uid: "shabbat-1", date: "2026-11-24", time: "09:00", minutes: 15, title: "להזמין לשבת: רותי, בע\"מ", description: "שורה", url: "https://x.test/ruti" };
  const unfold = (ics) => ics.replaceAll("\r\n ", "");

  it("repeats on the weekday of its first date, at an hour with no zone, so a clock change does not move it", () => {
    const lines = buildWeeklyIcs(entry).split("\r\n");
    expect(lines).toContain("DTSTART:20261124T090000");
    expect(lines).toContain("RRULE:FREQ=WEEKLY;BYDAY=TU");
    expect(lines).toContain("TRANSP:TRANSPARENT");
    expect(lines).toContain("BEGIN:VALARM");
    expect(lines).toContain("URL:https://x.test/ruti");
  });

  it("escapes the text and puts the link on its own line", () => {
    const ics = unfold(buildWeeklyIcs(entry));
    expect(ics).toContain("SUMMARY:להזמין לשבת: רותי\\, בע\"מ");
    expect(ics).toContain("DESCRIPTION:שורה\\nhttps://x.test/ruti");
  });
});

describe("the block on the order page", () => {
  const savedFile = (run) => {
    const parts = [];
    const RealBlob = globalThis.Blob;
    globalThis.Blob = class extends RealBlob {
      constructor(body, opts) {
        super(body, opts);
        parts.push(String(body[0]));
      }
    };
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      run();
    } finally {
      globalThis.Blob = RealBlob;
      click.mockRestore();
    }
    return parts.join("").replaceAll("\r\n ", "");
  };

  it("closed at first; no day picked: no button and no date", () => {
    show();
    expect(screen.getByTestId("order-shabbat-reminder").open).toBe(false);
    expect(screen.queryByTestId("shabbat-reminder-add")).toBeNull();
    expect(screen.queryByTestId("shabbat-reminder-first")).toBeNull();
    expect(screen.getAllByRole("radio", { hidden: true }).map((b) => b.textContent)).toEqual(["ראשון", "שני", "שלישי", "רביעי"]);
  });

  it("a day picked: its first date, then a file with the business page and never the order's secret", () => {
    window.location.hash = "#t=SECRET-TOKEN";
    show();
    fireEvent.click(screen.getByText("שלישי"));
    expect(screen.getByTestId("shabbat-reminder-first").textContent).toBe("התזכורת הראשונה: יום שלישי 24.11, בשעה 09:00. אחר כך כל שבוע.");
    const ics = savedFile(() => fireEvent.click(screen.getByTestId("shabbat-reminder-add")));
    window.location.hash = "";
    expect(ics).toContain("SUMMARY:להזמין לשבת: המאפייה של רותי");
    expect(ics).toMatch(/URL:https?:\/\/[^/]+\/ruti-bakery\r\n/);
    expect(ics).not.toContain("SECRET");
    expect(ics).not.toContain(ORDER.id);
    expect(track).toHaveBeenCalledWith("order_shabbat_reminder_added", { weekday: 2 });
    expect(screen.getByTestId("shabbat-reminder-saved").textContent).toBe(he.order_status.shabbat_reminder.saved);
  });

  it("a page with an old Hebrew address: a legal address in the file", () => {
    business.current = { ...BUSINESS, slug: "מאפיית-רותי" };
    show();
    fireEvent.click(screen.getByText("ראשון"));
    const ics = savedFile(() => fireEvent.click(screen.getByTestId("shabbat-reminder-add"))).replace(/\r\n /g, "");
    const url = /^URL:(.*)$/m.exec(ics)[1].trim();
    expect(url).toMatch(/^[\x21-\x7e]+$/);
    expect(decodeURI(url)).toMatch(/\/מאפיית-רותי$/);
    expect(ics).toMatch(/UID:shabbat-[^@\r]+-2026-11-\d\d@/);
  });

  it("another day after the file: the «נפתח או ירד» line goes until the next tap", () => {
    show();
    fireEvent.click(screen.getByText("שלישי"));
    savedFile(() => fireEvent.click(screen.getByTestId("shabbat-reminder-add")));
    fireEvent.click(screen.getByText("ראשון"));
    expect(screen.getByTestId("shabbat-reminder-saved").textContent).toBe("");
  });

  it("no page to link to (hidden business, or a read that failed): nothing", () => {
    business.current = null;
    show();
    expect(screen.queryByTestId("order-shabbat-reminder")).toBeNull();
  });

  it("the status page shows it, and not beside a weekly repeat", () => {
    const page = { items: [], estimated_total_agorot: 0, final_total_agorot: null, delivery_fee_agorot: 0, proposal: null, expires_at: null, producer_name: BUSINESS.name, pickup_address: "הנשיא 5", pickup_code: "1234", can_cancel: true };
    business.current = null;
    const { rerender } = show(page, OrderStatusView);
    expect(screen.queryByTestId("order-shabbat-reminder")).toBeNull();
    business.current = BUSINESS;
    const again = (over) => (
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderStatusView order={{ ...ORDER, ...page, ...over }} onChange={() => {}} refOf={() => ({})} />
      </NextIntlClientProvider>
    );
    rerender(again({}));
    // After this order's own sum, never between its lines and what she pays.
    const sum = screen.getByText(/לתשלום לבית העסק/);
    expect(sum.compareDocumentPosition(screen.getByTestId("order-shabbat-reminder")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    rerender(again({ repeat: "active" }));
    expect(screen.queryByTestId("order-shabbat-reminder")).toBeNull();
    expect(screen.getByTestId("order-repeat")).toBeTruthy();
  });
});
