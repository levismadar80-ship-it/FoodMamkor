import { describe, expect, it } from "vitest";
import { labelNamesCity } from "@/lib/label-names-city";
import { pickupPointLine, pickupPointName, pointNameParts } from "@/lib/pickup-point-name";
import CITIES from "../../backend/app/data/city_coordinates.json";

// MEH-4467 (Sapir 27/12, «איסוף ביום חמישי מופיע כפול»): labels as they stand on the site.
describe("pointNameParts", () => {
  it.each([
    ["day and city in the name", "נקודת איסוף באבן יהודה · יום חמישי", "אבן יהודה", ["חמישי"], "נקודת איסוף באבן יהודה", null],
    ["day only", "שקד תות נייר · איסוף ביום רביעי", "זכרון יעקב", ["רביעי"], "שקד תות נייר", "זכרון יעקב"],
    ["several days", "דוכן - ימי שלישי וחמישי - ליד הבריכה", "חדרה", ["שלישי", "חמישי"], "דוכן - ליד הבריכה", "חדרה"],
    ["days with commas", "דוכן, ימי שלישי, חמישי", "חדרה", ["שלישי", "חמישי"], "דוכן", "חדרה"],
    ["a name that is only the day", "יום חמישי", "חדרה", ["חמישי"], "חדרה", null],
    ["no name", null, "חדרה", ["חמישי"], "חדרה", null],
  ])("%s", (_name, label, city, days, name, beside) => {
    expect(pointNameParts({ label, city }, { days })).toEqual({ name, city: beside });
  });

  it.each([
    ["the point has no days: the name is the only place that says it", "נקודת חלוקה · איסוף ביום חמישי", []],
    ["another day than the field's", "דוכן · יום שני", ["חמישי"]],
    ["one of two days is not in the field", "דוכן · ימי שני, חמישי", ["חמישי"]],
    ["an hour beside the day", "דוכן · יום חמישי 17:00", ["חמישי"]],
    ["a range", "דוכן · ימים ראשון-חמישי", ["חמישי"]],
    ["a word beside the day", "דוכן · יום חמישי בלבד", ["חמישי"]],
  ])("stays as typed: %s", (_name, label, days) => {
    expect(pointNameParts({ label, city: "חדרה" }, { days }).name).toBe(label);
  });

  it("keeps the day where no schedule stands beside it", () => {
    expect(pickupPointName({ label: "נקודת איסוף באבן יהודה · יום חמישי", city: "אבן יהודה" })).toBe("נקודת איסוף באבן יהודה · יום חמישי");
    expect(pickupPointName({ label: "צפון", city: "חיפה" })).toBe("צפון, חיפה");
    expect(pickupPointName({ label: "", city: "חיפה" }, () => "Haifa")).toBe("Haifa");
    expect(pickupPointName({})).toBe("");
  });
});

describe("pickupPointLine", () => {
  it.each([
    [{ label: "נקודת איסוף בירושלים", address: "הנביאים 4", city: "ירושלים" }, "נקודת איסוף בירושלים, הנביאים 4"],
    [{ label: "שוק הנמל", address: "הנמל 4", city: "חיפה" }, "שוק הנמל, הנמל 4, חיפה"],
    [{ label: "", address: "הנמל 4", city: "חיפה" }, "הנמל 4, חיפה"],
    [{ label: "שוק הנמל", address: null, city: "חיפה" }, "שוק הנמל, חיפה"],
  ])("%o → %s", (point, line) => expect(pickupPointLine(point)).toBe(line));
});

describe("labelNamesCity with «ב» and joined towns", () => {
  it.each([
    ["נקודת איסוף בירושלים · יום רביעי", "ירושלים", true],
    ["במזור", "מזור", true],
    ["נקודת איסוף במודיעין, ליגד סנטר", "מודיעין-מכבים-רעות", true],
    ["חנות פרי טבע", "פרדס חנה-כרכור", false],
    ["דוכן בגן יבנה · ימי שישי", "יבנה", false],
    ["במגדל העמק", "מגדל", false],
    ["אצל בעלי המשק", "עלי", false],
    ["הבית של אלי", "אלי-עד", false],
    ["בעכוז", "עכו", false],
  ])("%s / %s → %s", (label, city, expected) => {
    expect(labelNamesCity(label, city)).toBe(expected);
  });
  it("no town is another one with «ב» before it", () => {
    const names = new Set(Object.keys(CITIES.cities));
    expect([...names].filter((n) => names.has(`ב${n}`))).toEqual([]);
  });
});
