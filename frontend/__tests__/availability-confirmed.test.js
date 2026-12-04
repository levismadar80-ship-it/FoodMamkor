import { describe, expect, it } from "vitest";
import {
  ASK_AFTER_DAYS,
  SHOW_FOR_DAYS,
  confirmedDaysAgo,
  publicConfirmedDays,
  shouldAskToConfirm,
} from "@/lib/availability-confirmed";

// 12:00 Israel on 3/12/2026 (UTC+2).
const NOW = new Date("2026-12-03T10:00:00Z");

describe("availability confirmed (MEH-2697)", () => {
  it("counts Israel calendar days, not 24-hour blocks", () => {
    // 23:30 Israel on 2/12 is yesterday, though only 12.5 hours ago.
    expect(confirmedDaysAgo("2026-12-02T21:30:00Z", NOW)).toBe(1);
    // 00:30 Israel on 3/12 is today, though UTC still reads 2/12.
    expect(confirmedDaysAgo("2026-12-02T22:30:00Z", NOW)).toBe(0);
  });

  it("reads no stamp, or a broken one, as never confirmed", () => {
    expect(confirmedDaysAgo(null, NOW)).toBeNull();
    expect(confirmedDaysAgo("not a date", NOW)).toBeNull();
    expect(publicConfirmedDays(null, NOW)).toBeNull();
    expect(shouldAskToConfirm(null, NOW)).toBe(true);
  });

  it("shows the stamp on the page for 29 days and hides it on day 30", () => {
    expect(SHOW_FOR_DAYS).toBe(30);
    expect(publicConfirmedDays("2026-11-04T10:00:00Z", NOW)).toBe(29);
    expect(publicConfirmedDays("2026-11-03T10:00:00Z", NOW)).toBeNull();
  });

  it("asks again from day 14", () => {
    expect(ASK_AFTER_DAYS).toBe(14);
    expect(shouldAskToConfirm("2026-11-20T10:00:00Z", NOW)).toBe(false); // 13 days
    expect(shouldAskToConfirm("2026-11-19T10:00:00Z", NOW)).toBe(true); // 14 days
  });
});
