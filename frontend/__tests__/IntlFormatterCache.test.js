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

  it("formatEventDate prints what toLocaleDateString printed, style options and undefined keys included", async () => {
    const { formatEventDate } = await import("@/lib/format-date");
    const iso = "2026-12-09T10:00:00Z";
    const cases = [{ dateStyle: "short" }, { year: undefined, hour: "numeric" }, { day: "numeric" }, {}, { weekday: "long", day: "numeric", month: "long" }];
    for (const o of cases) {
      // MEH-4124 follow-up (20/12): an instant is printed in Israel time, so
      // the oracle names the zone too.
      // MEH-4467: English digits are day first; a month in words keeps en-US.
      const tag = "month" in o ? "en-US" : "en-GB";
      // eslint-disable-next-line no-restricted-syntax -- the old call, as the oracle
      expect(formatEventDate(iso, "en", o)).toBe(new Date(iso).toLocaleDateString(tag, { ...o, timeZone: "Asia/Jerusalem" }));
    }
  });

  it("the numeric Hebrew collator sorts 2 before 10, as localeCompare did", async () => {
    const { collator } = await import("@/lib/intl-cache");
    expect(["א10", "א2"].sort(collator("he", { numeric: true }).compare)).toEqual(["א2", "א10"]);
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
    expect(formatPrice(1234.5)).toBe((1234.5).toLocaleString("he-IL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "\u00A0₪");
    const cities = ["תל אביב-יפו", "אשדוד", "באר שבע", "חיפה", "ירושלים"];
    expect([...cities].sort(collator("he").compare)).toEqual([...cities].sort((a, b) => a.localeCompare(b, "he")));
  });
});

describe("use-israel-today: one timer for every card", () => {
  it("fifty components reading the day and the minute share one timer", async () => {
    const { render, act } = await import("@testing-library/react");
    const { createElement } = await import("react");
    const { default: useIsraelToday, useNow } = await import("@/lib/use-israel-today");
    const spy = vi.spyOn(globalThis, "setTimeout");
    function Card() {
      useIsraelToday();
      useNow();
      return null;
    }
    const kids = Array.from({ length: 50 }, (_, i) => createElement(Card, { key: i }));
    const view = render(createElement("div", null, kids));
    // The timer waits for the start of the next minute, so its delay varies;
    // it is told apart from React's own timers by the function it calls.
    expect(spy.mock.calls.filter(([fn]) => /notifyDayListeners/.test(String(fn)))).toHaveLength(1);
    act(() => view.unmount());
  });
});

describe("intl-cache: a first URL segment that is not a language (MEH-4467, 23/12)", () => {
  // /.well-known/mcp and /api_v1/mcp answered 500: the layout's 404 renders
  // beside the page, and the page's formatter threw «Incorrect locale
  // information provided» on params.locale first.
  it.each([".well-known", "api_v1", ".zz", ""])("«%s» prints what the default language prints, and does not throw", async (segment) => {
    const { pageUpdated } = await import("@/lib/page-dates");
    const { formatAiAssistants } = await import("@/lib/ai-assistants");
    const { MARKET } = await import("@/lib/site-region");
    const { numberFormat, listFormat, collator } = await import("@/lib/intl-cache");
    expect(pageUpdated("about", segment)).toBe(pageUpdated("about", "he"));
    expect(formatAiAssistants(segment)).toContain("ו-");
    expect(numberFormat(segment).format(2540)).toBe(numberFormat(MARKET.locale).format(2540));
    expect(listFormat(segment).format(["א", "ב"])).toBe(listFormat(MARKET.locale).format(["א", "ב"]));
    expect(collator(segment, { numeric: true }).compare("א2", "א10")).toBeLessThan(0);
  });

  it("hundreds of made-up segments do not grow the store without end", () => {
    const first = dateTimeFormat("en-GB");
    for (let i = 0; i < 600; i++) dateTimeFormat(`.scan${i}`);
    // the store started over on the way, so the early formatter was let go
    expect(dateTimeFormat("en-GB")).not.toBe(first);
  });

  it("a real locale is passed through unchanged", async () => {
    const { pageUpdated } = await import("@/lib/page-dates");
    expect(pageUpdated("about", "en")).toMatch(/^[A-Z][a-z]+ \d{4}$/);
    expect(dateTimeFormat("en-GB").resolvedOptions().locale).toBe("en-GB");
  });
});
