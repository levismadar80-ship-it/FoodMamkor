/**
 * MEH-4467 — a closed guide section's source link or «מה זה» button sits inside
 * the section, not in its <summary>: a control inside a control is not
 * announced by a screen reader (axe nested-interactive, found 23/12/2026 on
 * /guides/asking-for-reviews and /guides/self-check).
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { GuideBlocks } from "@/components/GuideArticle";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

const section = (term) => ({ type: "details", key: "s1", text: "כותרת", term, newWindow: "חלון חדש", whatsThis: "מה זה", list: { type: "p", text: "גוף" } });

describe("GuideBlocks — a closed section with a term", () => {
  it.each([
    ["a source link", { label: "למחקר", href: "https://example.com/study" }, "a"],
    ["an explanation button", { label: "GEO", tip: "הסבר" }, "button"],
  ])("%s is in the section and not in the summary", (_name, term, tag) => {
    const { container } = render(
      <NextIntlClientProvider locale="he" messages={he}>
        <GuideBlocks blocks={[section(term)]} />
      </NextIntlClientProvider>,
    );
    const details = container.querySelector("details");
    expect(details.querySelector("summary").textContent).toBe("כותרת");
    expect(details.querySelector("summary").querySelectorAll("a, button")).toHaveLength(0);
    expect(details.querySelectorAll(tag)).toHaveLength(1);
  });
});
