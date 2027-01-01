// MEH-3219 (B17) — the privacy page says what the code now does with location.
// The three strings are the approved ones (decisions doc 14/11, strings 6, 7,
// 18); this pins them so a later copy edit can't quietly drop the rounding
// promise or the OpenStreetMap disclosure while the code still relies on it.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

const page = readFileSync(
  path.resolve(__dirname, "../app/[locale]/privacy/page.js"),
  "utf8",
);

// Verbatim from the decisions doc (strings 6, 7, 18; `**x**` there = `<b>x</b>`
// here). An exact pin, not a substring: any edit to approved copy goes red.
// The osm entry is the text Sapir approved on 23/12 (MEH-953, our own map background).
// The google entry ends with the Gemini sentence Sapir approved 06/12 (MEH-4369).
const APPROVED = {
  he: { location: "מיקום מקורב (רק באישור בדפדפן), לצורך הצגת בתי עסק קרובים. המיקום מעוגל לכקילומטר לפני שהוא נשמר במכשיר או נשלח לשרת. במפה עצמה, האזור שמוצג נטען ישירות מספק המפות.",
    osm: "<b>OpenStreetMap</b>: חיפוש כתובות כשאין ספק אחר, ומפות האתר כשהרקע שלנו לא נטען. במקרה כזה הדפדפן פונה לשרתי OpenStreetMap והם רואים איזה אזור מוצג. כשמאשרים מיקום, נשלח אליהם מיקום מעוגל כדי למצוא את שם היישוב.",
    google: "<b>Google</b>: Google OAuth לכניסה לחשבון, Google Fonts, חיפוש כתובות (Google Places) בטפסים, וגיליון פנימי (Google Sheets) שבו אנו מנהלות את הקשר עם בתי העסק: שם בית העסק, העיר שלו ופרטי הקשר שלו (טלפון, מייל, אתר ורשתות חברתיות), מצב העמוד באתר ומה עוד חסר בו. כשמישהי ממליצה באתר על בית עסק, נכנס לגיליון גם מה שכתבה בהמלצה, אבל לא השם והמייל שמילאה בטופס. וחיפוש לפי משמעות (Gemini API): כשחיפוש באתר לא מוצא תוצאות לפי המילים, מילות החיפוש נשלחות ל-Google כדי למצוא בתי עסק קרובים במשמעות. לא נשלח שום פרט מזהה. Google רשאית להשתמש בטקסט הזה לשיפור שירותיה." },
  en: { location: "Approximate location (only if you allowed it in your browser), used to show nearby businesses. It is rounded to about one kilometre before it is saved on your device or sent to our server. On the map itself, the area shown is loaded directly from the map provider.",
    osm: "<b>OpenStreetMap</b>: address search when no other provider is available, and the site's maps when our own background does not load. In that case your browser contacts OpenStreetMap's servers and they see which area is shown. When you allow location, a rounded location is sent to them to find the name of your town.",
    google: "<b>Google</b>: Google OAuth for sign-in, Google Fonts, address search (Google Places) in forms, and an internal sheet (Google Sheets) where we manage our contact with businesses: the business name, its city and its contact details (phone, email, website and social accounts), the status of its page on the site and what it is still missing. When someone recommends a business on the site, what she wrote in the recommendation goes into the sheet too, but not the name and email she entered in the form. And search by meaning (Gemini API): when a search on the site finds no results by its words, the search words are sent to Google to find businesses close in meaning. No identifying detail is sent. Google may use this text to improve its services." },
};

describe("privacy page — location is rounded, OpenStreetMap is listed", () => {
  it.each([
    ["he", he],
    ["en", en],
  ])("%s strings equal the approved text", (l, m) => {
    const s = m.privacy.sections;
    expect(s.data.items.location.value).toBe(APPROVED[l].location);
    expect(s.third_parties.items.osm).toBe(APPROVED[l].osm);
    expect(s.third_parties.items.google).toBe(APPROVED[l].google);
  });

  it("the page renders the OpenStreetMap item", () => {
    expect(page).toMatch(/THIRD_PARTY_ITEMS = \[[^\]]*"osm"/);
  });
});
