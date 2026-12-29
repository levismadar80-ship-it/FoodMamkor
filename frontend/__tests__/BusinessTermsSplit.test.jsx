// MEH-4815 — the terms became two pages: /terms for everyone and
// /terms/business, part of it, for businesses. Renders both real pages with
// the real messages: each section shows, the two pages link each other, the
// numbers run without a gap, and no clause was lost or left behind in the move.
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

const MESSAGES = { he, en };

vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async ({ locale, namespace }) =>
    createTranslator({ locale, messages: MESSAGES[locale], namespace }),
}));

import TermsPage from "@/app/[locale]/terms/page";
import BusinessTermsPage from "@/app/[locale]/terms/business/page";
import { BUSINESS_TERMS_PATH } from "@/lib/legal-paths";

const numbers = (sections) =>
  Object.values(sections)
    .map((s) => s.title.match(/^(\d+)\./)?.[1])
    .filter(Boolean)
    .map(Number);

describe("terms split (MEH-4815)", () => {
  it.each(["he", "en"])("%s: /terms points to the business terms", async (locale) => {
    render(await TermsPage({ params: Promise.resolve({ locale }) }));
    expect(screen.getByRole("heading", { name: MESSAGES[locale].terms.sections.business.title })).toBeTruthy();
    expect(screen.getAllByRole("link").some((a) => a.getAttribute("href") === BUSINESS_TERMS_PATH)).toBe(true);
  });

  it.each(["he", "en"])("%s: /terms/business shows every section and links back to /terms", async (locale) => {
    render(await BusinessTermsPage({ params: Promise.resolve({ locale }) }));
    const t = MESSAGES[locale].terms_business;
    expect(screen.getByText(t.heading)).toBeTruthy();
    expect(screen.getAllByRole("link").some((a) => a.getAttribute("href") === "/terms")).toBe(true);
    for (const id of ["licensing", "indemnity", "customers", "pricing", "contact"]) {
      expect(screen.getByRole("heading", { name: t.sections[id].title }), id).toBeTruthy();
    }
    expect(screen.getByText(t.sections.indemnity.no_supervision)).toBeTruthy();
    expect(screen.getByText(t.sections.customers.body)).toBeTruthy();
  });

  it.each(["he", "en"])("%s: both pages number their sections 1..n with no gap", (locale) => {
    for (const ns of ["terms", "terms_business"]) {
      const n = numbers(MESSAGES[locale][ns].sections);
      expect(n, ns).toEqual(n.map((_, i) => i + 1));
    }
  });

  it.each(["he", "en"])("%s: the business clauses left /terms and live in the business terms", (locale) => {
    const general = MESSAGES[locale].terms.sections;
    const business = MESSAGES[locale].terms_business.sections;
    expect(general.licensing).toBeUndefined();
    expect(general.pricing).toBeUndefined();
    expect(general.verified.indemnity_body).toBeUndefined();
    // The duty over customer details is said once, in the business terms.
    const duty = business.customers.body;
    expect(duty.length).toBeGreaterThan(40);
    expect(Object.values(general.responsibility).join(" ")).not.toContain(duty.slice(0, 30));
  });

  it.each(["he", "en"])("%s: a cross-reference names a section that exists", (locale) => {
    const general = MESSAGES[locale].terms.sections;
    const word = locale === "he" ? "סעיף" : "section";
    const titles = numbers(general);
    const refs = [...JSON.stringify(MESSAGES[locale].terms).matchAll(new RegExp(`${word} (\\d+)(?:\\.(\\d+))?`, "g"))];
    expect(refs.length, "the terms hold cross-references, so finding none means the pattern broke").toBeGreaterThan(0);
    for (const [, sec] of refs) expect(titles, `${word} ${sec}`).toContain(Number(sec));
  });
});
