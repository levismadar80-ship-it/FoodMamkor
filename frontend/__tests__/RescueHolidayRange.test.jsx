// Holiday/vacation range on the rescue schedule page: the skipped days are
// grouped into runs, and «להחזיר» sends that run back with skip:false.
import { describe, it, expect } from "vitest";
import { skippedRuns } from "@/components/dashboard/RescueScheduleForm";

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
