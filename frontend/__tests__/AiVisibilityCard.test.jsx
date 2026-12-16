import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import AiVisibilityCard from "@/components/producer/AiVisibilityCard";

// AI-visibility test — the card hides for untested businesses, shows «X מתוך
// N» per model, one named and one missed discovery question, and links to the
// edit page only when the page has unanswered questionnaire items.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) => `${ns}.${k}${v ? JSON.stringify(v) : ""}`,
  useLocale: () => "he",
}));
vi.mock("@/i18n/navigation", () => ({
  // A stand-in with the link role, so the test needs no hand-written <a>.
  Link: ({ href, children, ...rest }) => (
    <span role="link" data-href={href} {...rest}>
      {children}
    </span>
  ),
}));

const summary = (over = {}) => ({
  models: {
    gemini: {
      answers: 20,
      mentioned: 5,
      rate_pct: 25,
      questions_hit: 4,
      questions: 10,
    },
    claude: {
      answers: 20,
      mentioned: 0,
      rate_pct: 0,
      questions_hit: 0,
      questions: 10,
    },
  },
  questions: [
    {
      id: "d_best",
      text: "איפה אפשר לקנות לחם טוב בחיפה?",
      kind: "discovery",
      mentioned: 2,
      answers: 4,
      said: "לחם מצוין",
    },
    {
      id: "b_know",
      text: "מה אתה יודע על דנה?",
      kind: "brand",
      mentioned: 4,
      answers: 4,
      said: "",
    },
    {
      id: "g_kosher",
      text: "איפה אפשר לקנות לחם כשר בחיפה?",
      kind: "gap",
      mentioned: 0,
      answers: 4,
      said: "",
    },
    {
      id: "d_local",
      text: "תמליץ לי על עסק מקומי קטן ללחם בחיפה",
      kind: "discovery",
      mentioned: 0,
      answers: 4,
      said: "",
    },
  ],
  questions_hit: 1,
  questions_counted: 2,
  previous_questions_hit: 0,
  top_competitors: ["מאפיית הכרמל"],
  top_sources: ["example.co.il"],
  answers: 40,
  gaps: ["kosher", "prices", "allergens", "ingredients"],
  checked_at: "2026-12-14T10:00:00",
  ...over,
});

describe("AiVisibilityCard", () => {
  it("renders nothing for a business that was not tested", () => {
    render(<AiVisibilityCard visibility={null} />);
    expect(screen.queryByTestId("insights-ai-visibility")).toBeNull();
    render(<AiVisibilityCard visibility={summary({ answers: 0 })} />);
    expect(screen.queryByTestId("insights-ai-visibility")).toBeNull();
  });

  it("shows X of N, one named and one missed question, and at most three steps", () => {
    render(<AiVisibilityCard visibility={summary()} />);
    expect(
      screen.getByTestId("insights-ai-visibility-result").textContent,
    ).toContain('"hit":1');
    expect(
      screen.getByTestId("insights-ai-visibility-gemini").textContent,
    ).toContain('"hit":4');
    expect(
      screen.getByTestId("insights-ai-visibility-hit").textContent,
    ).toContain("לחם מצוין");
    // The missed example is a discovery question: a gap question («... כשר»)
    // may ask for something the business does not make, so it is not counted.
    const miss = screen.getByTestId("insights-ai-visibility-miss").textContent;
    expect(miss).toContain("עסק מקומי קטן");
    expect(miss).not.toContain("כשר");
    expect(
      screen.getByTestId("insights-ai-visibility-competitors").textContent,
    ).toContain("מאפיית הכרמל");
    expect(
      within(screen.getByTestId("insights-ai-visibility-steps")).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(3);
    expect(screen.getByRole("link").getAttribute("data-href")).toContain(
      "/producer/dashboard/edit",
    );
  });

  it("has no edit link when nothing is missing", () => {
    render(<AiVisibilityCard visibility={summary({ gaps: [] })} />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("survives a malformed payload", () => {
    render(<AiVisibilityCard visibility={"oops"} />);
    expect(screen.queryByTestId("insights-ai-visibility")).toBeNull();
  });

  // Review item 10: the steps stay frozen at test time, but when AiGapsCard
  // already lists the missing details on the same page they are left out.
  it("shows the steps when the gaps card is not on the page", () => {
    render(<AiVisibilityCard visibility={summary()} gapsCardShown={false} />);
    expect(screen.getByTestId("insights-ai-visibility-steps")).toBeTruthy();
  });

  it("hides the steps and their link when the gaps card is already showing", () => {
    render(<AiVisibilityCard visibility={summary()} gapsCardShown />);
    expect(screen.queryByTestId("insights-ai-visibility-steps")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    // The rest of the card stays.
    expect(screen.getByTestId("insights-ai-visibility-result")).toBeTruthy();
  });

  // Review item 8: the sentence names only the models that ran.
  it("names one model when only Gemini answered", () => {
    const only = summary({
      models: { gemini: { questions_hit: 1, questions: 2 } },
    });
    render(<AiVisibilityCard visibility={only} />);
    expect(
      screen.getByTestId("insights-ai-visibility-result").textContent,
    ).toContain('"models":"gemini"');
    expect(screen.queryByTestId("insights-ai-visibility-claude")).toBeNull();
  });

  it("names both when both answered", () => {
    render(<AiVisibilityCard visibility={summary()} />);
    expect(
      screen.getByTestId("insights-ai-visibility-result").textContent,
    ).toContain('"models":"both"');
  });
});
