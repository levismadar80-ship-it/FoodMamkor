import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Where «שאלו על {name}» sits on the business page (Sapir 20/11: «האם עדיף
 * לשים את העוזרת כאן או במיקום אחר»). Decided: right after «מוצרים», before
 * recipes, activities, reviews and the delivery block — where most questions
 * come up, and where big sites put their «ask» entry (high, near the core
 * facts), not at the bottom under the delivery FAQ. MEH-4410 (Sapir 07/12):
 * «שאלות נפוצות» joined it — BusinessQuestions renders both, and the FAQ is
 * no longer rendered on its own lower down. Reads source text: rendering
 * ProducerSections whole needs its every data hook mocked; the block's own
 * behaviour is in BusinessQuestions.test.jsx.
 */
const src = readFileSync(
  join(__dirname, "../app/[locale]/producer/[id]/components/ProducerSections.jsx"),
  "utf8",
);
const at = (needle) => {
  const i = src.indexOf(needle);
  expect(i, `${needle} not found`).toBeGreaterThan(-1);
  return i;
};

describe("business chat card placement", () => {
  it("supplies the finder to the header, not as a second form in the content", () => {
    expect(src.match(/<BusinessQuestions\b/g)).toHaveLength(1);
    expect(src.match(/<BusinessChatPrompt\b/g)).toBeNull();
    expect(src.match(/<BusinessQuickFind\b/g)).toHaveLength(1);
    expect(at("scopedSearch:")).toBeLessThan(at("<BusinessQuickFind"));
  });
  it("the header finder does not hide the mobile assistant below the FAQ", () => {
    expect(src).not.toMatch(/<BusinessQuestions\b[^>]*\bhideAssistant\s*=/);
  });
  it("«שאלות נפוצות» is not rendered apart from the block", () => {
    expect(src.match(/<WhatsAppQuestionChips\b/g)).toBeNull();
  });
  it("comes after the products section and before recipes", () => {
    const chat = at("<BusinessQuestions");
    expect(chat).toBeGreaterThan(at('id="section-products"'));
    expect(chat).toBeLessThan(at('id="recipes"'));
  });
  it("comes before reviews and the delivery block", () => {
    const chat = at("<BusinessQuestions");
    expect(chat).toBeLessThan(at('id="reviews"'));
    expect(chat).toBeLessThan(at('id="section-delivery"'));
  });
});
