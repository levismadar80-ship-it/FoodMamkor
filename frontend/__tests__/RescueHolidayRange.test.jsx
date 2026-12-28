// Holiday/vacation range on the rescue schedule page: the skipped days are
// grouped into runs, and «להחזיר» sends that run back with skip:false.
// Cells: block hidden with 0 routines / shown with 1 / many; runs 0 / 1 /
// many; save closed (no dates) / sent; a refused range shows its error.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { pickDate } from "./helpers/pick-date";

import { renderHe as render } from "./helpers/render-with-he";
import he from "../messages/he.json";

const get = vi.fn();
const put = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({
  default: { get: (...a) => get(...a), put: (...a) => put(...a), post: vi.fn(), delete: vi.fn() },
}));

const { default: Form } = await import("@/components/dashboard/RescueScheduleForm");
const { skippedRuns } = await import("@/lib/rescue-routine");

const s = he.rescue.schedule;
const THU = "2026-12-10";
const L1 = "11111111-1111-4111-8111-111111111111";
const L2 = "22222222-2222-4222-8222-222222222222";
const sched = (over = {}) => ({
  weekdays: 127, pickup_start: "18:00", pickup_end: "20:00", cancel_minutes: 60, qty: 4,
  price_agorot: 1500, value_min_agorot: 3000, value_max_agorot: null, paused: false, skip_dates: [], ...over,
});
const point = (over = {}) => ({
  producer_location_id: L1, label: "הסניף בכרמל", address: "הנשיא 1", city: "חיפה",
  exact: true, publishing: true, closed_days: [], schedule: sched(), ...over,
});

beforeEach(() => {
  get.mockReset();
  put.mockReset();
});

/** The block is closed until its row is pressed. */
async function openHoliday() {
  const toggle = await screen.findByTestId("rescue-holiday-toggle");
  expect(screen.queryByTestId("rescue-holiday")).toBeNull();
  fireEvent.click(toggle);
  return screen.getByTestId("rescue-holiday");
}

describe("«חג או חופשה» block", () => {
  it("is hidden when no point has a routine", async () => {
    get.mockResolvedValue({ data: [point({ schedule: null })] });
    render(<Form today={THU} />);
    await screen.findByTestId("rescue-schedule-save");
    expect(screen.queryByTestId("rescue-holiday-toggle")).toBeNull();
  });

  it("one point: single-point help, no list, save off until both dates are in", async () => {
    get.mockResolvedValue({ data: [point()] });
    render(<Form today={THU} />);
    const block = await openHoliday();
    expect(within(block).getByText(s.holiday_help)).toBeTruthy();
    expect(within(block).queryByTestId("rescue-holiday-list")).toBeNull();
    expect(within(block).getByTestId("rescue-holiday-save").disabled).toBe(true);
    pickDate(within(block).getByTestId("rescue-holiday-from"), "2026-12-11");
    expect(within(block).getByTestId("rescue-holiday-save").disabled).toBe(true); // tomorrow is the strip's
  });

  it("many points: sends the range once and shows every point's new skips as one run", async () => {
    get.mockResolvedValue({ data: [point(), point({ producer_location_id: L2, label: "הדוכן" })] });
    const after = (id) => point({ producer_location_id: id, schedule: sched({ skip_dates: ["2026-12-20", "2026-12-21"] }) });
    put.mockResolvedValue({ data: [after(L1), after(L2)] });
    render(<Form today={THU} />);
    const block = await openHoliday();
    expect(within(block).getByText(s.holiday_help_many)).toBeTruthy();
    pickDate(within(block).getByTestId("rescue-holiday-from"), "2026-12-20");
    pickDate(within(block).getByTestId("rescue-holiday-to"), "2026-12-21");
    fireEvent.click(within(block).getByTestId("rescue-holiday-save"));
    await waitFor(() => expect(within(block).getByTestId("rescue-holiday-note").textContent).toBe(s.holiday_saved));
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith("/producers/me/rescue/schedules/skip-range", { start: "2026-12-20", end: "2026-12-21", skip: true });
    expect(within(block).getAllByTestId("rescue-holiday-run").map((r) => r.textContent)).toEqual([`20/12–21/12${s.holiday_bring_back}`]);
  });

  it("«להחזיר» sends that run back with skip:false and the row goes away", async () => {
    get.mockResolvedValue({ data: [point({ schedule: sched({ skip_dates: ["2026-12-20", "2026-12-30"] }) })] });
    put.mockResolvedValue({ data: [point({ schedule: sched({ skip_dates: ["2026-12-30"] }) })] });
    render(<Form today={THU} />);
    const block = await openHoliday();
    expect(within(block).getAllByTestId("rescue-holiday-run")).toHaveLength(2);
    fireEvent.click(within(block).getAllByTestId("rescue-holiday-bring-back")[0]);
    await waitFor(() => expect(within(block).getAllByTestId("rescue-holiday-run")).toHaveLength(1));
    expect(put).toHaveBeenCalledWith("/producers/me/rescue/schedules/skip-range", { start: "2026-12-20", end: "2026-12-20", skip: false });
  });

  it("shows the server's reason when the range is refused", async () => {
    get.mockResolvedValue({ data: [point()] });
    put.mockRejectedValue({ response: { data: { detail: "אפשר לקבוע חג או חופשה עד ארבעה חודשים קדימה" } } });
    render(<Form today={THU} />);
    const block = await openHoliday();
    pickDate(within(block).getByTestId("rescue-holiday-from"), "2026-12-20");
    pickDate(within(block).getByTestId("rescue-holiday-to"), "2026-12-21");
    fireEvent.click(within(block).getByTestId("rescue-holiday-save"));
    await waitFor(() => expect(within(block).getByTestId("rescue-holiday-note").textContent).toBe("אפשר לקבוע חג או חופשה עד ארבעה חודשים קדימה"));
  });
});

const row = (skip_dates, weekdays = 127) => ({ producer_location_id: "p", schedule: { skip_dates, weekdays } });

describe("skippedRuns", () => {
  it("joins consecutive days of every point into one run, and keeps a gap apart", () => {
    const rows = [row(["2026-12-10", "2026-12-11"]), row(["2026-12-12", "2026-12-20"])];
    expect(skippedRuns(rows, "2026-12-07")).toEqual([
      { start: "2026-12-10", end: "2026-12-12" },
      { start: "2026-12-20", end: "2026-12-20" },
    ]);
  });

  it("leaves out tomorrow (the strip's) and past days", () => {
    const rows = [row(["2026-12-06", "2026-12-08", "2026-12-09"])];
    expect(skippedRuns(rows, "2026-12-07")).toEqual([{ start: "2026-12-09", end: "2026-12-09" }]);
  });

  it("returns no run when nothing is skipped", () => {
    expect(skippedRuns([row([]), { producer_location_id: "q", schedule: null }], "2026-12-07")).toEqual([]);
  });

  it("crosses a month end", () => {
    expect(skippedRuns([row(["2026-12-31", "2027-01-01"])], "2026-12-07")).toEqual([{ start: "2026-12-31", end: "2027-01-01" }]);
  });

  it("keeps one run across days no point works on (Sunday + Wednesday routine)", () => {
    // 2026-12-13 Sun, 16 Wed, 20 Sun, 23 Wed: weekday bits Sunday 1 + Wednesday 8.
    const rows = [row(["2026-12-13", "2026-12-16", "2026-12-20", "2026-12-23"], 1 | 8)];
    expect(skippedRuns(rows, "2026-12-07")).toEqual([{ start: "2026-12-13", end: "2026-12-23" }]);
  });

  it("splits when a worked day in between is not skipped", () => {
    // 2026-12-20 Sun is worked and not skipped.
    const rows = [row(["2026-12-13", "2026-12-16", "2026-12-23"], 1 | 8)];
    expect(skippedRuns(rows, "2026-12-07")).toEqual([
      { start: "2026-12-13", end: "2026-12-16" },
      { start: "2026-12-23", end: "2026-12-23" },
    ]);
  });
});
