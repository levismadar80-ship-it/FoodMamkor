/**
 * MEH-4339 — every badge label a CARD shows fits one line on a 375 phone.
 *
 * Why: «עסק של מילואימניקים» broke into two lines over the photo on a 375
 * card (Sapir, 06/12: "half the page"). The card now never wraps (BadgeRow:
 * truncate), so a label that is too long would be cut with «…». This test
 * stops that from shipping: a label too long for the card needs a
 * `short_label` (badges.<key>.short_label / kashrut.badges.<key>.short_label),
 * which only the card shows.
 *
 * The budget, measured 06/12 in Chromium with the site font: the card's badge
 * line is 146px at 375 and «+N» takes 28px, so one pill gets 118px. Every
 * Hebrew label of ≤ 14 characters measured ≤ 117px (longest: «מתאים לצמחונים»
 * 117px); «מוצרי חלב מהחווה» (16) was 123px. Every English label of ≤ 13
 * characters measured ≤ 113px; «No added sugar» (14) was 122px. Characters
 * stand in for pixels because jsdom has no layout; re-measure if the pill's
 * font, size or padding changes.
 *
 * Reads the shipped message files — no copy of the labels lives here.
 */
import { describe, it, expect } from "vitest";
import he from "../messages/he.json";
import en from "../messages/en.json";

const LIMIT = { he: 14, en: 13 };

function cardLabels(messages) {
  const out = [];
  for (const [key, v] of Object.entries(messages.badges)) {
    if (v && typeof v === "object" && typeof v.label === "string") {
      out.push([`badges.${key}`, v.short_label ?? v.label]);
    }
  }
  for (const [key, v] of Object.entries(messages.kashrut.badges)) {
    if (v && typeof v === "object" && typeof v.label === "string") {
      out.push([`kashrut.badges.${key}`, v.short_label ?? v.label]);
    }
  }
  return out;
}

describe("card badge labels fit one line at 375 (MEH-4339)", () => {
  for (const [locale, messages] of [["he", he], ["en", en]]) {
    const labels = cardLabels(messages);

    it(`${locale}: control — the walk found the badge and kashrut labels`, () => {
      // 20 badges + 8 kashrut names on 06/12; a broken walk would find 0.
      expect(labels.length).toBeGreaterThanOrEqual(20);
      expect(labels.some(([k]) => k.startsWith("kashrut."))).toBe(true);
    });

    it(`${locale}: every card label is ≤ ${LIMIT[locale]} characters`, () => {
      const tooLong = labels
        .filter(([, text]) => [...text].length > LIMIT[locale])
        .map(([k, text]) => `${k}: «${text}» (${[...text].length})`);
      expect(tooLong, "add a short_label for these (shown on cards only)").toEqual([]);
    });
  }

  it("a short_label is shorter than the label it stands for", () => {
    for (const messages of [he, en]) {
      const withShort = [messages.badges, messages.kashrut.badges]
        .flatMap((group) => Object.entries(group))
        .filter(([, v]) => v?.short_label);
      // Control: with no short_label at all the loop below would compare nothing.
      expect(withShort.length).toBeGreaterThan(0);
      for (const [key, v] of withShort) expect([...v.short_label].length, key).toBeLessThan([...v.label].length);
    }
  });
});
