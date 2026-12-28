import { describe, expect, it } from "vitest";
import { scopedCityShortcuts } from "@/components/LocationQuickActions";

describe("city shortcuts for a scoped feed", () => {
  const labels = (cities, saved) => scopedCityShortcuts(cities, saved).map((entry) => entry.canonical);

  it("does not suggest arbitrary cities when there is no supply or saved city", () => {
    expect(labels([], null)).toEqual([]);
  });

  it("offers the saved city first, then actual result cities; distinct and capped", () => {
    expect(labels([" חיפה ", "זכרון יעקב", "", "תל אביב", "יבנה"], "זכרון יעקב"))
      .toEqual(["זכרון יעקב", "חיפה", "תל אביב"]);
    expect(labels(["זכרון יעקב", null, "זכרון יעקב"], null)).toEqual(["זכרון יעקב"]);
  });
});
