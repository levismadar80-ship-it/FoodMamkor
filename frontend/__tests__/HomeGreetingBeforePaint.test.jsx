/**
 * Small delight 7 (07/12/2026) — the home hero greeting is picked before the
 * first paint by the inline flags script (data-greeting on <html>), so the
 * line is right from the first frame and never changes after load.
 *
 * The script cannot import lib/hebrew-holidays.js, so it carries its own copy
 * of the holiday rules. This test holds the copy to the module over two whole
 * Hebrew years, day by day, and pins the hour bands at their edges.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PREHYDRATION_FLAGS_SCRIPT } from "@/lib/prehydration-flags-inline";
import { holidayDatesOn } from "@/lib/hebrew-holidays";
import { GREETING_KEYS } from "@/app/[locale]/home/HomeHero";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

const html = document.documentElement;
const runScript = () => new Function(PREHYDRATION_FLAGS_SCRIPT)();
const greetingAt = (instant) => {
  vi.setSystemTime(instant);
  html.removeAttribute("data-greeting");
  runScript();
  return html.getAttribute("data-greeting");
};

// Which greeting each holiday of lib/hebrew-holidays.js gets.
const HOLIDAY_GREETING = {
  rosh_hashana: "shana_tova",
  sukkot: "chag",
  chanuka: "chanuka",
  tu_bishvat: "tu_bishvat",
  purim: "purim",
  pesach: "chag",
  shavuot: "chag",
};

/** The oracle: the holiday module, read independently of the script. */
function expectedHoliday(iso) {
  const dates = holidayDatesOn(iso);
  for (const [key, { start, end }] of Object.entries(dates)) {
    if (start <= iso && iso <= end) return HOLIDAY_GREETING[key];
  }
  return null;
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  html.removeAttribute("data-greeting");
});

describe("data-greeting: holidays match lib/hebrew-holidays.js", () => {
  it("every day from 15/08/2026 to 14/08/2028 at 09:30 (+02:00)", () => {
    const mismatches = [];
    let holidayDays = 0;
    const from = Date.UTC(2026, 7, 15);
    for (let i = 0; i < 730; i++) {
      const iso = new Date(from + i * 86400000).toISOString().slice(0, 10);
      // 07:30 UTC is 09:30 or 10:30 in Israel: same date, all year.
      const got = greetingAt(new Date(`${iso}T07:30:00Z`));
      const holiday = expectedHoliday(iso);
      if (holiday) holidayDays += 1;
      // Sapir 13/12: an ordinary day has no greeting.
      const want = holiday ?? null;
      if (got !== want) mismatches.push(`${iso}: got ${got}, want ${want}`);
    }
    expect(mismatches).toEqual([]);
    // Two years of the seven holidays: 2 × (3 + 9 + 8 + 1 + 1 + 8 + 2) days.
    expect(holidayDays).toBe(64);
  });

  it("a holiday greets at night too (first night of Chanuka 5787, 23:30)", () => {
    // 25 Kislev 5787 = 5/12/2026.
    expect(greetingAt(new Date("2026-12-05T23:30:00+02:00"))).toBe("chanuka");
    expect(greetingAt(new Date("2026-12-04T23:30:00+02:00"))).toBe(null);
  });
});

describe("data-greeting: an ordinary day has none, at any hour (Sapir 13/12)", () => {
  // 10/11/2026 (+02:00) and 07/07/2026 (+03:00): ordinary days. The old
  // morning / afternoon / evening bands (05, 12, 17, 22) are the edges.
  it.each([
    ["2026-11-10", "+02:00"],
    ["2026-07-07", "+03:00"],
  ])("%s edges", (day, offset) => {
    const at = (hm) => greetingAt(new Date(`${day}T${hm}:00${offset}`));
    const hours = ["04:59", "05:00", "11:59", "12:00", "16:59", "17:00", "21:59", "22:00", "00:30"];
    expect(hours.map(at)).toEqual(hours.map(() => null));
  });
});

describe("every greeting the script can set has words and a CSS rule", () => {
  it("messages: he and en carry each key", () => {
    for (const key of GREETING_KEYS) {
      expect(he.home.hero.greeting[key], `he ${key}`).toBeTruthy();
      expect(en.home.hero.greeting[key], `en ${key}`).toBeTruthy();
    }
    expect(Object.keys(he.home.hero.greeting).sort()).toEqual([...GREETING_KEYS].sort());
  });

  it("the script's values are exactly GREETING_KEYS", () => {
    // Collect what the script sets across a year and the hour bands.
    const seen = new Set();
    const from = Date.UTC(2026, 7, 15);
    for (let i = 0; i < 400; i++) {
      for (const h of ["04", "09", "14", "19"]) {
        const iso = new Date(from + i * 86400000).toISOString().slice(0, 10);
        const g = greetingAt(new Date(`${iso}T${h}:30:00Z`));
        if (g) seen.add(g);
      }
    }
    expect([...seen].sort()).toEqual([...GREETING_KEYS].sort());
  });

  it("globals.css shows each word only under its own data-greeting", () => {
    // Source text on purpose: a CSS rule is not run by jsdom.
    const css = readFileSync(path.join(__dirname, "..", "app", "globals.css"), "utf8");
    for (const key of GREETING_KEYS) {
      expect(css).toContain(`html[data-greeting="${key}"] [data-greeting-word="${key}"]`);
    }
  });
});
