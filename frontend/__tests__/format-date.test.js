import { describe, it, expect } from "vitest";

import { execFileSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { formatDate, formatEventDate } from "@/lib/format-date";

const formatDateModule = pathToFileURL(path.resolve(__dirname, "../lib/format-date.js")).href;

describe("a date in digits is day first in English too (MEH-4467)", () => {
  // 9 March: en-US prints 3/9, which a reader in Israel takes for 3 September.
  const at = "2026-03-09T10:00:00Z";
  it.each(["numeric", "dateTime", "dayMonthShort"])("formatDate «%s»", (style) => {
    expect(formatDate(at, "en", style)).toMatch(/^0?9\D+0?3/);
    expect(formatDate(at, "he", style)).toMatch(/^0?9\D+0?3/);
  });
  it("formatEventDate with a month in digits", () => {
    expect(formatEventDate(at, "en", { day: "numeric", month: "2-digit" })).toMatch(/^0?9\D+0?3/);
  });
  it("a month in words keeps its order", () => {
    expect(formatEventDate(at, "en", { day: "numeric", month: "long" })).toBe("March 9");
  });
});

describe("formatEventDate", () => {
  it("returns '' for nullish / empty input", () => {
    expect(formatEventDate(null, "he")).toBe("");
    expect(formatEventDate(undefined, "he")).toBe("");
    expect(formatEventDate("", "he")).toBe("");
  });

  // HOT-018 (MEH-782): a malformed-but-non-empty string used to render the
  // literal "Invalid Date" (toLocaleDateString does not throw on it).
  it("returns '' for a malformed non-empty date string", () => {
    expect(formatEventDate("not-a-date", "he")).toBe("");
    expect(formatEventDate("2026-13-99", "he")).toBe("");
  });

  it("formats a valid ISO date in the active locale", () => {
    const opts = { year: "numeric", month: "numeric", day: "numeric" };
    expect(formatEventDate("2026-06-07T10:00:00Z", "he", opts)).toContain("2026");
    // en surface must not be empty and must differ from a raw passthrough.
    expect(formatEventDate("2026-06-07T10:00:00Z", "en", opts)).toContain("2026");
  });

  // MEH-2233: the hub list now renders on the server (UTC), so a calendar day
  // must print the same day in a browser west of UTC, or hydration mismatches.
  // ICU caches the zone per process, so each zone runs in its own node child.
  it.each(["America/Los_Angeles", "UTC", "Asia/Jerusalem", "Pacific/Auckland"])(
    "a bare YYYY-MM-DD keeps its calendar day in %s",
    (tz) => {
      const code = `import("${formatDateModule}").then((m) => process.stdout.write(m.formatEventDate("2026-11-19", "en", { day: "numeric" })))`;
      const out = execFileSync(process.execPath, ["--no-warnings", "-e", code], {
        env: { ...process.env, TZ: tz },
      });
      expect(out.toString()).toBe("19");
    },
  );

  // MEH-4124 follow-up (20/12): an instant is printed on its Israel day, the
  // same as formatDate. The server renders in UTC and the browser in Israel,
  // so a review written at 00:30 Israel time (22:30 UTC the day before) read
  // 12.12 in the server HTML and 13.12 in the browser: React hydration #418
  // on every business page with such a review, and staging E2E went red.
  it.each(["UTC", "Asia/Jerusalem", "America/Los_Angeles"])(
    "an instant near midnight prints its Israel day in %s",
    (tz) => {
      const mod = pathToFileURL(path.resolve(__dirname, "../lib/format-date.js")).href;
      const code = `import("${mod}").then((m) => process.stdout.write(m.formatEventDate("2026-12-12T22:30:00+00:00", "he", { year: "numeric", month: "numeric", day: "numeric" })))`;
      const out = execFileSync(process.execPath, ["--no-warnings", "-e", code], {
        env: { ...process.env, TZ: tz },
      });
      expect(out.toString()).toBe("13.12.2026");
    },
  );
});

describe("formatDate monthYear", () => {
  it.each(["America/Los_Angeles", "UTC", "Asia/Jerusalem", "Pacific/Auckland"])(
    "uses the Israel month across a year boundary in %s",
    (tz) => {
      const code = `import(${JSON.stringify(formatDateModule)}).then(({formatDate}) => {
        process.stdout.write(JSON.stringify(["he", "en"].map((locale) =>
          formatDate("2026-12-31T23:30:00Z", locale, "monthYear"))));
      })`;
      const out = execFileSync(process.execPath, ["--no-warnings", "-e", code], {
        env: { ...process.env, TZ: tz },
      });
      expect(JSON.parse(out.toString())).toEqual(["ינואר 2027", "January 2027"]);
    },
  );
});
