/**
 * MEH-4167 — a list formats its dates with formatters built once.
 *
 * Back to /producers built 282 Intl.DateTimeFormat objects (258 from
 * calendarDayIn), and on Safari that work held the page's first frame after a
 * swipe Back (scripts/ios-sim/swipe_host.py, 09/12). Building a formatter is
 * the expensive part; formatting with a built one is cheap (MDN).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { dateTimeFormat } from "@/lib/intl-cache";
import { calendarDayIn, israelToday } from "@/lib/israel-date";
import { israelNowParts } from "@/lib/order-window-status";
import { formatDate } from "@/lib/format-date";

afterEach(() => vi.restoreAllMocks());

describe("intl-cache", () => {
  it("returns one formatter for the same locale and options, another for other options", () => {
    const a = dateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric" });
    expect(dateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric" })).toBe(a);
    expect(dateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric" })).not.toBe(a);
    expect(dateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", year: "numeric" })).not.toBe(a);
  });

  it("an unknown time zone throws on every call (nothing is cached)", () => {
    expect(() => dateTimeFormat("en-CA", { timeZone: "Mars/Olympus" })).toThrow(RangeError);
    expect(() => dateTimeFormat("en-CA", { timeZone: "Mars/Olympus" })).toThrow(RangeError);
  });

  it("a hundred cards' worth of date reads build no new formatter after the first", () => {
    // warm: the first call of each builds its formatter
    const now = new Date("2026-12-09T22:30:00Z");
    israelToday(now);
    israelNowParts(now);
    formatDate("2026-12-09", "he");
    const spy = vi.spyOn(Intl, "DateTimeFormat");
    for (let i = 0; i < 100; i++) {
      israelToday(now);
      calendarDayIn("Asia/Jerusalem", now);
      israelNowParts(now);
      formatDate("2026-12-09", "he");
    }
    expect(spy).toHaveBeenCalledTimes(0);
    // and the answers are still the Israel ones (22:30 UTC is the 10th there)
    expect(israelToday(now)).toBe("2026-12-10");
    expect(israelNowParts(now).dayIndex).toBe(4);
  });
});
