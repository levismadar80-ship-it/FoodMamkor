import { describe, it, expect } from "vitest";

import { formatEventDate } from "@/lib/format-date";
import { groupBuyDeadlineParts } from "@/lib/group-buy-deadline";
import { railWeekday } from "@/lib/rail-weekday";

describe("the weekday in a list row's date rail", () => {
  it("is short outside Hebrew, so «Wednesday» does not run into the row's title", () => {
    expect(formatEventDate("2027-01-06", "en", { weekday: railWeekday("en") })).toBe("Wed");
    expect(formatEventDate("2027-01-06", "he", { weekday: railWeekday("he") })).toBe("יום רביעי");
  });

  it("holds for a group buy's closing day too", () => {
    expect(groupBuyDeadlineParts("2027-01-06T10:00:00", "en").weekday).toBe("Wed");
  });
});
