// MEH-4124 follow-up: CalendarView's grid is browser-local (MEH-1988), so its
// month label and day aria-labels must name the same day as the cell they sit
// on, in every zone. formatEventDate reads an instant in Israel time, so a
// local-midnight Date slips to the previous day for a viewer east of Israel
// (e.g. Auckland). The component therefore hands it the cell's YYYY-MM-DD key,
// which format-date.test.js shows prints as that day in UTC, Jerusalem and
// Los Angeles alike. vitest runs in worker threads, where TZ can't be changed,
// so this test pins the contract at the call: every label is built from a key.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key, opts) => (key === "events_count" ? `${opts?.count ?? 0} events` : key),
  useLocale: () => "he",
}));

const calls = [];
vi.mock("@/lib/format-date", async (orig) => {
  const real = await orig();
  return {
    ...real,
    formatEventDate: (iso, ...rest) => {
      calls.push(iso);
      return real.formatEventDate(iso, ...rest);
    },
  };
});

import CalendarView from "@/components/CalendarView";

beforeEach(() => {
  calls.length = 0;
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 5, 10, 12));
});
afterEach(() => vi.useRealTimers());

describe("CalendarView labels name the grid's own day (MEH-4124)", () => {
  it("month label and every day cell are formatted from a YYYY-MM-DD key, never a Date", () => {
    render(<CalendarView items={[]} renderItem={() => null} />);
    // 2 month labels + 30 June cells
    expect(calls.length).toBeGreaterThanOrEqual(32);
    const notKeys = calls.filter((c) => !(typeof c === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c)));
    expect(notKeys).toEqual([]);
    expect(calls).toContain("2026-06-01");
    expect(calls).toContain("2026-06-30");
  });
});
