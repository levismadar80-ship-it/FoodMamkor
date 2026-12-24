import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import AiAppearancesCard, { noAiAppearances } from "@/components/producer/AiAppearancesCard";

// MEH-4610 — «עוזרי AI הציגו אתכם». States: no key (older payload, hidden),
// nothing counted (empty line), one assistant, many assistants with the
// backend's «Other» family named in words. «הכל» falls back to 30 days.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, values) => (values ? `${ns}.${k}:${values.count}` : `${ns}.${k}`),
  useLocale: () => "he",
}));
vi.mock("@/components/InfoTooltip", () => ({ default: () => null }));

const empty = { shown: 0, opened: 0, assistants: [] };
const payload = {
  last_7d: { shown: 4, opened: 0, assistants: [{ name: "ChatGPT", shown: 4, opened: 0 }] },
  last_30d: {
    shown: 15,
    opened: 3,
    assistants: [
      { name: "Claude", shown: 9, opened: 2 },
      { name: "ChatGPT", shown: 4, opened: 0 },
      { name: "Other", shown: 2, opened: 1 },
    ],
  },
};

describe("AiAppearancesCard", () => {
  it("renders nothing on a payload without the key", () => {
    const { container } = render(<AiAppearancesCard appearances={undefined} period="last_30d" />);
    expect(container.innerHTML).toBe("");
  });

  it("no assistant showed the business: no card, and the page is told so (MEH-4467)", () => {
    const none = { last_7d: empty, last_30d: empty };
    const { container } = render(<AiAppearancesCard appearances={none} period="last_7d" />);
    expect(container.innerHTML).toBe("");
    expect(noAiAppearances(none)).toBe(true);
    // An older payload is not «empty».
    expect(noAiAppearances(undefined)).toBe(false);
  });

  it("a quiet week after a busy month: zeros for the week, never «not yet»", () => {
    const quiet = { last_7d: empty, last_30d: payload.last_30d };
    expect(noAiAppearances(quiet)).toBe(false);
    render(<AiAppearancesCard appearances={quiet} period="last_7d" />);
    expect(screen.getByTestId("insights-ai-appearances-shown").textContent).toContain("0");
    expect(screen.queryAllByTestId(/insights-ai-appearances-row/)).toHaveLength(0);
  });

  it("one assistant: its row and the 7-day totals", () => {
    render(<AiAppearancesCard appearances={payload} period="last_7d" />);
    expect(screen.getByTestId("insights-ai-appearances-shown").textContent).toContain("4");
    expect(screen.getByTestId("insights-ai-appearances-opened").textContent).toContain("0");
    expect(screen.getByTestId("insights-ai-appearances-row-ChatGPT").textContent).toContain("4");
    expect(screen.queryByTestId("insights-ai-appearances-row-Claude")).toBeNull();
    expect(screen.getByTestId("insights-ai-appearances-window").textContent).toContain("kpi.window_7d");
  });

  it("many assistants on «הכל»: 30 days, opened lines, Other in words", () => {
    render(<AiAppearancesCard appearances={payload} period="total" />);
    expect(screen.getByTestId("insights-ai-appearances-window").textContent).toContain("window_30d");
    expect(screen.getByTestId("insights-ai-appearances-shown").textContent).toContain("15");
    const claude = screen.getByTestId("insights-ai-appearances-row-Claude").textContent;
    expect(claude).toContain("9");
    expect(claude).toContain("opened_count:2");
    expect(screen.getByTestId("insights-ai-appearances-row-ChatGPT").textContent).not.toContain("opened_count");
    const other = screen.getByTestId("insights-ai-appearances-row-Other").textContent;
    expect(other).toContain("agent_appearances.other");
    expect(other).not.toContain("Other");
  });
});
