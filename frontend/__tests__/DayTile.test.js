// MEH-4600: the order sheet's day tile, the short weekday above the date.
import { describe, expect, it } from "vitest";
import { dayTile } from "@/lib/product-orders";

describe("dayTile", () => {
  // 22:30Z on 15/12 is already 16/12 on the Israel clock (00:30, UTC+2).
  const late = "2026-12-15T22:30:00Z";

  it("names today and tomorrow on the Israel clock, not the UTC one", () => {
    expect(dayTile(late, { locale: "he", today: "2026-12-16" })).toEqual({ weekday: "ד׳", date: "16.12", rel: "today" });
    expect(dayTile(late, { locale: "he", today: "2026-12-15" })).toEqual({ weekday: "ד׳", date: "16.12", rel: "tomorrow" });
  });

  it("any other day keeps its short weekday, without «יום»", () => {
    expect(dayTile("2026-12-18T08:00:00Z", { locale: "he", today: "2026-12-15" })).toEqual({ weekday: "ו׳", date: "18.12", rel: null });
  });

  it("tomorrow crosses a month end", () => {
    expect(dayTile("2027-01-01T08:00:00Z", { locale: "he", today: "2026-12-31" }).rel).toBe("tomorrow");
  });

  it("English gets the English short weekday", () => {
    expect(dayTile("2026-12-18T08:00:00Z", { locale: "en", today: "2026-12-15" }).weekday).toBe("Fri");
  });

  it("an unreadable time gives an empty tile, not a crash", () => {
    expect(dayTile("nope", { locale: "he", today: "2026-12-15" })).toEqual({ weekday: "", date: "", rel: null });
  });
});
