import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import SearchTermsCard, { noSearchTerms } from "@/components/producer/SearchTermsCard";

// MEH-4613 — «מה חיפשו כשמצאו אתכם». States: no key (older payload, hidden),
// nothing yet (empty line), this month's terms with the funnel and a rare
// term without numbers, and last month shown while this month is still empty.
const intl = vi.hoisted(() => ({ locale: "he", funnel: null }));
vi.mock("next-intl", async () => {
  const { createTranslator } = await vi.importActual("next-intl");
  return {
    useTranslations: (ns) => (k, values) => {
      if (k === "funnel" && intl.funnel) {
        return createTranslator({ locale: intl.locale, messages: { funnel: intl.funnel } })("funnel", values);
      }
      return values ? `${ns}.${k}:${values.shown}/${values.clicked}/${values.contacted}` : `${ns}.${k}`;
    },
    useLocale: () => intl.locale,
  };
});
vi.mock("@/components/InfoTooltip", () => ({ default: () => null }));

const NS = "dashboard.producer.analytics.search_terms";

describe("SearchTermsCard", () => {
  it.each([
    ["en", "Shown {shown, plural, one {# time} other {# times}} · {clicked} opened your shop · {contacted} contacted you", "Shown 1,234 times · 5,678 opened your shop · 9 contacted you"],
    ["he", "הופעתם {shown, plural, one {פעם אחת} two {פעמיים} other {{shown} פעמים}} · נכנסו לחנות שלכם {clicked} · פנו אליכם {contacted}", "הופעתם 1,234 פעמים · נכנסו לחנות שלכם 5,678 · פנו אליכם 9"],
  ])("formats large search counts in %s", (locale, message, expected) => {
    intl.locale = locale;
    intl.funnel = message;
    try {
      render(<SearchTermsCard terms={{ this_month: [{ term: "cheese", shown: 1234, clicked: 5678, contacted: 9 }], last_month: [] }} />);
      expect(screen.getByTestId("insights-search-terms-funnel").textContent).toBe(expected);
    } finally {
      intl.locale = "he";
      intl.funnel = null;
    }
  });

  it("renders nothing on a payload without the key", () => {
    const { container } = render(<SearchTermsCard terms={undefined} />);
    expect(container.innerHTML).toBe("");
  });

  it("no search showed the business: no card, and the page is told so (MEH-4467)", () => {
    const { container } = render(<SearchTermsCard terms={{ this_month: [], last_month: [] }} />);
    expect(container).toBeEmptyDOMElement();
    expect(noSearchTerms({ this_month: [], last_month: [] })).toBe(true);
    // An older payload is not «empty»: nothing is said about it.
    expect(noSearchTerms(undefined)).toBe(false);
    expect(noSearchTerms({ this_month: [], last_month: [{ term: "x", rare: true }] })).toBe(false);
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
