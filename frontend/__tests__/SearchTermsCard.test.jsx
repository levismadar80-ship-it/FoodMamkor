import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import SearchTermsCard from "@/components/producer/SearchTermsCard";

// MEH-4613 — «מה חיפשו כשמצאו אתכם». States: no key (older payload, hidden),
// nothing yet (empty line), this month's terms with the funnel and a rare
// term without numbers, and last month shown while this month is still empty.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k, values) =>
    values ? `${ns}.${k}:${values.shown}/${values.clicked}/${values.contacted}` : `${ns}.${k}`,
  useLocale: () => "he",
}));
vi.mock("@/components/InfoTooltip", () => ({ default: () => null }));

const NS = "dashboard.producer.analytics.search_terms";

describe("SearchTermsCard", () => {
  it("renders nothing on a payload without the key", () => {
    const { container } = render(<SearchTermsCard terms={undefined} />);
    expect(container.innerHTML).toBe("");
  });

  it("shows the empty line when no search showed the business", () => {
    render(<SearchTermsCard terms={{ this_month: [], last_month: [] }} />);
    expect(screen.getByTestId("insights-search-terms-empty")).toBeTruthy();
    expect(screen.getByTestId("insights-search-terms-window").textContent).toBe(`${NS}.this_month`);
  });

  it("this month: the funnel per term and a rare term without numbers", () => {
    render(
      <SearchTermsCard
        terms={{
          this_month: [
            { term: "גבינות", shown: 12, clicked: 4, contacted: 1 },
            { term: "לבנה", rare: true },
          ],
          last_month: [],
        }}
      />,
    );
    const rows = screen.getAllByTestId("insights-search-terms-row");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("גבינות");
    expect(screen.getByTestId("insights-search-terms-funnel").textContent).toBe(`${NS}.funnel:12/4/1`);
    expect(screen.getByTestId("insights-search-terms-rare").textContent).toBe(`${NS}.rare`);
  });

  it("falls back to last month while this month has no term", () => {
    render(
      <SearchTermsCard
        terms={{ this_month: [], last_month: [{ term: "ריבה", shown: 7, clicked: 0, contacted: 0 }] }}
      />,
    );
    expect(screen.getByTestId("insights-search-terms-window").textContent).toBe(`${NS}.last_month`);
    expect(screen.getAllByTestId("insights-search-terms-row")).toHaveLength(1);
  });

  it("a 60-character term with no space breaks inside the card (MEH-3200 audit)", () => {
    const maxTerm = 60; // the API's cut (Term schema, max 60)
    const long = "א".repeat(maxTerm);
    render(<SearchTermsCard terms={{ this_month: [{ term: long, rare: true }], last_month: [] }} />);
    const term = screen.getByTestId("insights-search-terms-term");
    expect(term.textContent).toBe(long);
    expect(term.className).toContain("[overflow-wrap:anywhere]");
  });
});
