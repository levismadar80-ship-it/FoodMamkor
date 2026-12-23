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
      "אנחנו נותנות לכלי החיפוש של ChatGPT, של Claude ושל Perplexity רשות לקרוא את החנויות של כל העסקים במהמקור. Gemini מוצא אותן דרך גוגל, וגם גוגל קורא את כולן. ככה החנות שלכם יכולה להופיע בתשובות שלהם. הזמנה מתוך הצ'אט עוברת בחיבור ישיר למהמקור, ולכן הלקוח רואה את המוצרים והמחירים העדכניים שלכם.",
    );
  });

  it("a missing anchor leaves the text whole", () => {
    expect(splitAfter("abc", "zz")).toBeNull();
    expect(splitAfter("abc", "")).toBeNull();
  });
});

import { render, screen, fireEvent } from "@testing-library/react";
import FeatureTip from "@/components/join/FeatureTip";
import { GOOGLE_TIMING_SOURCE } from "@/lib/answer-tip";

describe("Google «?» names the timing and links Google's page (MEH-4459)", () => {
  it("keeps the approved Hebrew text and source label", () => {
    expect(he.about_business.faq.google_how).toBe(
      "החנות שלכם נשלחה לגוגל ברשימת כל העמודים במהמקור, והרשימה מתעדכנת כל שעה. כשיש מספיק בתי עסק מאותו סוג, החנות מקושרת גם מעמוד סוג האוכל ומעמוד האזור. לגוגל לוקח זמן למצוא חנות חדשה, בין כמה ימים לכמה שבועות. קישור אליה מהביו באינסטגרם או מאתר אחר שיש לכם עוזר לגוגל למצוא אותה מהר יותר.",
    );
    expect(he.about_business.faq.google_how_source).toBe("ככה גוגל מסביר את זה");
  });

  it("the source link shows only when the tip is open, in a new tab", () => {
    render(
      <FeatureTip label="מה זה?" text="טקסט" source={{ href: GOOGLE_TIMING_SOURCE, label: "מקור", newWindow: "נפתח בחלון חדש" }} />,
    );
    expect(screen.queryByTestId("join-feature-tip-source")).toBeNull();
    fireEvent.click(screen.getByTestId("join-feature-tip-button"));
    const a = screen.getByTestId("join-feature-tip-source");
    expect(a.getAttribute("href")).toBe(GOOGLE_TIMING_SOURCE);
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    // A screen reader hears that it opens a new window.
    expect(a.textContent).toBe("מקור (נפתח בחלון חדש)");
  });

  it("our own guide opens in the same tab (MEH-4459, Sapir 9/12)", () => {
    render(<FeatureTip label="מה זה?" text="טקסט" source={{ href: "/about/for-businesses/guides/self-check", label: "מדריך" }} />);
    fireEvent.click(screen.getByTestId("join-feature-tip-button"));
    const a = screen.getByTestId("join-feature-tip-source");
    expect(a.getAttribute("href")).toContain("/about/for-businesses/guides/self-check");
    expect(a.getAttribute("target")).toBeNull();
    expect(he.about_business.faq.chatgpt_how_link).toBe("כל מה שאנחנו עושות כדי שימצאו אתכם");
  });

  it("no source prop → no link", () => {
    render(<FeatureTip label="מה זה?" text="טקסט" />);
    fireEvent.click(screen.getByTestId("join-feature-tip-button"));
    expect(screen.queryByTestId("join-feature-tip-source")).toBeNull();
  });
});
