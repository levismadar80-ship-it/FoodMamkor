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

describe("intl-cache: numbers", () => {
  // A spy sees `new Intl.X(...)` only. `toLocaleString(locale, …)` and
  // `localeCompare(b, locale)` build their formatter inside the engine, out
  // of a spy's sight; formatPrice and the city sorts moved off them in the
  // same change, and are pinned here by their output only.
  it("formatCompact builds no number formatter after the first", async () => {
    const { formatCompact } = await import("@/lib/format");
    formatCompact(2540, "he");
    const spy = vi.spyOn(Intl, "NumberFormat");
    for (let i = 0; i < 50; i++) formatCompact(2540 + i, "he");
    expect(spy).toHaveBeenCalledTimes(0);
  });

  it("formatPrice and a Hebrew sort give the same answers as before", async () => {
    const { formatPrice } = await import("@/lib/utils");
    const { collator } = await import("@/lib/intl-cache");
    expect(formatPrice(1234.5)).toBe((1234.5).toLocaleString("he-IL", { maximumFractionDigits: 2 }) + "₪");
    const cities = ["תל אביב-יפו", "אשדוד", "באר שבע", "חיפה", "ירושלים"];
    expect([...cities].sort(collator("he").compare)).toEqual([...cities].sort((a, b) => a.localeCompare(b, "he")));
  });
});

describe("use-israel-today: one timer for every card", () => {
  it("fifty components reading the day and the minute share one interval", async () => {
    const { render, act } = await import("@testing-library/react");
    const { createElement } = await import("react");
    const { default: useIsraelToday, useNow } = await import("@/lib/use-israel-today");
    const spy = vi.spyOn(globalThis, "setInterval");
    function Card() {
      useIsraelToday();
      useNow();
      return null;
    }
    const kids = Array.from({ length: 50 }, (_, i) => createElement(Card, { key: i }));
    const view = render(createElement("div", null, kids));
    expect(spy.mock.calls.filter(([, ms]) => ms === 60_000)).toHaveLength(1);
    act(() => view.unmount());
  });
});
