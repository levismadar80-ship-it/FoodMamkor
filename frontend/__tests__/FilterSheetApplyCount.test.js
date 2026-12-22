// MEH-3080: on a phone the result count lives only on the «סינון» sheet's
// button (the list's counter row is gone), so the button must read right for
// 0, 1 and many, in both languages. 0 keeps the action form: the tap closes
// the sheet onto the empty state, which has its own «clear» action (cold
// read 15/12: a sentence on the button hid what the tap does).
// Formats the real message files.
import { describe, expect, test } from "vitest";
import { createTranslator } from "next-intl";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

const label = (messages, locale, count) =>
  createTranslator({ locale, messages })("filters.sheet.apply", { count });

describe("filters.sheet.apply reads right for 0, 1 and many", () => {
  test("Hebrew", () => {
    expect(label(he, "he", 0)).toBe("הצגת 0 בתי עסק");
    expect(label(he, "he", 1)).toBe("הצגת בית עסק אחד");
    expect(label(he, "he", 2)).toBe("הצגת שני בתי עסק");
    expect(label(he, "he", 24)).toBe("הצגת 24 בתי עסק");
  });
  test("English", () => {
    expect(label(en, "en", 0)).toBe("Show 0 businesses");
    expect(label(en, "en", 1)).toBe("Show 1 business");
    expect(label(en, "en", 24)).toBe("Show 24 businesses");
  });
});
