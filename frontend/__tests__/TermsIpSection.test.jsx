// MEH-4170 — terms of use §7 «קניין רוחני» renders all six paragraphs
// (6.1–6.6; 7.x before MEH-4815) in both locales, and 6.6 carries the contact address as a mailto
// link. Renders the real page with the real messages.
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { createTranslator } from "next-intl";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

const MESSAGES = { he, en };

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href }) => <a href={href}>{children}</a>,
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({ locale, namespace }) =>
    createTranslator({ locale, messages: MESSAGES[locale], namespace }),
}));

import TermsPage from "@/app/[locale]/terms/page";
import { CONTACT_EMAIL } from "@/lib/env.client";
import { pageUpdated } from "@/lib/page-dates";

describe("terms page — §6 intellectual property", () => {
  it.each(["he", "en"])("%s renders 6.1–6.6 and a mailto link in 6.6", async (locale) => {
    render(await TermsPage({ params: Promise.resolve({ locale }) }));
    const ip = MESSAGES[locale].terms.sections.ip;
    for (const key of ["p1", "p2", "p3", "p4", "p5"]) {
      expect(screen.getByText(ip[key])).toBeTruthy();
    }
    const p6 = screen.getByText((_, el) => el?.tagName === "P" && el.textContent.startsWith("6.6."));
    const link = within(p6).getByRole("link");
    expect(link.getAttribute("href")).toBe(`mailto:${CONTACT_EMAIL}`);
    // MEH-4459: the month comes from lib/page-dates.json, not from the copy.
    const date = pageUpdated("terms", locale);
    expect(date).toMatch(/\d{4}/);
    expect(screen.getByText(MESSAGES[locale].terms.date_label.replace("{date}", date))).toBeTruthy();
  });

  it("the old one-sentence body is gone", () => {
    expect(he.terms.sections.ip.body).toBeUndefined();
    expect(en.terms.sections.ip.body).toBeUndefined();
  });
});

// Sapir 26/12 (MEH-4467): the open-source licences are linked from the last
// line of this page, in words she approved, and not from the footer.
describe("terms page — open-source licences line", () => {
  it.each([
    ["he", "האתר נבנה גם בעזרת תוכנות קוד פתוח. לרישיונות שלהן (באנגלית)"],
    ["en", "The site is also built with open-source software. See the licences"],
  ])("%s ends with it, and it opens the generated file", async (locale, words) => {
    render(await TermsPage({ params: Promise.resolve({ locale }) }));
    const line = screen.getByTestId("terms-open-source");
    expect(line.textContent).toBe(words);
    expect(within(line).getByRole("link").getAttribute("href")).toBe("/third-party-licenses.txt");
    expect(screen.getByTestId("terms-page").textContent.trimEnd().endsWith(words)).toBe(true);
  });
});
