/**
 * Surprise-bag routine: a weekday with its own pickup hours or number of bags.
 * Cells: no day picked (block hidden) / days picked, no rows / one row / many
 * rows; a row's day unticked; the strip line for tomorrow with and without a
 * row of its own. Dates come from a fixed Thursday passed as `today`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

import { renderHe as render } from "./helpers/render-with-he";
import he from "../messages/he.json";
import { routinePlan } from "@/lib/rescue";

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

const { default: Form, routineBody } = await import("@/components/dashboard/RescueScheduleForm");
const { default: Strip } = await import("@/components/dashboard/RescueScheduleStrip");

const s = he.rescue.schedule;
const THU = "2026-12-10";
const FRIDAY = 32;
const SUNDAY = 1;
const L1 = "11111111-1111-4111-8111-111111111111";
const sched = (over = {}) => ({
  weekdays: 127, pickup_start: "18:00", pickup_end: "20:00", cancel_minutes: 60, qty: 4,
  price_agorot: 1500, value_min_agorot: null, value_max_agorot: null, paused: false, skip_dates: [], day_hours: [], ...over,
});
const point = (over = {}) => ({
  producer_location_id: L1, label: "הסניף בכרמל", address: "הנשיא 1", city: "חיפה",
  exact: true, publishing: true, closed_days: [], schedule: sched(), ...over,
});
const FRI_ROW = { weekday: FRIDAY, pickup_start: "12:00", pickup_end: "13:30", qty: 7 };

beforeEach(() => {
  get.mockReset();
  put.mockReset().mockImplementation((url, body) => Promise.resolve({ data: point({ schedule: sched(body) }) }));
});

describe("routinePlan", () => {
  it("is the routine's line on a day with no row, and the row's on its day", () => {
    const schedule = sched({ day_hours: [FRI_ROW] });
    expect(routinePlan(schedule, SUNDAY)).toEqual({ pickup_start: "18:00", pickup_end: "20:00", qty: 4 });
    expect(routinePlan(schedule, FRIDAY)).toEqual({ pickup_start: "12:00", pickup_end: "13:30", qty: 7 });
  });

  it("reads a routine saved before day_hours existed", () => {
    const { day_hours: _, ...old } = sched();
    expect(routinePlan(old, FRIDAY).qty).toBe(4);
  });
});

describe("«יום עם שעות או כמות אחרות» on a point", () => {
  it("is hidden until a day is picked", async () => {
    get.mockResolvedValue({ data: [point({ schedule: null })] });
    render(<Form today={THU} />);
    await screen.findAllByTestId("rescue-schedule-point");
    expect(screen.queryByTestId("rescue-day-hours")).toBeNull();
  });

  it("no rows: offers every picked day; adding Friday starts from the routine's line and saves it", async () => {
    get.mockResolvedValue({ data: [point()] });
    render(<Form today={THU} />);
    const block = await screen.findByTestId("rescue-day-hours");
    expect(within(block).queryByTestId("rescue-day-hours-row")).toBeNull();
    const add = within(block).getByTestId("rescue-day-hours-add");
    expect(within(add).getAllByRole("option")).toHaveLength(8); // «בוחרים יום» + seven days
    fireEvent.change(add, { target: { value: String(FRIDAY) } });
    const row = within(block).getByTestId("rescue-day-hours-row");
    expect(row.textContent).toContain("שישי");
    expect(within(row).getByTestId("rescue-day-hours-qty").value).toBe("4");
    fireEvent.change(within(row).getByTestId("rescue-day-hours-qty"), { target: { value: "7" } });
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][1].day_hours).toEqual([{ weekday: FRIDAY, pickup_start: "18:00", pickup_end: "20:00", qty: 7 }]);
  });

  it("many rows: lists them by weekday, and a day with a row is not offered again", async () => {
    get.mockResolvedValue({ data: [point({ schedule: sched({ day_hours: [{ ...FRI_ROW, weekday: SUNDAY }, FRI_ROW] }) })] });
    render(<Form today={THU} />);
    const block = await screen.findByTestId("rescue-day-hours");
    expect(within(block).getAllByTestId("rescue-day-hours-row").map((r) => r.querySelector("p").textContent)).toEqual(["ראשון", "שישי"]);
    expect(within(within(block).getByTestId("rescue-day-hours-add")).getAllByRole("option")).toHaveLength(6);
  });

  it("«להסיר» drops the row from the save", async () => {
    get.mockResolvedValue({ data: [point({ schedule: sched({ day_hours: [FRI_ROW] }) })] });
    render(<Form today={THU} />);
    const block = await screen.findByTestId("rescue-day-hours");
    fireEvent.click(within(block).getByTestId("rescue-day-hours-remove"));
    expect(within(block).queryByTestId("rescue-day-hours-row")).toBeNull();
    fireEvent.click(screen.getByTestId("rescue-schedule-save"));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][1].day_hours).toEqual([]);
  });

  it("unticking a day drops its row", async () => {
    get.mockResolvedValue({ data: [point({ schedule: sched({ day_hours: [FRI_ROW] }) })] });
    render(<Form today={THU} />);
    const block = await screen.findByTestId("rescue-day-hours");
    expect(within(block).getAllByTestId("rescue-day-hours-row")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("rescue-schedule-day-5")); // Friday chip
    await waitFor(() => expect(within(screen.getByTestId("rescue-day-hours")).queryByTestId("rescue-day-hours-row")).toBeNull());
  });

  it("a copy to the other points carries the day rows", () => {
    expect(routineBody(sched({ day_hours: [FRI_ROW] })).day_hours).toEqual([FRI_ROW]);
  });
});

describe("the strip line for tomorrow", () => {
  it("shows Friday's own hours and bags when Friday has a row", async () => {
    get.mockResolvedValue({ data: [point({ schedule: sched({ day_hours: [FRI_ROW] }) })] });
    render(<Strip today={THU} />);
    const line = await screen.findByTestId("rescue-schedule-line");
    expect(line.textContent).toContain("12:00");
    expect(line.textContent).toContain("13:30");
    expect(line.textContent).toContain("7");
    expect(line.textContent).not.toContain("18:00");
  });

  it("shows the routine's line when tomorrow has no row", async () => {
    get.mockResolvedValue({ data: [point({ schedule: sched({ day_hours: [{ ...FRI_ROW, weekday: SUNDAY }] }) })] });
    render(<Strip today={THU} />);
    const line = await screen.findByTestId("rescue-schedule-line");
    expect(line.textContent).toContain("18:00");
  });
});

describe("a day row the save would refuse", () => {
  it("turns save off while the day's window ends before it starts, and names the day on its remove button", async () => {
    get.mockResolvedValue({ data: [point({ schedule: sched({ day_hours: [{ ...FRI_ROW, pickup_start: "14:00", pickup_end: "13:30" }] }) })] });
    render(<Form today={THU} />);
    const block = await screen.findByTestId("rescue-day-hours");
    expect(screen.getByTestId("rescue-schedule-save").disabled).toBe(true);
    expect(within(block).getByTestId("rescue-day-hours-remove").getAttribute("aria-label")).toBe(`${s.day_hours_remove} שישי`);
    expect(within(block).getByRole("group", { name: "שישי" })).toBeTruthy();
  });

  it("a saved form with typed numbers is not «unsaved»: the copy button stays on", async () => {
    const other = point({ producer_location_id: "22222222-2222-4222-8222-222222222222", label: "הדוכן", schedule: null });
    get.mockResolvedValue({ data: [point({ schedule: sched({ day_hours: [FRI_ROW] }) }), other] });
    render(<Form today={THU} />);
    const block = (await screen.findAllByTestId("rescue-day-hours"))[0];
    fireEvent.change(within(block).getByTestId("rescue-day-hours-qty"), { target: { value: "9" } });
    fireEvent.click(screen.getAllByTestId("rescue-schedule-save")[0]);
    await waitFor(() => expect(put).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId("rescue-schedule-copy").disabled).toBe(false));
  });
});
