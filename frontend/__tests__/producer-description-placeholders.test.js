import { describe, it, expect } from "vitest";
import {
  PLACEHOLDER_SEASONS,
  getPlaceholderSeason,
} from "@/lib/producer-description-placeholders";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

// MEH-532: rotation by Date.getMonth() — 0-indexed.

describe("getPlaceholderSeason", () => {
  it("returns SPRING for month=3 (April)", () => {
    // new Date(2026, 3, 15) → April 15
    expect(getPlaceholderSeason(new Date(2026, 3, 15))).toBe("spring");
  });

  it("returns WINTER for month=0 (January)", () => {
    expect(getPlaceholderSeason(new Date(2026, 0, 15))).toBe("winter");
  });

  // MEH-1988: the month is Israel's, not the browser's or UTC's.
  //
  // This case is the whole point of the change, and it is chosen so that the
  // three candidate clocks DISAGREE — otherwise it would pass against the old
  // implementation too and prove nothing:
  //
  //   2026-02-28T23:30:00Z  ->  UTC          = 28 Feb, month 1  -> WINTER
  //                             Asia/Jerusalem = 1 Mar 01:30, month 2 -> SPRING
  //
  // vitest runs with TZ unset in CI, i.e. UTC, so the pre-MEH-1988 body
  // (`now.getMonth()`) returned WINTER here. Verified by construction: reverting
  // getPlaceholderSeason to `now.getMonth()` reds THIS case and leaves the six
  // fixed-month cases above green.
  it("MEH-1988: uses the Israel month, not UTC — 28 Feb 23:30Z is already March in Israel", () => {
    expect(getPlaceholderSeason(new Date("2026-02-28T23:30:00Z"))).toBe("spring");
  });

  // The mirror case, so the assertion above cannot pass by always returning
  // SPRING: an instant that is the SAME calendar month in both zones.
  it("MEH-1988: control — mid-month is unambiguous and still resolves by its own season", () => {
    expect(getPlaceholderSeason(new Date("2026-02-15T12:00:00Z"))).toBe("winter");
  });

  // MEH-3158: the stories moved from this module to messages/*.json. Every
  // season the picker can return must have a story in both locales, or the
  // field shows the raw key.
  it("every season it can return has a story in he.json (Hebrew) and en.json", () => {
    const hebrewLetter = /[\u0590-\u05FF]/;
    expect(PLACEHOLDER_SEASONS).toEqual(["spring", "summer", "fall", "winter"]);
    for (const season of PLACEHOLDER_SEASONS) {
      const heText = he.auth.register.producer.description_placeholder[season];
      const enText = en.auth.register.producer.description_placeholder[season];
      expect(heText.length, `he ${season}`).toBeGreaterThan(50);
      expect(hebrewLetter.test(heText), `he ${season} is Hebrew`).toBe(true);
      expect(enText.length, `en ${season}`).toBeGreaterThan(50);
      expect(hebrewLetter.test(enText), `en ${season} is not Hebrew`).toBe(false);
    }
  });
});
