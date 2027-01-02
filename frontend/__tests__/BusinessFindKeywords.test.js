import { describe, expect, it } from "vitest";
import { DIET_WORDS, matchBusinessFind, normalizeBusinessText } from "@/lib/business-find-keywords";
import { DIET_FLAGS } from "@/lib/product-diet-keys";

const flour = { id: "spelt", name: "לֶחֶם־כּוּסְמִין מחמצת", description: "לחם בעבודת יד" };
const buckwheat = { id: "buckwheat", name: "לחם כוסמת", description: "מכיל גלוטן, לא מתאים למי שמחפש לחם ללא גלוטן" };
const verified = { id: "verified", name: "לחם אורז", is_gluten_free: true };
const delivery = { id: "section-delivery", terms: ["משלוח", "משלוח תל אביב"] };
const city = { id: "section-location", terms: ["חיפה", "הגעה ומיקום"] };
const hours = { id: "section-business-hours", terms: ["שעות פתיחה"] };
const all = [buckwheat, verified, flour];

describe("business search: Hebrew words backed by the business page", () => {
  it("normalizes punctuation and vowel marks without confusing different products", () => {
    expect(normalizeBusinessText("  לֶחֶם־כּוּסְמִין  ")).toBe("לחם כוסמין");
    expect(matchBusinessFind("כוסמין לחם", all, []).products).toEqual([flour]);
    expect(matchBusinessFind("כוסמת לחם", all, []).products).toEqual([buckwheat]);
    expect(matchBusinessFind("לחם כוסמ", all, []).products).toEqual([buckwheat, flour]);
  });

  it("recognizes safe equivalents, and ranks exact names above descriptions", () => {
    const literal = { id: "yes", name: "לחם שאור" };
    const mention = { id: "other", name: "ריבה", description: "מוגשת עם לחם שאור" };
    expect(matchBusinessFind("לחם שאור", [mention, flour, literal], []).products).toEqual([literal, flour, mention]);
    const oats = { id: "oat", name: "שיבולת שועל" };
    expect(matchBusinessFind("שועל שבולת", [oats], []).products).toEqual([oats]);
    const tomatoes = { id: "cherry", name: "עגבניות שרי" };
    expect(matchBusinessFind("עגבניה צ׳רי", [tomatoes, { name: "שרימפס" }], []).products).toEqual([tomatoes]);
  });

  it("uses declared product flags for exclusions, and never infers allergy safety", () => {
    expect(matchBusinessFind("לחם ללא גלוטן", all, [city])).toEqual({ products: [verified], topics: [] });
    expect(matchBusinessFind("לחם ללא גלוטן", [buckwheat, { name: "לחם", is_gluten_free: "true" }], [city])).toEqual({ products: [], topics: [] });
    expect(matchBusinessFind("מתאים לצליאק ללא גלוטן", all, [])).toEqual({ products: [], topics: [] });
    expect(matchBusinessFind("לחם בלי אגוזים", all, [])).toEqual({ products: [], topics: [] });
    expect(matchBusinessFind("ללא תוספת סוכר", [{ name: "ריבה", is_no_added_sugar: true }], []).products).toHaveLength(1);
  });

  it("finds a declared section for a generic term, not a delivery promise about a day", () => {
    expect(matchBusinessFind("מישלוחים", all, [delivery, city]).topics).toEqual([delivery]);
    expect(matchBusinessFind("פתיחה שעות", all, [delivery, hours]).topics).toEqual([hours]);
    expect(matchBusinessFind("משלוח ביום שישי", [{name: "מארז", description: "משלוח ביום שישי אינו זמין"}], [delivery])).toEqual({ products: [], topics: [] });
    expect(matchBusinessFind("משלוח חיפה", all, [delivery, city])).toEqual({ products: [], topics: [] });
    expect(matchBusinessFind("איסוף", all, [delivery, city]).topics).toEqual([]);
  });

  it("knows a word for every diet flag a product can carry (MEH-4821)", () => {
    expect(DIET_WORDS.map(([key]) => key).sort()).toEqual(DIET_FLAGS.map((f) => f.key).sort());
  });

  it("«צמחוני» finds the vegetarian and the vegan products, not the rest", () => {
    const cheese = { id: "cheese", name: "גבינה", is_vegetarian: true };
    const tofu = { id: "tofu", name: "טופו", is_vegan: true };
    const meat = { id: "meat", name: "נקניק" };
    expect(matchBusinessFind("צמחוני", [cheese, tofu, meat], []).products).toEqual([cheese, tofu]);
    expect(matchBusinessFind("טבעוני", [cheese, tofu, meat], []).products).toEqual([tofu]);
    expect(matchBusinessFind("vegetarian", [meat], []).products).toEqual([]);
  });

  it("finds a product whose name says vegetarian though its box is not ticked", () => {
    const lasagna = { id: "lasagna", name: "לזניה צמחונית" };
    const patty = { id: "patty", name: "המבורגר לא צמחוני" };
    const bread = { id: "bread", name: "לחם ללא גלוטן" };
    const find = (/** @type {string} */ q) => matchBusinessFind(q, [lasagna, patty, bread], []).products;
    expect(find("לזניה צמחונית")).toEqual([lasagna]);
    expect(find("צמחוני")).toEqual([lasagna]);
    expect(find("ללא גלוטן")).toEqual([]);
  });

  it("does not create a result for punctuation-only text", () => {
    expect(matchBusinessFind("?", all, [city])).toEqual({ products: [], topics: [] });
    expect(matchBusinessFind("", all, [city])).toEqual({ products: [], topics: [city] });
  });
});
