/**
 * MEH-3060 — one way to print a date: lib/format-date.js (Israel time, one
 * locale map, an Invalid-Date guard). That pages and components do not format
 * a date themselves is the ESLint rule structural/date-format-owner
 * (eslint-rules/structural.mjs, MEH-3531); this file tests the helper.
 */
import { describe, it, expect } from "vitest";
import { formatDate } from "@/lib/format-date";

describe("MEH-3060 — dates print through lib/format-date", () => {
  it("formatDate: Israel calendar, locale map, guard", () => {
    expect(formatDate("2026-11-05", "he")).toBe("05.11.2026");
    // 23:30 UTC is already the next day in Israel
    expect(formatDate("2026-11-05T23:30:00Z", "he")).toBe("06.11.2026");
    expect(formatDate("2026-11-05", "he", "dayMonth")).toBe("5 בנובמבר");
    expect(formatDate("2026-11-05", "en", "dayMonth")).toBe("November 5");
    expect(formatDate("not a date", "he")).toBe("");
    expect(formatDate(null, "he")).toBe("");
    expect(formatDate("2026-11-05T08:07:00Z", "he", "dateTime")).toBe("05.11.2026, 10:07");
  });
});
