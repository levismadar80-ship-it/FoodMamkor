// MEH-4437 — terms §10–12 (orders/group buys/registrations, reviews, AI
// ordering; §12–14 before MEH-4815) render every paragraph in both locales,
// in order before §13 «business» and §14 «conduct», §15 «contact»; and /privacy's cookie section lists what the browser keeps.
// Renders the real pages with the real messages.
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { createTranslator, NextIntlClientProvider } from "next-intl";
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
import PrivacyPage from "@/app/[locale]/privacy/page";

const SECTIONS = { orders: 11, reviews: 3, ai_orders: 4, conduct: 5 };

describe("terms page — §10–12 and §14", () => {
  it.each(["he", "en"])("%s renders every paragraph of the four sections", async (locale) => {
    render(await TermsPage({ params: Promise.resolve({ locale }) }));
    const s = MESSAGES[locale].terms.sections;
    for (const [id, n] of Object.entries(SECTIONS)) {
      expect(screen.getByRole("heading", { name: s[id].title })).toBeTruthy();
      for (let i = 1; i <= n; i += 1) expect(screen.getByText(s[id][`p${i}`].replace(/\u00a0/g, " "))).toBeTruthy();
      expect(s[id][`p${n + 1}`]).toBeUndefined();
    }
  });

  it.each(["he", "en"])("%s numbers them 10–12, business 13, conduct 14 and contact 15", (locale) => {
    const s = MESSAGES[locale].terms.sections;
    expect([s.orders, s.reviews, s.ai_orders, s.business, s.conduct, s.contact].map((x) => x.title.split(".")[0])).toEqual([
      "10", "11", "12", "13", "14", "15",
    ]);
  });
});

describe("terms page — §4 badges", () => {
  it.each(["he", "en"])("%s says what the kashrut badge and a missing badge mean", async (locale) => {
    render(await TermsPage({ params: Promise.resolve({ locale }) }));
    const v = MESSAGES[locale].terms.sections.verified;
    for (const key of ["kashrut_title", "kashrut_body", "declared_title", "declared_body"]) {
      expect(screen.getByText(v[key])).toBeTruthy();
    }
  });
});

describe("privacy page — what the browser keeps", () => {
  it.each(["he", "en"])("%s lists every item between intro and outro", async (locale) => {
    const page = await PrivacyPage({ params: Promise.resolve({ locale }) });
    render(
      <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]}>
        {page}
      </NextIntlClientProvider>,
    );
    const c = MESSAGES[locale].privacy.sections.cookies;
    expect(screen.getByText(c.storage_intro)).toBeTruthy();
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((n) => screen.getByText(c[`storage_${n}`]));
    expect(items.every((el) => el.tagName === "LI")).toBe(true);
    expect(screen.getByText(c.storage_outro)).toBeTruthy();
  });
});
