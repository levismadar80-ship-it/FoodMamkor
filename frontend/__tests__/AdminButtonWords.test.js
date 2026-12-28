/**
 * An admin button names the action («מחיקה», «הסרת התגובה»), it does not give
 * an order to one woman («מחקי»). Sapir 28/12/2026 (MEH-4467): the queues said
 * «אשרי» on one screen and «אישור» on the next.
 *
 * Reads every short label (up to four words, no full stop) under `admin`.
 * Sentences may still speak to the admin. A verb missing from ORDERS is not seen.
 */
import { describe, it, expect } from "vitest";
import he from "@/messages/he.json";

const ORDERS = new RegExp(
  "^(?:[^א-ת]*)(?:אפסי|אשרי|בדקי|בחרי|בטלי|דחי|הוסיפי|הורידי|החזירי|החליפי|הסירי|הסתירי|העלי|העתיקי|הפעילי|הציגי|השביתי|" +
    "חפשי|התעלם|טעני|מזגי|מחקי|נסי|סגרי|סמני|ערכי|עדכני|פרסמי|פתחי|צפי|צרי|רענני|שלחי|שמרי)(?![א-ת])",
);
// «בחרי …» in a closed select and an instruction inside a sentence are not buttons.
const isLabel = (text) => text.split(/\s+/).length <= 4 && !/[.?]/.test(text);

function orders(node, path = "admin") {
  if (typeof node === "string") return isLabel(node) && ORDERS.test(node) ? [`${path}: ${node}`] : [];
  if (!node || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([key, value]) => orders(value, `${path}.${key}`));
}

describe("admin buttons name the action", () => {
  it("no short admin label is an order to one woman", () => {
    expect(orders(he.admin)).toEqual([]);
  });

  it("sees the words it is there for, and leaves nouns and sentences alone", () => {
    expect(orders({ a: "מחקי", b: "✓ אשרי", c: "+ הוסיפי" })).toHaveLength(3);
    expect(orders({ a: "מחיקה", b: "ערכים", c: "השמירה נכשלה. נסי שוב." })).toEqual([]);
  });
});
