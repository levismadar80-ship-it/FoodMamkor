// Holiday/vacation range on the rescue schedule page: the skipped days are
// grouped into runs, and «להחזיר» sends that run back with skip:false.
import { describe, it, expect } from "vitest";
import { skippedRuns } from "@/components/dashboard/RescueScheduleForm";

const row = (skip_dates) => ({ producer_location_id: "p", schedule: { skip_dates } });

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
});
