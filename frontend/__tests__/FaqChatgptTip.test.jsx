import { describe, it, expect } from "vitest";

import he from "../messages/he.json";
import en from "../messages/en.json";
import { splitAfter } from "@/lib/answer-tip";

/**
 * MEH-4459 (Sapir approved the text word for word, 9/12/2026 00:19): the
 * shared «new_site» answer carries a «?» right after «ChatGPT», which says
 * what we do so ChatGPT and Claude can find the page.
 */
describe("new_site ChatGPT «?» (MEH-4459)", () => {
  it.each([["he", he], ["en", en]])("%s: the anchor phrase is inside the answer", (_l, msgs) => {
    const faq = msgs.about_business.faq;
    const split = splitAfter(faq.new_site.a, faq.chatgpt_tip_after);
    expect(split).not.toBeNull();
    expect(split[0].endsWith(faq.chatgpt_tip_after)).toBe(true);
    expect(split.join("")).toBe(faq.new_site.a);
  });

  it("keeps the approved Hebrew text", () => {
    expect(he.about_business.faq.chatgpt_how).toBe(
      "אנחנו מאפשרות לכלי החיפוש של ChatGPT ושל Claude לקרוא את כל העמודים באתר, וכל עמוד פתוח לקריאה גם בלי להירשם. ככה הם יכולים למצוא את העמוד שלכם ולהביא אותו בתשובות שלהם.",
    );
  });

  it("a missing anchor leaves the text whole", () => {
    expect(splitAfter("abc", "zz")).toBeNull();
    expect(splitAfter("abc", "")).toBeNull();
  });
});
