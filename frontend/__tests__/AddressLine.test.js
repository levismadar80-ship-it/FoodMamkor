import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import CITIES from "../../backend/app/data/city_coordinates.json";
import CASES from "../../tests/fixtures/label_names_city.json";
import { addressLine } from "@/lib/address-line";
import { labelNamesCity, TOWNS_HOLDING_A_TOWN } from "@/lib/label-names-city";
import { placeOnce } from "@/lib/pickup-point-name";

// A fixture, not source text: the same cases tests/test_meh3959_address_line.py reads.
const { cases } = JSON.parse(readFileSync(resolve(__dirname, "../../tests/fixtures/address_line_cases.json"), "utf8"));

describe("addressLine", () => {
  it.each(cases)("«%s» in «%s» is printed «%s»", (address, city, line) => {
    expect(addressLine(address, city)).toBe(line);
  });
  it("handles missing parts", () => {
    expect(addressLine(null, "חיפה")).toBe("חיפה");
    expect(addressLine("הרצל 5", undefined)).toBe("הרצל 5");
    expect(addressLine(null, null)).toBe("");
  });
  it("does not let a trailing full stop hide the city", () => {
    expect(addressLine("הרצל 5, חיפה.", "חיפה")).toBe("הרצל 5, חיפה");
  });
});

// MEH-4467: a pickup point «גן יבנה» in «יבנה» lost its city.
describe("labelNamesCity", () => {
  it("a longer town in the label does not name the shorter one", () => {
    expect(labelNamesCity("גן יבנה", "יבנה")).toBe(false);
    expect(labelNamesCity("דוכן בגן יבנה · ימי שישי", "יבנה")).toBe(false);
    expect(labelNamesCity("מגדל העמק", "מגדל")).toBe(false);
  });
  it("a label with the city itself still names it", () => {
    expect(labelNamesCity("גן יבנה", "גן יבנה")).toBe(true);
    expect(labelNamesCity("דוכן יבנה", "יבנה")).toBe(true);
    expect(labelNamesCity("גן יבנה · יבנה", "יבנה")).toBe(true);
    expect(labelNamesCity("חיפה מרכז", "חיפה")).toBe(true);
  });
  it("the list is every town in the city data that holds another one", () => {
    const names = new Set(Object.keys(CITIES.cities).map((n) => n.trim().replace(/\s+/g, " ")));
    const holds = [...names].filter((name) => {
      const words = name.split(" ");
      return words.slice(1).some((_, i) => names.has(words.slice(0, i + 1).join(" ")) || names.has(words.slice(i + 1).join(" ")));
    }).filter((name) => !name.includes("(") && !name.includes(" - "));
    expect([...TOWNS_HOLDING_A_TOWN].sort()).toEqual(holds.sort());
  });
});

// MEH-4467: the same table as tests/test_meh3959_address_line.py, so the screens
// and the emails drop the same city.
describe("the table shared with the emails", () => {
  it.each(CASES.names)("%s / %s → %s", (label, city, expected) => {
    expect(labelNamesCity(label, city)).toBe(expected);
  });
  it.each(CASES.addresses)("«%s» in %s is printed «%s»", (street, city, line) => {
    expect(addressLine(street, city)).toBe(line);
  });
  it.each(CASES.lines)("«%s» is shown as «%s»", (text, shown) => {
    expect(placeOnce(text)).toBe(shown);
  });
});
