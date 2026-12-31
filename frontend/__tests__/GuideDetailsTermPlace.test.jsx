/**
 * MEH-4467 — a closed guide section's source link or «מה זה» button sits inside
 * the section, not in its <summary>: a control inside a control is not
 * announced by a screen reader (axe nested-interactive, found 23/12/2026 on
 * /guides/asking-for-reviews and /guides/self-check).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { GuideBlocks } from "@/components/GuideArticle";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children }) => <span data-testid="term-link">{children}</span>,
}));

const section = (term) => ({ type: "details", key: "s1", text: "כותרת", term, newWindow: "חלון חדש", whatsThis: "מה זה", list: { type: "p", text: "גוף" } });

describe("GuideBlocks — a closed section with a term", () => {
  it.each([
    ["a source link", { label: "למחקר", href: "https://example.com/study" }],
    ["an explanation button", { label: "GEO", tip: "הסבר" }],
  ])("%s is in the section and not in the summary", (_name, term) => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <GuideBlocks blocks={[section(term)]} />
      </NextIntlClientProvider>,
    );
    const details = screen.getByTestId("guide-details");
    const place = within(details).getByTestId("guide-term");
    const control = term.href ? screen.getByTestId("term-link") : screen.getByRole("button", { hidden: true });
    expect(place).toContainElement(control);
    // The summary holds the heading's words and nothing else.
    const summary = screen.getByTestId("guide-details-summary");
    expect(summary.tagName).toBe("SUMMARY");
    // The site's own caret, not the browser's triangle.
    expect(summary.innerHTML).toContain("<svg");
    expect(summary).not.toContainElement(place);
    expect(summary).toHaveTextContent(/^כותרת$/);
  });
});
