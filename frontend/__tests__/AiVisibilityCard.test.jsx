import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AiVisibilityCard from "@/components/producer/AiVisibilityCard";

// AI-visibility test — the card hides for untested businesses, shows the
// mention rate per model as a percentage, each question, and links to the
// edit page only when the page has unanswered questionnaire items.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, v) => `${ns}.${k}${v ? JSON.stringify(v) : ""}`,
  useLocale: () => "he",
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const summary = (over = {}) => ({
  models: {
    gemini: { answers: 20, mentioned: 5, rate_pct: 25, avg_position: 2.5 },
    claude: { answers: 20, mentioned: 0, rate_pct: 0, avg_position: null },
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
      mentioned: 0,
      answers: 4,
      said: "",
    },
  ],
  top_competitors: ["מאפיית הכרמל"],
  top_sources: ["mehamakor.co.il"],
  answers: 40,
  gaps: ["kosher"],
  checked_at: "2026-12-14T10:00:00",
  ...over,
});

describe("AiVisibilityCard", () => {
  it("renders nothing for a business that was not tested", () => {
    expect(
      render(<AiVisibilityCard visibility={null} />).container.firstChild,
    ).toBeNull();
    expect(
      render(<AiVisibilityCard visibility={summary({ answers: 0 })} />)
        .container.firstChild,
    ).toBeNull();
  });

  it("shows the rate per model as a percentage and each question", () => {
    render(<AiVisibilityCard visibility={summary()} />);
    expect(
      screen.getByTestId("insights-ai-visibility-gemini").textContent,
    ).toContain("25%");
    expect(
      screen.getByTestId("insights-ai-visibility-claude").textContent,
    ).toContain("0%");
    expect(
      screen.getByTestId("insights-ai-visibility-q-d_best").textContent,
    ).toContain("לחם מצוין");
    expect(
      screen.getByTestId("insights-ai-visibility-competitors").textContent,
    ).toContain("מאפיית הכרמל");
    expect(screen.getByRole("link").getAttribute("href")).toContain(
      "/producer/dashboard/edit",
    );
  });

  it("has no edit link when nothing is missing", () => {
    render(<AiVisibilityCard visibility={summary({ gaps: [] })} />);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("survives a malformed payload", () => {
    expect(
      render(<AiVisibilityCard visibility={"oops"} />).container.firstChild,
    ).toBeNull();
  });
});
