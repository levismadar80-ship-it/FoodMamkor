/**
 * MEH-4568: the pre-holiday hours question — the dashboard row, the landing
 * page of the email's links, and the «שעות רגילות בחג» mark that a
 * «פתוחים כרגיל» answer leaves on the page (kept by the special-hours editor
 * only while the date's hours are unchanged).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import ConfirmClient from "@/app/[locale]/holiday-hours/confirm/HolidayHoursConfirmClient";
import HolidayHoursRow from "@/components/producer/HolidayHoursRow";
import { getUpcomingSpecialDates } from "@/lib/order-window-status";
import { OrderWindowScheduleBlock } from "@/app/[locale]/producer/[id]/components/OrderWindowStrip";
import { rowsFromSpecialHours, serializeSpecialHours } from "@/lib/special-hours";
import { shownText } from "./helpers/shown-text";

const get = vi.hoisted(() => vi.fn());
const post = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/api", () => ({
  default: { get: (...a) => get(...a), post: (...a) => post(...a) },
}));
const warnClosed = vi.hoisted(() => vi.fn());
const ORDERS_HREF = "/producer/dashboard/orders";
vi.mock("@/lib/closed-day-orders", () => ({
  warnClosedDayOrders: warnClosed,
  ORDERS_HREF: "/producer/dashboard/orders",
}));
vi.mock("@/lib/toast", () => ({ showToast: toast }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

const t = he.producer.holiday_hours;

function wrap(node) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {node}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  get.mockReset();
  post.mockReset();
  toast.success.mockReset();
  warnClosed.mockReset();
  window.history.replaceState(null, "", "/");
});

describe("dashboard row", () => {
  it("renders nothing when the server has nothing to ask", async () => {
    get.mockResolvedValue({ data: null });
    wrap(<HolidayHoursRow />);
    await waitFor(() => expect(get).toHaveBeenCalledWith("/producers/me/holiday-hours"));
    expect(screen.queryByTestId("holiday-hours-row")).toBeNull();
  });

  it("an unknown season from the server shows no row", async () => {
    get.mockResolvedValue({ data: { season: "chanuka", days: [] } });
    wrap(<HolidayHoursRow />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByTestId("holiday-hours-row")).toBeNull();
  });

  it.each([
    ["pesach", "פסח: אתם פתוחים כרגיל?"],
    ["tishrei", "ראש השנה, יום כיפור וסוכות: אתם פתוחים כרגיל?"],
  ])("asks about %s and answers in one tap", async (season, title) => {
    get.mockResolvedValue({ data: { season, days: [] } });
    post.mockResolvedValue({ data: { written: 2 } });
    wrap(<HolidayHoursRow />);
    expect(await screen.findByText(title)).toBeTruthy();
    expect(screen.getByRole("link", { name: t.other_hours }).getAttribute("href")).toBe(
      "/producer/dashboard/edit?group=location",
    );
    fireEvent.click(screen.getByRole("button", { name: t.closed_cta }));
    await waitFor(() => expect(screen.queryByTestId("holiday-hours-row")).toBeNull());
    expect(post).toHaveBeenCalledWith("/producers/me/holiday-hours", { choice: "closed" });
    expect(toast.success).toHaveBeenCalledWith(`שעות החג עודכנו. ${t.done_closed}`);
  });
});

describe("«סגורים בחג» warns about orders already accepted on those days (MEH-4467)", () => {
  it.each([
    ["closed", 2, [[{ dates: ["2099-04-05", "2099-04-11"] }]]],
    ["as_usual", 2, []],
    ["closed", 0, []], // the days were already set elsewhere: nothing changed
  ])("%s, %i days written", async (choice, written, calls) => {
    get.mockResolvedValue({
      data: { season: "pesach", days: [{ date: "2099-04-05", holiday: "pesach" }] },
    });
    // The days the server wrote, not the days the page loaded with.
    const days = ["2099-04-05", "2099-04-11"].slice(0, written);
    post.mockResolvedValue({ data: { written, days } });
    wrap(<HolidayHoursRow />);
    fireEvent.click(await screen.findByTestId(`holiday-hours-${choice.replace("_", "-")}`));
    await waitFor(() => expect(screen.queryByTestId("holiday-hours-row")).toBeNull());
    expect(warnClosed.mock.calls.map((c) => [c[0]])).toEqual(calls);
  });

  // The owner may be signed out here, so the count comes with the answer.
  it.each([
    ["closed", 0, t.done_closed, false],
    ["closed", 1, "יש הזמנה אחת שכבר אישרתם", true],
    ["closed", 5, "יש 5 הזמנות שכבר אישרתם", true],
    ["closed", null, "לא הצלחנו לבדוק אם יש הזמנות", true],
    ["as_usual", null, t.done_as_usual, false],
  ])("the email's link, %s with %s orders", async (choice, orders, text, link) => {
    post.mockResolvedValue({ data: { written: 1, days: ["2099-04-05"], orders } });
    wrap(<ConfirmClient token="tok" choice={choice} />);
    fireEvent.click(screen.getByTestId("holiday-hours-yes"));
    expect((await screen.findByTestId("holiday-hours-done")).textContent).toContain(text);
    expect(screen.queryByTestId("holiday-hours-orders")?.getAttribute("href") ?? null).toBe(
      link ? ORDERS_HREF : null,
    );
  });
});

describe("email landing page", () => {
  it("posts nothing on open; the button repeats the choice and sends it once", async () => {
    post.mockResolvedValue({ data: {} });
    wrap(<ConfirmClient token="tok" choice="as_usual" />);
    expect(screen.getByRole("heading", { name: t.ask_as_usual })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: t.confirm }));
    expect(await screen.findByRole("heading", { name: "שעות החג עודכנו" })).toBeTruthy();
    expect(screen.getByText(shownText(t.done_as_usual))).toBeTruthy();
    expect(screen.getByRole("link", { name: t.home }).getAttribute("href")).toBe("/");
    expect(post).toHaveBeenCalledWith("/holiday-hours/confirm", { token: "tok", choice: "as_usual" });
  });

  it("«להפסיק?» answers that the reminders stopped, with a way on", async () => {
    post.mockResolvedValue({ data: {} });
    wrap(<ConfirmClient token="tok" choice="stop" />);
    expect(screen.getByRole("heading", { name: "להפסיק את התזכורות לפני חג?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.confirm }));
    expect(await screen.findByText(t.done_stop)).toBeTruthy();
    expect(screen.getByRole("link", { name: t.home })).toBeTruthy();
  });

  it("a dead link says so and points to the editor", async () => {
    post.mockRejectedValue({ response: { status: 404 } });
    wrap(<ConfirmClient token="old" choice="stop" />);
    expect(screen.getByRole("heading", { name: t.ask_stop })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t.stop_cta }));
    // Design sweep 21/12: a short title, the explanation as body text, and a
    // button that says where it goes.
    expect(await screen.findByRole("heading", { name: he.page_freshness.dead_title })).toBeTruthy();
    expect(screen.getByText(t.dead_body)).toBeTruthy();
    expect(screen.getByRole("link", { name: t.edit_hours })).toBeTruthy();
  });

  it("nothing written says the days were already set, never «עודכן»", async () => {
    post.mockResolvedValue({ data: { written: 0 } });
    wrap(<ConfirmClient token="tok" choice="as_usual" />);
    fireEvent.click(screen.getByRole("button", { name: t.as_usual_cta }));
    expect(await screen.findByRole("heading", { name: t.already_set })).toBeTruthy();
    expect(screen.getByText(shownText(t.already_set_body))).toBeTruthy();
    expect(screen.queryByText(shownText(t.done_as_usual))).toBeNull();
  });

  it("a 409 points to the editor instead of «נסו שוב»", async () => {
    post.mockRejectedValue({ response: { status: 409 } });
    wrap(<ConfirmClient token="tok" choice="closed" />);
    fireEvent.click(screen.getByRole("button", { name: t.confirm }));
    expect(await screen.findByRole("heading", { name: he.producer.holiday_hours.refused_title })).toBeTruthy();
    expect(screen.getByRole("link", { name: t.other_hours })).toBeTruthy();
  });

  it("no token is a dead link at once", () => {
    wrap(<ConfirmClient token="" choice="closed" />);
    expect(screen.getByRole("heading", { name: he.page_freshness.dead_title })).toBeTruthy();
    expect(screen.getByText(t.dead_body)).toBeTruthy();
  });
});

describe("the «שעות רגילות בחג» mark", () => {
  const NOW = new Date("2027-04-12T08:00:00Z");
  const stored = {
    "2027-04-22": { ranges: [{ open: "09:00", close: "17:00" }], as_usual: true },
    "2027-04-28": { ranges: [{ open: "09:00", close: "17:00" }] },
  };

  it("shows «שעות רגילות בחג» on the business page, only on the marked date", () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: NOW });
    try {
      wrap(<OrderWindowScheduleBlock orderWindow={{ thursday: [{ open: "09:00", close: "17:00" }] }} specialHours={stored} />);
      const rows = screen.getAllByTestId("order-window-special-row");
      expect(rows.map((r) => r.getAttribute("data-date"))).toEqual(["2027-04-22", "2027-04-28"]);
      expect(rows[0].textContent).toContain(he.producer.detail.order_window.special_as_usual);
      expect(rows[1].textContent).not.toContain(he.producer.detail.order_window.special_as_usual);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reaches the page's upcoming dates", () => {
    const [first, second] = getUpcomingSpecialDates(stored, NOW);
    expect(first.asUsual).toBe(true);
    expect(second.asUsual).toBeUndefined();
  });

  it("survives a save while the date's hours are unchanged, and drops when they change", () => {
    const rows = rowsFromSpecialHours(stored, "2027-04-12");
    expect(serializeSpecialHours(rows)["2027-04-22"].as_usual).toBe(true);
    const edited = rows.map((r) =>
      r.date === "2027-04-22" ? { ...r, ranges: [{ from: "10:00", to: "14:00" }] } : r,
    );
    expect(serializeSpecialHours(edited)["2027-04-22"].as_usual).toBeUndefined();
    const closed = rows.map((r) => (r.date === "2027-04-22" ? { ...r, closed: true } : r));
    expect(serializeSpecialHours(closed)["2027-04-22"].as_usual).toBeUndefined();
  });
});
