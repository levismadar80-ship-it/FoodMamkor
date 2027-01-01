/**
 * MEH-3703 — the weekly surprise-bag routine on the dashboard: the «מחר»
 * card («לדלג על מחר») and the settings page.
 *
 * Copy is read from the real messages/he.json (renderHe). Dates are built
 * from a fixed Thursday passed as `today`, so nothing reads the runner's clock.
 *
 * Cells (5-state rule): points 0 / 1 / many × the strip shown or not, the
 * skip question closed / open, a point with no exact address.
 *
 * Shown red against a broken build (PR body):
 *   - tomorrow's weekday bit off by one        -> "shows a point whose routine covers tomorrow…"
 *   - the server's 409 not turned into a question -> "asks first when tomorrow's bag has reservations"
 *   - «כן» sent without cancel_reserved            -> "asks first when tomorrow's bag has reservations"
 *   - a point that cannot publish still promised  -> "shows a point whose routine covers tomorrow…"
 *   - the price sent in shekels                 -> "saves the routine in agorot"
 *   - tomorrow listed on the page too           -> "lists the routine days from the day after tomorrow"
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";

import { renderHe as render } from "./helpers/render-with-he";
import he from "../messages/he.json";
import { shown } from "./helpers/shown-text";

const get = vi.fn();
const put = vi.fn();
/** «שמירת הלוח» stays pressable: it sends nothing and says why. */
const refuses = () => {
  put.mockClear();
  fireEvent.click(screen.getByTestId("rescue-schedule-save"));
  expect(put).not.toHaveBeenCalled();
  expect(screen.getByTestId("rescue-schedule-problem").textContent).not.toBe("");
};
const post = vi.fn();
const del = vi.fn();

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({
  default: { get: (...a) => get(...a), put: (...a) => put(...a), post: (...a) => post(...a), delete: (...a) => del(...a) },
}));

const { StripFor, tomorrowFrom } = await import("./helpers/rescue-strip");
const { tomorrowOf } = await import("@/lib/rescue-day");
const { default: Form } = await import("@/components/dashboard/RescueScheduleForm");
const { upcomingDays } = await import("@/lib/rescue-routine");

// Thursday 10/12/2026. Tomorrow is Friday (bit 32).
const THU = "2026-12-10";
const FRI = "2026-12-11";
const FRIDAY = 32;
const s = he.rescue.schedule;
const L1 = "11111111-1111-4111-8111-111111111111";
const L2 = "22222222-2222-4222-8222-222222222222";

function row(over = {}, schedule = {}) {
  return {
    producer_location_id: L1,
    label: "הסניף בכרמל",
    address: "הנשיא 1",
    city: "חיפה",
    exact: true,
    publishing: true,
    closed_days: [],
    schedule: {
      weekdays: 127,
      pickup_start: "18:00",
      pickup_end: "20:00",
      cancel_minutes: 60,
      qty: 4,
      price_agorot: 1500,
      value_min_agorot: null,
      value_max_agorot: null,
      paused: false,
      skip_dates: [],
      ...schedule,
    },
    ...over,
  };
}

beforeEach(() => {
  get.mockReset();
  put.mockReset().mockResolvedValue({ data: row() });
  post.mockReset().mockResolvedValue({ data: {} });
  del.mockReset().mockResolvedValue({ data: row() });
});

describe("which points the strip shows", () => {
  it("tomorrow is Friday's bit", () => {
    expect(tomorrowOf(THU)).toEqual({ day: FRI, bit: FRIDAY });
  });

  it("shows a point whose routine covers tomorrow, and not one that skips the weekday, is paused, cannot publish or was cancelled", () => {
    const rows = [
      row({ producer_location_id: "fri" }, { weekdays: FRIDAY }),
      row({ producer_location_id: "thu" }, { weekdays: 16 }),
      row({ producer_location_id: "paused" }, { paused: true }),
      row({ producer_location_id: "none", schedule: null }),
      row({ producer_location_id: "unapproved", publishing: false }),
      row({ producer_location_id: "cancelled", closed_days: [FRI] }),
    ];
    expect(tomorrowFrom(rows, THU).points.map((p) => p.id)).toEqual(["fri"]);
  });

  it("keeps a skipped tomorrow, marked, so the skip can be taken back", () => {
    const [shown] = tomorrowFrom([row({}, { skip_dates: [FRI] })], THU).points;
    expect(shown.skipped).toBe(true);
  });
});

describe("the strip", () => {
  it("renders nothing when no point publishes tomorrow (0 points)", () => {
    const rows = [row({}, { weekdays: 16 })];
    const { container } = render(<StripFor rows={rows} today={THU} />);
    expect(container.querySelector("[data-testid='rescue-schedule-strip']")).toBeNull();
  });

  it("one point: tomorrow's bag in one line, without the place", async () => {
    const rows = [row()];
    render(<StripFor rows={rows} today={THU} />);
    const line = await screen.findByTestId("rescue-schedule-line");
    expect(line.textContent).toContain("בלוח של מחר: 4 סלים ב-15\u00A0₪");
    expect(line.textContent).not.toContain("הסניף בכרמל");
    // The window is isolated left-to-right (LRI … PDI), or inside the Hebrew
    // line it reads backwards, «20:00–18:00» (screenshot, 25/11).
    expect(line.textContent).toContain("\u206618:00–20:00\u2069");
  });

  it("many points: one summary, and each place behind «לפי נקודה» (closed, then open)", () => {
    const rows = [row(), row({ producer_location_id: L2, label: "הדוכן בשוק" }, { qty: 2 })];
    render(<StripFor rows={rows} today={THU} />);
    expect(screen.getByTestId("rescue-tomorrow-summary").textContent).toBe("שתי נקודות · 6 סלים · אין עדיין הזמנות");
    const byPoint = screen.getByTestId("rescue-tomorrow-by-point");
    expect(byPoint.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("rescue-schedule-row")).toBeNull();
    fireEvent.click(byPoint);
    expect(byPoint.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByTestId("rescue-schedule-place").map((l) => l.textContent)).toEqual(["הסניף בכרמל", "הדוכן בשוק"]);
    expect(screen.getAllByTestId("rescue-schedule-line")).toHaveLength(2);
  });

  it("skipping tomorrow is one call; the server cancels a bag already up", async () => {
    const rows = [row()];
    const onChanged = vi.fn();
    render(<StripFor rows={rows} today={THU} onChanged={onChanged} />);
    fireEvent.click(await screen.findByTestId("rescue-schedule-skip"));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][0]).toBe(`/producers/me/rescue/locations/${L1}/schedule/skips/${FRI}`);
    expect(put.mock.calls[0][2]).toBeUndefined(); // no cancel_reserved on the first try
    expect(post).not.toHaveBeenCalled();
  });

  // It said «לא הצלחנו לטעון את הלוח» over a schedule that was on the screen.
  it("a skip that did not reach the server says it was not saved, not that the schedule did not load", async () => {
    put.mockRejectedValueOnce(new Error("Network Error"));
    render(<StripFor rows={[row()]} today={THU} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByTestId("rescue-schedule-skip"));
    expect(await screen.findByText(s.save_failed)).toBeTruthy();
    expect(screen.queryByText(s.failed)).toBeNull();
  });

  it("asks first when tomorrow's bag has reservations (closed, then open, then yes)", async () => {
    const rows = [row()];
    const reserved = { response: { status: 409, data: { detail: "יש הזמנות לסל של היום הזה" } } };
    put.mockRejectedValueOnce(reserved).mockRejectedValueOnce(reserved); // the server refuses until confirmed
    const onChanged = vi.fn();
    render(<StripFor rows={rows} today={THU} onChanged={onChanged} />);
    expect(screen.queryByTestId("rescue-schedule-ask")).toBeNull();
    fireEvent.click(await screen.findByTestId("rescue-schedule-skip"));
    expect((await screen.findByTestId("rescue-schedule-ask")).textContent).toContain(s.skip_has_orders);
    expect(onChanged).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("rescue-schedule-skip-no"));
    expect(screen.queryByTestId("rescue-schedule-ask")).toBeNull();
    expect(put).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("rescue-schedule-skip"));
    fireEvent.click(await screen.findByTestId("rescue-schedule-skip-yes"));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(put.mock.calls[2][2]).toEqual({ params: { cancel_reserved: true } });
  });

  it("a skipped tomorrow offers «לבטל את הדילוג», which removes the skip", async () => {
    const rows = [row({}, { skip_dates: [FRI] })];
    render(<StripFor rows={rows} today={THU} />);
    expect((await screen.findByTestId("rescue-schedule-line")).textContent).toBe(s.strip_skipped);
    fireEvent.click(screen.getByTestId("rescue-schedule-unskip"));
    await waitFor(() => expect(del).toHaveBeenCalledWith(`/producers/me/rescue/locations/${L1}/schedule/skips/${FRI}`));
  });
});

describe("the settings page", () => {
  it("lists the routine days from the day after tomorrow, two weeks ahead", () => {
    const days = upcomingDays(FRIDAY, THU).map((d) => d.day);
    expect(days).toEqual(["2026-12-18"]); // 11/12 is tomorrow (the strip), 25/12 past two weeks
    expect(upcomingDays(127, THU)).toHaveLength(13);
    expect(upcomingDays(127, THU)[0].day).toBe("2026-12-12");
  });

  it("a day the business is closed is written, not offered as a day to skip", async () => {
    // 18/12 is a Friday the server leaves out (Shabbat, a vacation, a closed date).
    get.mockResolvedValue({ data: [row({ closed_days: ["2026-12-18"] }, { skip_dates: ["2026-12-18"] })] });
    render(<Form today={THU} />);
    const toggle = await screen.findByTestId("rescue-schedule-upcoming-toggle");
    expect(toggle.textContent).not.toContain("18/12"); // closed anyway, so not counted as a skip
    fireEvent.click(toggle);
    const closed = screen.getAllByTestId("rescue-schedule-upcoming-closed");
    expect(closed.map((el) => el.textContent)).toEqual([`שישי 18/12 · ${s.day_closed}`]);
    expect(screen.getAllByTestId("rescue-schedule-upcoming-day")).toHaveLength(12);
    expect(screen.getByTestId("rescue-schedule-upcoming-closed-help").textContent).toBe(shown(s.day_closed_help));
  });

  it("no points: says an exact address is needed, with the link", async () => {
    get.mockResolvedValue({ data: [] });
    render(<Form today={THU} />);
    expect((await screen.findByTestId("rescue-schedule-no-points")).textContent).toContain(s.no_points);
  });

  it("only points without an exact address: the same sentence and link, and no form", async () => {
    get.mockResolvedValue({ data: [row({ exact: false, schedule: null })] });
    render(<Form today={THU} />);
    expect((await screen.findByTestId("rescue-schedule-no-points")).textContent).toContain(s.no_points);
    expect(screen.queryByTestId("rescue-schedule-save")).toBeNull();
  });

  it("a new routine cannot be saved before a day is picked", async () => {
    get.mockResolvedValue({ data: [row({ schedule: null })] });
    render(<Form today={THU} />);
    expect(await screen.findByTestId("rescue-schedule-none-picked")).toBeTruthy();
    refuses();
    expect(screen.queryByTestId("rescue-schedule-remove")).toBeNull();
  });

  it("saves the routine in agorot, with the days picked", async () => {
    get.mockResolvedValue({ data: [row({ schedule: null })] });
    render(<Form today={THU} />);
    const chips = await screen.findAllByTestId(/^rescue-schedule-day-/);
    fireEvent.click(chips[5]); // Friday
    fireEvent.change(screen.getByTestId("rescue-schedule-price"), { target: { value: "12" } });
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await waitFor(() => expect(put).toHaveBeenCalled());
    const [url, body] = put.mock.calls[0];
    expect(url).toBe(`/producers/me/rescue/locations/${L1}/schedule`);
    expect(body).toMatchObject({ weekdays: FRIDAY, price_agorot: 1200, qty: 4, pickup_start: "18:00", paused: false });
    expect((await screen.findByTestId("rescue-schedule-note")).textContent).toBe(s.saved);
  });

  it("the routine offers free cancel up to 12 hours before pickup and saves 720 minutes (MEH-4023)", async () => {
    get.mockResolvedValue({ data: [row()] });
    render(<Form today={THU} />);
    fireEvent.click(await screen.findByTestId("rescue-schedule-more"));
    const cancel = screen.getByTestId("rescue-schedule-cancel");
    expect([...cancel.querySelectorAll("option")].map((o) => Number(o.value))).toEqual([30, 60, 120, 180, 360, 720]);
    expect(cancel.querySelector('option[value="720"]').textContent).toBe("12 שעות לפני האיסוף");
    fireEvent.change(cancel, { target: { value: "720" } });
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][1]).toMatchObject({ cancel_minutes: 720 });
  });

  it("pickup hours are picked on a 24-hour clock, not a time input (MEH-3823 select)", async () => {
    get.mockResolvedValue({ data: [row()] });
    render(<Form today={THU} />);
    const hour = await screen.findByTestId("rescue-schedule-from-hour");
    expect(document.querySelector('input[type="time"]')).toBeNull();
    expect([...hour.querySelectorAll("option")].map((o) => o.value)).toContain("23");
    fireEvent.change(hour, { target: { value: "19" } });
    fireEvent.change(screen.getByTestId("rescue-schedule-to-hour"), { target: { value: "21" } });
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][1]).toMatchObject({ pickup_start: "19:00", pickup_end: "21:00" });
  });

  it("the bag's worth: loaded in shekels, sent in agorot above the price, cleared at or below it", async () => {
    get.mockResolvedValue({ data: [row({}, { price_agorot: 1500, value_min_agorot: 4000 })] });
    render(<Form today={THU} />);
    fireEvent.click(await screen.findByTestId("rescue-schedule-more"));
    const worth = screen.getByTestId("rescue-schedule-worth");
    expect(worth.value).toBe("40");
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0][1]).toMatchObject({ value_min_agorot: 4000 });
    fireEvent.change(worth, { target: { value: "15" } }); // equal to the price: buyers would see no struck price
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    expect(put.mock.calls[1][1]).toMatchObject({ value_min_agorot: null });
  });

  it("no worth stored: the field is empty and the save sends none", async () => {
    get.mockResolvedValue({ data: [row({}, { value_min_agorot: null })] });
    render(<Form today={THU} />);
    fireEvent.click(await screen.findByTestId("rescue-schedule-more"));
    expect(screen.getByTestId("rescue-schedule-worth").value).toBe("");
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][1]).toMatchObject({ value_min_agorot: null });
  });

  it("a day in the list toggles its skip", async () => {
    get.mockResolvedValue({ data: [row({}, { weekdays: FRIDAY })] });
    render(<Form today={THU} />);
    fireEvent.click(await screen.findByTestId("rescue-schedule-upcoming-toggle"));
    const [first] = screen.getAllByTestId("rescue-schedule-upcoming-day");
    expect(first.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(first);
    await waitFor(() => expect(put).toHaveBeenCalledWith(`/producers/me/rescue/locations/${L1}/schedule/skips/2026-12-18`));
  });

  it("a response of the wrong shape says the page could not load, and «נסו שוב» loads it again", async () => {
    get.mockResolvedValueOnce({ data: [{ producer_location_id: "not-a-uuid" }] }).mockResolvedValue({ data: [row()] });
    render(<Form today={THU} />);
    expect(await screen.findByText(s.failed)).toBeTruthy();
    expect(screen.queryByTestId("rescue-schedule-save")).toBeNull();
    fireEvent.click(screen.getByTestId("rescue-schedule-reload"));
    expect(await screen.findByTestId("rescue-schedule-save")).toBeTruthy();
    expect(screen.queryByText(s.failed)).toBeNull();
  });

  it("a server refusal is shown in Hebrew", async () => {
    get.mockResolvedValue({ data: [row()] });
    put.mockRejectedValue({ response: { data: { detail: "האזור עוד לא פתוח לסלים" } } });
    render(<Form today={THU} />);
    fireEvent.click(await screen.findByTestId("rescue-schedule-save"));
    expect((await screen.findByTestId("rescue-schedule-note")).textContent).toBe("האזור עוד לא פתוח לסלים");
  });
});
