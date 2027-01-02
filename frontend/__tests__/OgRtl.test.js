/**
 * MEH-3329 — Hebrew for Satori, which has no bidi. Spike 16/11: plain Hebrew
 * renders reversed («מאפייה» → «הייפאמ»), so each word is handed over in
 * visual order and the words are placed by a row-reverse flex line.
 */
import { describe, it, expect } from "vitest";
import { visualWord, visualWords, rtlLine, lineSegments } from "@/lib/og-rtl";
import { metaLine } from "@/lib/og-producer-card";

describe("MEH-3329 og-rtl", () => {
  it("a Hebrew word is reversed into drawing order", () => {
    expect(visualWord("מאפייה")).toBe("הייפאמ");
  });
  it("a Latin / digit run inside keeps its own order", () => {
    expect(visualWord("1948")).toBe("1948");
    expect(visualWord("Bio")).toBe("Bio");
    expect(visualWord("ב-1948")).toBe("1948-ב");
  });
  it("brackets in a Hebrew word are mirrored, so «(בדיקה)» does not draw as «)בדיקה(»", () => {
    expect(visualWord("(בדיקה)")).toBe("(הקידב)");
    expect(visualWord("\"שוק\"")).toBe("\"קוש\"");
  });
  it("words stay in reading order — the flex line, not the string, reverses them", () => {
    expect(visualWords("רוח  השדה ")).toEqual(["חור", "הדשה"]);
  });
  it("rtlLine is a row-reverse wrapping line with one span per word", () => {
    const el = rtlLine("מאפיית רוח השדה");
    expect(el.props.style.flexDirection).toBe("row-reverse");
    expect(el.props.style.flexWrap).toBe("wrap");
    expect(el.props.children.map((c) => c.props.children)).toEqual(["תייפאמ", "חור", "הדשה"]);
  });
  // MEH-4075: rtlLine is a row-reverse flex row, so its items are drawn right
  // to left; a Latin run is one item drawn left to right. On prod (30/11)
  // «Shira's Cakes» drew as «Cakes Shira's». The names are real businesses.
  const drawn = (text) =>
    [...lineSegments(text)].reverse().map((s) => (Array.isArray(s) ? s.join(" ") : s)).join(" ");
  it("a business name that is all Latin draws in its own order (0 Hebrew words)", () => {
    expect(drawn("Shira's Cakes")).toBe("Shira's Cakes");
    expect(drawn("ORTALIS Sweet Boutique")).toBe("ORTALIS Sweet Boutique");
  });
  it("a Latin run before Hebrew stays left-to-right inside the RTL line", () => {
    expect(drawn("Ariel Power קינוחי חלבון")).toBe("ןובלח יחוניק Ariel Power");
  });
  it("one Latin word, or a number, is unchanged", () => {
    expect(drawn("משק 24 – שמן")).toBe("ןמש – 24 קשמ");
    expect(drawn("Farmerim — פארמרים")).toBe("םירמראפ — Farmerim");
  });
  it("a neutral between two Latin words joins their run; at its edge it does not", () => {
    expect(drawn("Salt & Pepper")).toBe("Salt & Pepper");
    expect(drawn("שיקוי (Shikui Herbals)")).toBe("(Shikui Herbals) יוקיש");
    expect(drawn("– Bio Farm")).toBe("Bio Farm –");
  });
  it("a Latin run is one child of the line, so a wrap breaks it in reading order", () => {
    const kids = rtlLine("ORTALIS Sweet Boutique").props.children;
    expect(kids).toHaveLength(1);
    expect(kids[0].props.style.flexDirection).toBe("row");
    expect(kids[0].props.children.map((c) => c.props.children)).toEqual(["ORTALIS", "Sweet", "Boutique"]);
  });
  it("type · city, either may be missing", () => {
    expect(metaLine({ type: "מאפייה", city: "חיפה" })).toBe("מאפייה · חיפה");
    expect(metaLine({ type: "", city: "חיפה" })).toBe("חיפה");
    expect(metaLine({})).toBe("");
  });
});
