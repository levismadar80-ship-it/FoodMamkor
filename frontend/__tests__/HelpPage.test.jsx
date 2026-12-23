import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, within, cleanup } from "@testing-library/react";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

/**
 * Refs MEH-4467 — /help: the questions of customers and of businesses on one
 * page, with a search. States: no search (all closed) · 0 / 1 / many matches.
 * The page runs on the real catalogs, so a key that does not exist throws.
 */
const CATALOG = { he, en };
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async ({ locale, namespace }) => createTranslator({
    locale, namespace, messages: CATALOG[locale], onError: (e) => { throw e; },
  }),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
  usePathname: () => "/help",
}));

import HelpPage from "@/app/[locale]/help/page";
import { businessHelp, customerHelp } from "@/lib/help-topics";
import { indexGuideCards } from "@/lib/owner-guides";

async function open(locale = "he") {
  const ui = await HelpPage({ params: Promise.resolve({ locale }) });
  return render(<NextIntlClientProvider locale={locale} messages={CATALOG[locale]} onError={(e) => { throw e; }}>{ui}</NextIntlClientProvider>);
}
const rows = (c) => [...c.querySelectorAll("details")];
const search = (text) => fireEvent.change(screen.getByRole("searchbox"), { target: { value: text } });
const allTopics = () => [...customerHelp(), ...businessHelp()].flatMap((g) => g.topics);

afterEach(() => vi.unstubAllEnvs());

describe("/help", () => {
  it.each(["he", "en"])("[%s] with no search shows every question, all closed, and every guide", async (locale) => {
    const { container } = await open(locale);
    expect(rows(container)).toHaveLength(allTopics().length);
    expect(rows(container).filter((d) => d.open)).toHaveLength(0);
    const guides = within(screen.getByTestId("help-guides")).getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(guides).toEqual(indexGuideCards().flatMap((g) => g.cards.map((c) => c.href)));
    expect(guides.length).toBeGreaterThan(10);
  });

  it("no answer has markup this page would print as it is", async () => {
    const { container } = await open();
    expect(container.textContent).not.toMatch(/\*\*|<link>|\{\w+\}/);
  });

  it("emits no FAQPage JSON-LD: the page that owns each question does", async () => {
    const { container } = await open();
    expect(container.querySelector('script[type="application/ld+json"]')).toBeNull();
  });

  it("the two jump links reach the two parts", async () => {
    const { container } = await open();
    for (const id of ["customers", "business"]) {
      expect(container.querySelector(`a[href="#${id}"]`)).not.toBeNull();
      expect(container.querySelector(`section#${id}`)).not.toBeNull();
    }
  });

  it("many matches: only matching rows, closed, headings of empty parts gone", async () => {
    const { container } = await open();
    search("תשלום");
    const n = rows(container).length;
    expect(n).toBeGreaterThan(1);
    expect(n).toBeLessThan(allTopics().length);
    expect(rows(container).filter((d) => d.open)).toHaveLength(0);
    expect(container.querySelector('a[href="#customers"]')).toBeNull();
  });

  it("one match: the question opens; clearing the search closes it again", async () => {
    const { container } = await open();
    search("בעילום שם");
    expect(rows(container)).toHaveLength(1);
    expect(rows(container)[0].open).toBe(true);
    expect(container.querySelector("section#customers")).toBeNull();
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
    expect(rows(container)).toHaveLength(allTopics().length);
    expect(rows(container).filter((d) => d.open)).toHaveLength(0);
  });

  it("zero matches: says so and offers the contact form", async () => {
    const { container } = await open();
    search("קסדת אופנוע");
    expect(rows(container)).toHaveLength(0);
    expect(screen.getByText(he.help.empty_title)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: he.nav.footer.contact })).toHaveAttribute("href", "/contact");
  });

  // What people type is not always the word the answer uses.
  it.each([
    ["משלוחים", he.shopper_faq.items.pickup.q],
    ["ביטול", he.group_buys.faq.items.cancel.q],
    ["אשראי", he.shopper_faq.items.pay.q],
    ["מנוי", he.about_business.faq.cost.q],
    ["אקסל", he.join.faq.q_integrations],
    ["רישיון", he.about_business.faq.license.q],
  ])("searching «%s» finds «%s»", async (word, question) => {
    await open();
    search(word);
    expect(screen.getByText(question)).toBeInTheDocument();
  });

  it("rescue bags are listed only while the feature is live", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "false");
    await open();
    expect(screen.queryByText(he.rescue.faq.items.contents.q)).toBeNull();
    cleanup();
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    await open();
    expect(screen.getByText(he.rescue.faq.items.contents.q)).toBeInTheDocument();
  });

  it("every extra search word belongs to a question that is on the page", () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    const ids = new Set(allTopics().map((t) => t.id));
    for (const [group, words] of Object.entries(he.help.words)) {
      for (const key of Object.keys(words)) expect(ids).toContain(`${group}.${key}`);
    }
  });
});
