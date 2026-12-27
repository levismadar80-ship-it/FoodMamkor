// MEH-2994: one builder for Waze / Google Maps links. The URLs are pinned to
// exactly what MiniMap.jsx, DeliveryBlock.jsx and lib/event-when.js built
// before the move, and the guard below reds if a fourth copy appears.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { coordsNavLinks, addressNavLinks, deliveryNavLinks } from "@/lib/nav-links";
import { addressNavLinks as reexported } from "@/lib/event-when";

describe("coordsNavLinks", () => {
  it("builds the pre-MEH-2994 URLs from a point (numbers and numeric strings)", () => {
    expect(coordsNavLinks(32.5, 34.9)).toEqual({
      waze: "https://waze.com/ul?ll=32.5,34.9&navigate=yes",
      google: "https://www.google.com/maps/dir/?api=1&destination=32.5,34.9",
    });
    expect(coordsNavLinks("32.5", "34.9").waze).toBe("https://waze.com/ul?ll=32.5,34.9&navigate=yes");
  });
  it("is null when either coordinate is missing or not a number", () => {
    expect(coordsNavLinks(null, 34.9)).toBeNull();
    expect(coordsNavLinks(32.5, undefined)).toBeNull();
    expect(coordsNavLinks("abc", 34.9)).toBeNull();
  });
});

describe("addressNavLinks", () => {
  it("joins the non-empty parts and encodes them", () => {
    expect(addressNavLinks("הנשיא 5", " ", "חדרה")).toEqual({
      waze: `https://waze.com/ul?q=${encodeURIComponent("הנשיא 5, חדרה")}&navigate=yes`,
      google: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("הנשיא 5, חדרה")}`,
    });
  });
  it("is null with no address", () => {
    expect(addressNavLinks("", null)).toBeNull();
  });
  it("lib/event-when keeps re-exporting the same function", () => {
    expect(reexported).toBe(addressNavLinks);
  });
});

describe("one builder (guard)", () => {
  const ROOT = path.resolve(__dirname, "..");
  const walk = (d) =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
      const p = path.join(d, e.name);
      if (e.isDirectory()) return e.name === "node_modules" || e.name === "__tests__" ? [] : walk(p);
      return /\.(js|jsx)$/.test(e.name) ? [p] : [];
    });
  const files = ["app", "components", "lib"].flatMap((d) => walk(path.join(ROOT, d)));

  it("control: the scan reads the builder itself", () => {
    const hits = files.filter((f) => fs.readFileSync(f, "utf8").includes("waze.com/ul"));
    expect(hits.map((f) => path.relative(ROOT, f))).toContain(path.join("lib", "nav-links.js"));
  });
  it("no file outside lib/nav-links.js builds a Waze or Google Maps nav URL", () => {
    const offenders = files
      .filter((f) => !f.endsWith(path.join("lib", "nav-links.js")))
      .filter((f) => /waze\.com\/ul|google\.com\/maps\/(dir|search)/.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(ROOT, f));
    expect(offenders, "build nav links with lib/nav-links.js").toEqual([]);
  });
});

describe("deliveryNavLinks (MEH-4467)", () => {
  const query = (address) => new URL(deliveryNavLinks(address, "חיפה").google).searchParams.get("query");

  it.each([
    ["הרצל 5, דירה 3, קומה 2, קוד 1234#"],
    ["הרצל 5 דירה 3 קומה 2 קוד כניסה: 12 34"],
    ["דירה 3, הרצל 5, כניסה ב, וקוד 1234"],
    ["הרצל 5, apt 3, floor 2, entry code 1234"],
    ["הרצל 5 (קוד 1234)"],
    ["הרצל 5 קוד-1234"],
    ["הרצל 5 קוד1234"],
    ["הרצל 5, קוד.1234"],
    ["הרצל 5, 1234#"],
    ["הרצל 5 1234"],
    ["הרצל 5 #12"],
    ["הרצל 5, קוד כניסה, 1234#"],
    ["הרצל 5 קודן 1234"],
    ["אינטרקום 12, הרצל 5"],
    ["קוד לבניין 123, הרצל 5"],
    ["קוד בכניסה לבניין הוא 123, הרצל 5"],
    ["הרצל 5, קוד לדלת של הבניין 123"],
    ["קוד 1234 הרצל 5"],
    ["כניסה ב קוד 1 הרצל 5"],
    ["הרצל 5/3"],
    ["הרצל 5, בניין 4"],
    ["הרצל 5 code#1234"],
  ])("only the street and the city leave the site: %s", (address) => {
    expect(query(address)).toBe("הרצל 5, חיפה");
  });

  it.each([
    ["שדרות הקומות 7", "שדרות הקומות 7"],
    ["שער הגיא 5, דירה 2", "שער הגיא 5"],
    ["29 בנובמבר 12א", "29 בנובמבר 12א"],
    ["ז'בוטינסקי 120, קומה 4", "ז'בוטינסקי 120"],
    ["5 Herzl St (code 1234)", "5 Herzl St"],
    ["5 Herzl St, gate: 1234", "5 Herzl St"],
    ["מושב שדה יצחק, קוד 1234", "מושב שדה יצחק"],
    ["מושב שדה יצחק, בית 3, להשאיר ליד הדלת", "מושב שדה יצחק"],
    ["מושב שדה יצחק, שער 123", "מושב שדה יצחק"],
    ["מושב שדה יצחק, לפתוח עם 159", "מושב שדה יצחק"],
    ["מושב שדה יצחק, קוד 1234 ואז 567", "מושב שדה יצחק"],
    ["קיבוץ דגניה, להשאיר ליד הדלת", "קיבוץ דגניה"],
    ["שכונת נווה, הרצל 5, להשאיר ליד הדלת", "שכונת נווה, הרצל 5"],
  ])("a real street stays whole: %s", (address, street) => {
    expect(query(address)).toBe(`${street}, חיפה`);
  });

  it.each([
    ["12 הרצל", "12 הרצל"],
    ["רחוב 29 בנובמבר 5, דירה 2", "רחוב 29 בנובמבר 5"],
    ["ה-29 בנובמבר 5", "ה-29 בנובמבר 5"],
    ["6092 12", "6092 12"],
    ["רחוב 6092 בית 12", "רחוב 6092 בית 12"],
    ["רחוב  6092   בית  12", "רחוב 6092 בית 12"],
    ["רחוב 105 בית 4 קומה 2", "רחוב 105 בית 4"],
    ["הרצל, 12", "הרצל 12"],
    ["הרצל, 12, קוד 1234", "הרצל 12"],
    ["12, הרצל", "הרצל 12"],
    ["12, הרצל, קומה 3", "הרצל 12"],
    ["3, הרצל 5", "הרצל 5"],
    ["5, שדרות בן גוריון", "שדרות בן גוריון 5"],
    ["רחוב המפתח 5", "רחוב המפתח 5"],
    ["רחוב המפתח, 5", "רחוב המפתח 5"],
    ["שדרות מפתח 3", "שדרות מפתח 3"],
    ["הרצל 1500", "הרצל"],
    ["מושב נהלל 1234", "מושב נהלל"],
  ])("a number that is a street, stands first or stands apart: %s", (address, street) => {
    expect(query(address)).toBe(`${street}, חיפה`);
  });

  it.each([
    ["שכונת הדר, מפתח 123", "שכונת הדר, חיפה"],
    ["כספת 123, הרצל 5", "הרצל 5, חיפה"],
    ["הרצל 5, המפתח בכספת 123", "הרצל 5, חיפה"],
    ["מושב נהלל מפתח מתחת לעציץ", "מושב נהלל, חיפה"],
  ])("a key or a safe is a code too: %s", (address, sent) => {
    expect(query(address)).toBe(sent);
  });

  it("nothing but a code: the city", () => {
    expect(query("קוד 1234")).toBe("חיפה");
    expect(query("קוד כניסה, 1234#")).toBe("חיפה");
    expect(query("1234#")).toBe("חיפה");
    expect(query("קוד לדלת של הבניין 123")).toBe("חיפה");
  });
});
