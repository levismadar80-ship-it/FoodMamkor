// MEH-4443: «סוף השבוע» on /events follows the market's weekend (MARKET.weekend).
// Israel's Friday–Saturday is covered by EventsDateChips.test.jsx; here a
// Saturday–Sunday market proves the filter reads the table, not a constant.
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/site-region", async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, MARKET: { ...real.MARKET, weekend: [6, 0] } };
});

const { matchesWhen } = await import("@/lib/event-date-filter");

// 2026-11-18 is a Wednesday; Fri 20, Sat 21, Sun 22, Mon 23.
describe("matchesWhen weekend in a Saturday–Sunday market", () => {
  it("from a weekday: the coming Saturday and Sunday, not Friday", () => {
    const today = "2026-11-18";
    expect(matchesWhen("2026-11-20", "weekend", today)).toBe(false);
    expect(matchesWhen("2026-11-21", "weekend", today)).toBe(true);
    expect(matchesWhen("2026-11-22", "weekend", today)).toBe(true);
    expect(matchesWhen("2026-11-23", "weekend", today)).toBe(false);
  });

  it("on the Saturday: today and tomorrow (the run crosses the week's end)", () => {
    const today = "2026-11-21";
    expect(matchesWhen("2026-11-21", "weekend", today)).toBe(true);
    expect(matchesWhen("2026-11-22", "weekend", today)).toBe(true);
    expect(matchesWhen("2026-11-28", "weekend", today)).toBe(false); // next week's
  });

  it("on the Sunday: today only", () => {
    expect(matchesWhen("2026-11-22", "weekend", "2026-11-22")).toBe(true);
    expect(matchesWhen("2026-11-28", "weekend", "2026-11-22")).toBe(false);
  });
});
