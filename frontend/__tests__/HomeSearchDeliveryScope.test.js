import { describe, expect, it } from "vitest";
import { homeSearchDeliveryScope, scopedHomeSearchHref } from "@/lib/filter-url";

describe("home search retains supported delivery scope", () => {
  it("carries city and distinct weekdays into the destination vocabulary", () => {
    const home = new URLSearchParams({ city: "חיפה", delivery: "1", extra: "hidden" });
    for (const day of ["חמישי", "שישי", "שישי", "not-a-day"]) home.append("day", day);
    const url = new URL(scopedHomeSearchHref("לחם מחמצת", homeSearchDeliveryScope(home)), "https://local.example");
    expect(url.pathname).toBe("/producers");
    expect([...url.searchParams]).toEqual([
      ["q", "לחם מחמצת"], ["city", "חיפה"], ["delivery_days", "חמישי"], ["delivery_days", "שישי"],
    ]);
  });
  it("keeps general delivery without inventing a city or saving days without city", () => {
    expect(scopedHomeSearchHref("bread", homeSearchDeliveryScope("delivery=1&day=שישי"))).toBe("/producers?q=bread&has_delivery=1");
  });
});
