import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import AiVisibilityCard from "@/components/producer/AiVisibilityCard";

// Review item 8, with the real Hebrew strings: the card names only the models
// that answered in this test, always in Latin script («Gemini», «Claude»),
// never «קלוד» or «של גוגל».

const base = {
  questions: [
    { id: "d_best", text: "איפה אפשר לקנות לחם טוב בחיפה?", kind: "discovery", mentioned: 1, said: "" },
    { id: "d_local", text: "איפה יש מאפייה קטנה בחיפה?", kind: "discovery", mentioned: 0, said: "" },
  ],
  questions_hit: 1,
  questions_counted: 2,
  previous_questions_hit: null,
  top_competitors: [],
  answers: 4,
  gaps: [],
};

const renderHe = (visibility) =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <AiVisibilityCard visibility={visibility} />
    </NextIntlClientProvider>,
  );

describe("AiVisibilityCard copy", () => {
  it("names only Gemini when only Gemini ran", () => {
    renderHe({ ...base, models: { gemini: { questions_hit: 1, questions: 2 } } });
    const card = screen.getByTestId("insights-ai-visibility").textContent;
    expect(card).toContain("שאלנו שתי שאלות שלקוחות שואלים, ב-Gemini,");
    expect(card).not.toContain("Claude");
  });

  it("names only Claude when only Claude ran", () => {
    renderHe({ ...base, models: { claude: { questions_hit: 1, questions: 2 } } });
    const card = screen.getByTestId("insights-ai-visibility").textContent;
    expect(card).toContain("שאלנו שתי שאלות שלקוחות שואלים, ב-Claude,");
    expect(card).not.toContain("Gemini");
  });

  it("names both, in Latin script, when both ran", () => {
    renderHe({
      ...base,
      models: {
        gemini: { questions_hit: 1, questions: 2 },
        claude: { questions_hit: 0, questions: 2 },
      },
    });
    const card = screen.getByTestId("insights-ai-visibility").textContent;
    expect(card).toContain("ב-Gemini וב-Claude");
    expect(card).toContain("ב-Claude הופעתם ב-0 מתוך שתי שאלות");
    expect(card).not.toMatch(/קלוד|של גוגל/);
  });
});
