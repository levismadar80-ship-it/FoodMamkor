/**
 * MEH-4467 (Sapir 24/12): Mehamakor is never presented as new, young or small.
 * A day-30 email, the page a business sees before it joins, and two FAQ
 * answers did. Reads every string of both languages. Does NOT see: Hebrew in
 * backend emails (tests/test_onboarding_day30_numbers.py holds that one), or
 * the same idea in other words.
 */
import { describe, it, expect } from "vitest";
import he from "../messages/he.json";
import en from "../messages/en.json";

const SELF = {
  he: /(אתר|פרויקט|מיזם|פלטפורמה) (חדש|חדשה|צעיר|צעירה|קטן|קטנה)(?![א-ת])/,
  en: /\b(new|young|small) (site|website|project|platform)\b|\bsite is new\b/i,
};
/** «האתר עוד חדש» and «the site is still new» say the same thing. */
const says = (locale, s) => SELF[locale].test(s.replace(/ (עוד|עדיין|still) /g, " "));

/** @returns {[string, string][]} */
const strings = (node, path = "") =>
  typeof node === "string"
    ? [[path, node]]
    : Object.entries(node).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));

describe("no string calls Mehamakor new, young or small", () => {
  it.each([["he", he], ["en", en]])("%s", (locale, messages) => {
    const all = strings(messages);
    expect(all.length).toBeGreaterThan(5000);
    expect(all.filter(([, s]) => says(locale, s)).map(([k]) => k)).toEqual([]);
  });

  it("the pattern catches the sentences it was written for", () => {
    for (const s of ["אתר חדש שעוזר", "האתר עוד חדש.", "מהמקור הוא פרויקט צעיר, ו", "היינו פרויקט קטן."]) expect(says("he", s), s).toBe(true);
    for (const s of ["A new site that", "a young project", "The site is still new."]) expect(says("en", s), s).toBe(true);
    expect(says("he", "אתר שעוזר למצוא אוכל מבתי עסק קטנים")).toBe(false);
  });
});
